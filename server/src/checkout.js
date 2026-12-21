// Thanh toán qua Zalo Checkout SDK (Zalo bắt buộc với Mini App có đặt hàng/thanh toán).
// - COD (Tích hợp toàn diện): app gọi Payment.createOrder với tham số + mac do server ký, Zalo gọi /api/checkout/notify.
// - Chuyển khoản (Tích hợp tùy chỉnh, Beta): app gọi Payment.openCheckoutPopup với mã VietQR do server tạo,
//   popup trả orderId; khi shop xác nhận đã nhận tiền, server báo kết quả cho Zalo (updateOrderStatus).
// Cần: secret ZALO_CHECKOUT_KEY (Private key ở trang Checkout SDK), biến ZMP_APP_ID (Mini App ID).
// Bảng checkout_orders (migration 0005) nối mã đơn Zalo với đơn Pancake / lịch sân.

const te = new TextEncoder();

export async function checkoutKey(env) {
  const b = env.ZALO_CHECKOUT_KEY;
  if (!b) return null;
  return typeof b === 'string' ? b : await b.get().catch(() => null);
}

export async function hmacHex(key, data) {
  const k = await crypto.subtle.importKey('raw', te.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, te.encode(data));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const sandbox = (env) => env.CHECKOUT_SANDBOX === '1';
export const appIdOf = (env) => String(env.ZMP_APP_ID || '2186714747217420091');

// Tham số cho Payment.createOrder (COD). mac = HMAC(key, "amount=..&desc=..&extradata=..&item=..&method=..") theo thứ tự chữ cái
export async function codCheckout(env, { amount, desc, item, extra }) {
  const key = await checkoutKey(env);
  if (!key) return null; // chưa cài key: app đặt hàng như cũ
  const params = {
    amount: Math.round(amount),
    desc: String(desc).slice(0, 200),
    extradata: JSON.stringify(extra || {}),
    item: item.map((x) => ({ id: String(x.id), amount: Math.round(x.amount) })),
    method: JSON.stringify({ id: sandbox(env) ? 'COD_SANDBOX' : 'COD', isCustom: false }),
  };
  const data = Object.keys(params).sort().map((k) => `${k}=${typeof params[k] === 'object' ? JSON.stringify(params[k]) : params[k]}`).join('&');
  return { ...params, mac: await hmacHex(key, data) };
}

// ---- Mã VietQR (chuẩn EMVCo / NAPAS) cho popup chuyển khoản ----
const BIN = {
  tcb: '970407', techcombank: '970407', vcb: '970436', vietcombank: '970436', mb: '970422', mbbank: '970422',
  acb: '970416', bidv: '970418', vtb: '970415', vietinbank: '970415', icb: '970415', tpb: '970423', tpbank: '970423',
  vpb: '970432', vpbank: '970432', agribank: '970405', vba: '970405', stb: '970403', sacombank: '970403',
  vib: '970441', shb: '970443', hdb: '970437', hdbank: '970437', ocb: '970448', msb: '970426', seab: '970440', eib: '970431', eximbank: '970431',
};
const tlv = (id, v) => `${id}${String(v.length).padStart(2, '0')}${v}`;
function crc16(s) {
  let c = 0xffff;
  for (const ch of te.encode(s)) {
    c ^= ch << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}
export function vietQR(bank, amount, info) {
  const bin = BIN[String(bank?.name || '').toLowerCase().replace(/[^a-z]/g, '')] || (/^\d{6}$/.test(bank?.name || '') ? bank.name : null);
  if (!bin || !bank?.account) return null;
  const clean = String(info || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9 ]/g, '').slice(0, 50);
  const body = tlv('00', '01') + tlv('01', '12')
    + tlv('38', tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', bank.account)) + tlv('02', 'QRIBFTTA'))
    + tlv('53', '704') + tlv('54', String(Math.round(amount))) + tlv('58', 'VN') + (clean ? tlv('62', tlv('08', clean)) : '') + '6304';
  return body + crc16(body);
}

// Báo kết quả giao dịch cho Zalo (1 thành công, -1 thất bại, 2 đã hoàn tiền)
export async function updateOrderStatus(env, zaloOrderId, method, resultCode) {
  const key = await checkoutKey(env);
  if (!key || !zaloOrderId) return null;
  const appId = appIdOf(env);
  const mac = await hmacHex(key, `appId=${appId}&orderId=${zaloOrderId}&resultCode=${resultCode}&privateKey=${key}`);
  const paths = /^COD/.test(method) ? ['cod-callback-payment'] : /^BANK/.test(method) ? ['bank-callback-payment', 'purchase-payment'] : ['purchase-payment'];
  let last;
  for (const p of paths) {
    try {
      const r = await fetch(`https://payment-mini.zalo.me/api/transaction/${appId}/${p}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ appId, orderId: String(zaloOrderId), resultCode, mac }),
      });
      last = await r.json().catch(() => ({ err: r.status }));
      if ((last.err ?? last.error) === 0) return last;
    } catch (e) { last = { err: -1, msg: e.message }; }
  }
  console.error('Cập nhật trạng thái Checkout lỗi', zaloOrderId, JSON.stringify(last));
  return last;
}

// Lưu liên kết mã đơn Zalo <-> đơn shop / lịch sân
export async function linkOrder(env, { zaloOrderId, kind, ref, method, amount }) {
  if (!env.DB || !zaloOrderId) return;
  await env.DB.prepare(`INSERT INTO checkout_orders (zalo_order_id, kind, ref, method, amount, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)
    ON CONFLICT(zalo_order_id) DO UPDATE SET kind = excluded.kind, ref = excluded.ref, amount = excluded.amount, method = COALESCE(checkout_orders.method, excluded.method)`)
    .bind(String(zaloOrderId), kind, String(ref), method || null, Math.round(amount || 0), Date.now()).run();
}

// Shop xác nhận đã nhận tiền / huỷ: báo Zalo cho mọi giao dịch chuyển khoản của đơn hoặc lịch đó
export async function settle(env, kind, ref, ok) {
  if (!env.DB) return;
  const { results } = await env.DB.prepare("SELECT * FROM checkout_orders WHERE kind = ? AND ref = ? AND status = 'pending'").bind(kind, String(ref)).all();
  for (const r of results) {
    if (/^COD/.test(r.method || '') && ok) continue; // COD: tiền thu khi giao, không báo "đã thanh toán" lúc xác nhận
    const res = await updateOrderStatus(env, r.zalo_order_id, r.method || 'BANK', ok ? 1 : -1);
    if (res && (res.err ?? res.error) === 0) await env.DB.prepare('UPDATE checkout_orders SET status = ? WHERE zalo_order_id = ?').bind(ok ? 'paid' : 'failed', r.zalo_order_id).run();
  }
}

// Webhook từ Zalo: notify (khách chọn COD / chuyển khoản) và callback (thanh toán ví). Kiểm mac rồi trả returnCode 1.
export async function checkoutWebhook(env, request, kind) {
  const key = await checkoutKey(env);
  const body = await request.json().catch(() => ({}));
  const d = body.data || {};
  if (!key) return { returnCode: 0, returnMessage: 'not configured' };
  let ok = false;
  if (kind === 'notify') ok = body.mac === await hmacHex(key, `appId=${d.appId}&orderId=${d.orderId}&method=${d.method}`);
  else {
    const all = Object.keys(d).sort().map((k) => `${k}=${typeof d[k] === 'object' ? JSON.stringify(d[k]) : d[k]}`).join('&');
    ok = body.overallMac === await hmacHex(key, all)
      || body.mac === await hmacHex(key, `appId=${d.appId}&amount=${d.amount}&description=${d.description}&orderId=${d.orderId}&message=${d.message}&resultCode=${d.resultCode}&transId=${d.transId}`);
  }
  if (!ok) { console.error('Checkout webhook sai mac', kind, JSON.stringify(body).slice(0, 300)); return { returnCode: -1, returnMessage: 'invalid mac' }; }
  if (env.DB && d.orderId) {
    await env.DB.prepare(`INSERT INTO checkout_orders (zalo_order_id, method, status, created_at) VALUES (?, ?, 'pending', ?)
      ON CONFLICT(zalo_order_id) DO UPDATE SET method = excluded.method`).bind(String(d.orderId), d.method || d.paymentChannel || null, Date.now()).run().catch((e) => console.error('Lưu notify lỗi', e.message));
  }
  return { returnCode: 1, returnMessage: 'ok' };
}
