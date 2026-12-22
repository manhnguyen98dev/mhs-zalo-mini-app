// Tự xác nhận chuyển khoản qua SePay (SePay đọc biến động số dư tài khoản ngân hàng, gửi webhook khi có tiền vào).
//
//   POST /api/sepay/webhook   header "Authorization: Apikey <khoá>"   body: { id, transferType, transferAmount, content, code, ... }
//   Nhân viên gõ /sepay trong nhóm Telegram để lấy đường dẫn + khoá dán vào SePay (khoá không hiện trong app).
//
// Khớp nội dung chuyển khoản:
//   - lịch sân: mã lịch (VD SAB12C) -> đủ tiền cọc thì tự xác nhận lịch
//   - đơn hàng: mã DHxxxxxx app tạo lúc mở chuyển khoản -> đủ tiền thì báo đã nhận tiền
// Tiền đến trước khi đơn kịp tạo: giao dịch được giữ lại, khớp khi đơn tạo xong.

import { courtPaidByBank, notifyText } from './courts.js';
import { settle } from './checkout.js';

const vnd = (n) => `${Number(n).toLocaleString('vi-VN')}đ`;
const norm = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const PAY_CODE = /^DH[A-Z0-9]{6}$/;

async function sepayKey(env) {
  const D = env.DB;
  const r = await D.prepare("SELECT value FROM settings WHERE key = 'sepay_key'").first();
  if (r?.value) return r.value;
  const key = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await D.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('sepay_key', ?)").bind(key).run();
  return (await D.prepare("SELECT value FROM settings WHERE key = 'sepay_key'").first()).value;
}

export async function sepaySetupText(env, origin) {
  return [
    '💳 Kết nối SePay (không chia sẻ ra ngoài):',
    'SePay > Tích hợp WebHooks > Thêm webhook:',
    `• Gọi đến URL: ${origin}/api/sepay/webhook`,
    '• Sự kiện: Có tiền vào · Tài khoản: tài khoản nhận tiền của shop',
    '• Bỏ qua nếu không có Code thanh toán: KHÔNG',
    '• Kiểu chứng thực: API Key',
    `• API Key: ${await sepayKey(env)}`,
    '• Request content type: application/json · Lưu',
  ].join('\n');
}

export async function sepayWebhook(env, deps, request) {
  if (!env.DB) return { status: 503, body: { success: false } };
  const auth = request.headers.get('authorization') || '';
  const given = auth.replace(/^apikey\s+/i, '').trim();
  if (!given || given !== (await sepayKey(env))) return { status: 401, body: { success: false, message: 'unauthorized' } };
  const b = await request.json().catch(() => null);
  if (!b || b.id == null) return { status: 400, body: { success: false } };
  if (String(b.transferType || 'in') !== 'in') return { status: 200, body: { success: true } };
  const amount = Math.round(Number(b.transferAmount) || 0);
  const content = `${b.content || ''} ${b.code || ''} ${b.description || ''}`.slice(0, 500);
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO sepay_tx (id, content, amount, created_at) VALUES (?, ?, ?, ?)')
    .bind(String(b.id), content, amount, Date.now()).run();
  if (ins.meta?.changes) await matchTx(env, deps, { id: String(b.id), content, amount }); // trùng id: SePay gửi lại, bỏ qua
  return { status: 200, body: { success: true } };
}

async function matchTx(env, deps, tx) {
  const D = env.DB;
  const s = norm(tx.content);
  if (!s || tx.amount <= 0) return;
  // Đơn hàng: mã DH... chưa nhận tiền
  const { results: codes } = await D.prepare("SELECT * FROM pay_codes WHERE status = 'pending' AND created_at > ?").bind(Date.now() - 30 * 864e5).all();
  const pc = codes.find((c) => s.includes(c.code));
  if (pc) {
    await D.prepare('UPDATE sepay_tx SET matched = ? WHERE id = ?').bind(`shop:${pc.code}`, tx.id).run();
    return shopPaid(env, pc, await paidSum(env, `shop:${pc.code}`));
  }
  // Lịch sân: mã lịch trong 14 ngày gần đây
  const { results: bk } = await D.prepare('SELECT DISTINCT code FROM court_bookings WHERE created_at > ?').bind(Date.now() - 14 * 864e5).all();
  const hit = bk.map((r) => r.code).find((c) => s.includes(norm(c)));
  if (hit) {
    await D.prepare('UPDATE sepay_tx SET matched = ? WHERE id = ?').bind(`court:${hit}`, tx.id).run();
    // cộng dồn các lần chuyển cùng mã (khách chuyển thiếu rồi chuyển thêm)
    await courtPaidByBank(env, deps, hit, await paidSum(env, `court:${hit}`), tx.amount);
  }
}

async function paidSum(env, key) {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(amount), 0) AS t FROM sepay_tx WHERE matched = ?').bind(key).first();
  return Number(r?.t) || 0;
}

async function shopPaid(env, pc, amount) {
  if (amount < pc.amount) {
    await notifyText(env, `⚠️ Đơn #${pc.ref} (nội dung ${pc.code}): đã nhận tổng ${vnd(amount)}, thiếu ${vnd(pc.amount - amount)} so với ${vnd(pc.amount)}. Nhân viên kiểm tra rồi bấm Đã nhận tiền nếu đủ.`);
    return;
  }
  const r = await env.DB.prepare("UPDATE pay_codes SET status = 'paid', paid_at = ? WHERE code = ? AND status = 'pending'").bind(Date.now(), pc.code).run();
  if (!r.meta?.changes) return;
  await settle(env, 'shop', pc.ref, true);
  await notifyText(env, `💰 Đơn #${pc.ref} đã nhận ${vnd(amount)} chuyển khoản (tự động qua SePay, nội dung ${pc.code}).`);
}

// Gọi khi tạo đơn chuyển khoản: lưu mã nội dung; nếu tiền đã về trước thì khớp luôn
export async function claimPayCode(env, code, orderId, amount) {
  if (!env.DB || !PAY_CODE.test(code || '') || orderId == null) return;
  const D = env.DB;
  await D.prepare('INSERT OR IGNORE INTO pay_codes (code, kind, ref, amount, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, 'shop', String(orderId), Math.round(amount), Date.now()).run();
  const { results } = await D.prepare('SELECT * FROM sepay_tx WHERE matched IS NULL AND created_at > ?').bind(Date.now() - 864e5).all();
  const tx = results.find((t) => norm(t.content).includes(code));
  if (!tx) return;
  await D.prepare('UPDATE sepay_tx SET matched = ? WHERE id = ?').bind(`shop:${code}`, tx.id).run();
  await shopPaid(env, { code, ref: String(orderId), amount: Math.round(amount) }, await paidSum(env, `shop:${code}`));
}
