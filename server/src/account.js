// Tài khoản khách (giai đoạn 1): đăng nhập Zalo, số điện thoại, địa chỉ lưu sẵn, lịch sử đơn.
//
//   POST   /api/auth/login        { accessToken }               -> { token, user }
//   POST   /api/auth/guest        { phone, name }  (tạm, khi GUEST_LOGIN="1") -> { token, user }
//   POST   /api/auth/phone        { accessToken, phoneToken }   -> { user }
//   GET    /api/me                                              -> { user, addresses }
//   POST   /api/me/addresses      { id?, name, phone, address, isDefault }
//   DELETE /api/me/addresses/<id>
//   GET    /api/me/orders?page=1                                -> { items, page, more }
//   GET    /api/me/points                                       -> điểm tích lũy Pancake (xem points.js)
//
// Phiên đăng nhập: header "Authorization: Bearer <token>", token ký HMAC, hạn 30 ngày.
// Cần: D1 binding DB (bảng ở server/migrations) và secret ZALO_APP_SECRET (Secrets Store).

import { customerPoints } from './points.js';
const DAY = 86400;
const SESSION_DAYS = 30;
const enc = new TextEncoder();
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const s = (x, max = 200) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function appSecret(env) {
  const b = env.ZALO_APP_SECRET;
  if (!b) throw fail('Máy chủ chưa cấu hình đăng nhập Zalo', 503);
  return typeof b === 'string' ? b : await b.get();
}

function db(env) {
  if (!env.DB) throw fail('Máy chủ chưa có cơ sở dữ liệu tài khoản', 503);
  return env.DB;
}

async function hmac(env, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(`mhs-session:${await appSecret(env)}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

async function makeToken(env, uid) {
  const body = `${uid}.${Math.floor(Date.now() / 1000) + SESSION_DAYS * DAY}`;
  return `${body}.${await hmac(env, body)}`;
}

// Trả về id Zalo của khách nếu token hợp lệ, không thì null.
export async function sessionUser(env, request) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '');
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 3) return null;
  const [uid, exp, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
  if (sig !== (await hmac(env, `${uid}.${exp}`))) return null;
  return uid;
}

async function zalo(path, headers) {
  const r = await fetch(`https://graph.zalo.me/v2.0${path}`, { headers });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || (d.error && d.error !== 0)) {
    console.error('Zalo API lỗi', path, r.status, JSON.stringify(d).slice(0, 300));
    throw fail('Không xác thực được với Zalo, thử đăng nhập lại', 401);
  }
  return d;
}

// 84912345678 -> 0912345678
export const localPhone = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('84') && d.length === 11) return `0${d.slice(2)}`;
  if (d.length === 9) return `0${d}`;
  return d;
};

const publicUser = (u) => u && { id: u.id, name: u.name, avatar: u.avatar, phone: u.phone || null, guest: String(u.id).startsWith('g') || undefined };
const publicAddr = (a) => ({ id: a.id, name: a.name, phone: a.phone, address: a.address, isDefault: !!a.is_default });

export async function getUser(env, uid) {
  return db(env).prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
}

async function login(env, body) {
  const accessToken = s(body.accessToken, 2000);
  if (!accessToken) throw fail('Thiếu mã đăng nhập Zalo');
  const me = await zalo('/me?fields=id,name,picture', { access_token: accessToken });
  const uid = String(me.id || '');
  if (!uid) throw fail('Không đọc được tài khoản Zalo', 401);
  const avatar = me.picture?.data?.url || '';
  const now = Date.now();
  await db(env).prepare(
    `INSERT INTO users (id, name, avatar, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
     ON CONFLICT(id) DO UPDATE SET name = ?2, avatar = ?3, updated_at = ?4`,
  ).bind(uid, s(me.name, 80), s(avatar, 500), now).run();
  return { token: await makeToken(env, uid), user: publicUser(await getUser(env, uid)) };
}

// TẠM (GUEST_LOGIN="1"): khi đăng nhập Zalo lỗi, cho khách dùng số điện thoại làm tài khoản để vẫn đặt được.
// Tài khoản khách có id "g<số điện thoại>". Tắt bằng cách bỏ GUEST_LOGIN trong wrangler.toml.
async function guestLogin(env, body) {
  if (env.GUEST_LOGIN !== '1') throw fail('Vui lòng đăng nhập Zalo', 403);
  const phone = localPhone(s(body.phone, 20));
  if (!/^0\d{9}$/.test(phone)) throw fail('Nhập số điện thoại hợp lệ để tiếp tục');
  // Tài khoản tạm theo máy (không theo SĐT): người khác gõ cùng số cũng không xem được đơn, địa chỉ, điểm
  const uid = `g${[...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  const now = Date.now();
  await db(env).prepare(
    `INSERT INTO users (id, name, avatar, phone, created_at, updated_at) VALUES (?1, ?2, '', ?3, ?4, ?4)
     ON CONFLICT(id) DO UPDATE SET name = CASE WHEN ?2 != '' THEN ?2 ELSE name END, updated_at = ?4`,
  ).bind(uid, s(body.name, 80), phone, now).run();
  return { token: await makeToken(env, uid), user: publicUser(await getUser(env, uid)) };
}

async function savePhone(env, uid, body) {
  const accessToken = s(body.accessToken, 2000);
  const code = s(body.phoneToken, 2000);
  if (!accessToken || !code) throw fail('Thiếu mã xác nhận số điện thoại');
  const d = await zalo('/me/info', { access_token: accessToken, code, secret_key: await appSecret(env) });
  const phone = localPhone(d.data?.number);
  if (!/^0\d{9}$/.test(phone)) throw fail('Zalo không trả về số điện thoại hợp lệ', 502);
  await db(env).prepare('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?').bind(phone, Date.now(), uid).run();
  return { user: publicUser(await getUser(env, uid)) };
}

async function addresses(env, uid) {
  const { results } = await db(env).prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC').bind(uid).all();
  return results.map(publicAddr);
}

async function saveAddress(env, uid, body) {
  const name = s(body.name, 80);
  const phone = s(body.phone, 15).replace(/[\s.]/g, '');
  const address = s(body.address, 300);
  if (!name || !address) throw fail('Cần nhập họ tên và địa chỉ');
  if (!/^(0|\+84)\d{9}$/.test(phone)) throw fail('Số điện thoại không hợp lệ');
  const D = db(env);
  const { n } = await D.prepare('SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?').bind(uid).first();
  const id = parseInt(body.id, 10) || null;
  if (!id && n >= 10) throw fail('Tối đa 10 địa chỉ');
  const isDefault = body.isDefault || n === 0 || (id && n === 1) ? 1 : 0;
  const stmts = [];
  if (isDefault) stmts.push(D.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').bind(uid));
  stmts.push(id
    ? D.prepare('UPDATE addresses SET name = ?, phone = ?, address = ?, is_default = MAX(is_default, ?) WHERE id = ? AND user_id = ?').bind(name, phone, address, isDefault, id, uid)
    : D.prepare('INSERT INTO addresses (user_id, name, phone, address, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid, name, phone, address, isDefault, Date.now()));
  await D.batch(stmts);
  return { addresses: await addresses(env, uid) };
}

async function deleteAddress(env, uid, id) {
  const D = db(env);
  const row = await D.prepare('SELECT is_default FROM addresses WHERE id = ? AND user_id = ?').bind(id, uid).first();
  if (row) {
    await D.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').bind(id, uid).run();
    if (row.is_default) {
      await D.prepare('UPDATE addresses SET is_default = 1 WHERE id = (SELECT id FROM addresses WHERE user_id = ? ORDER BY id DESC LIMIT 1)').bind(uid).run();
    }
  }
  return { addresses: await addresses(env, uid) };
}

// Trạng thái đơn Pancake -> chữ hiển thị cho khách
const STATUS = {
  0: 'Mới', 17: 'Chờ xác nhận', 1: 'Đã xác nhận', 8: 'Đang đóng hàng', 9: 'Chờ chuyển hàng', 11: 'Chờ hàng',
  12: 'Đang xử lý', 13: 'Đang xử lý', 20: 'Đã đặt hàng', 2: 'Đang giao', 3: 'Đã nhận', 16: 'Hoàn thành',
  4: 'Đang hoàn', 5: 'Đã hoàn', 15: 'Hoàn một phần', 6: 'Đã huỷ',
};
const GROUP = (st) => ([3, 16].includes(st) ? 'done' : [6, 4, 5, 15].includes(st) ? 'cancel' : 'open');

export const isGuest = (uid) => String(uid || '').startsWith('g');

async function orderHistory(env, uid, url, pancake) {
  const u = await getUser(env, uid);
  if (!u?.phone) return { items: [], page: 1, more: false, needPhone: true };
  const page = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
  let d; let list;
  if (isGuest(uid)) {
    // Tài khoản tạm (chưa xác thực qua Zalo): chỉ đơn đặt từ tài khoản này, không tìm theo SĐT
    const { results } = await env.DB.prepare('SELECT order_id FROM app_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20 OFFSET ?').bind(uid, (page - 1) * 20).all();
    list = (await Promise.all(results.map((r) => pancake(env, `/orders/${r.order_id}`).then((x) => x.data ?? x).catch(() => null)))).filter((o) => o?.id != null && o.status !== 7);
    d = { data: results };
  } else {
    d = await pancake(env, '/orders', { query: { search: u.phone, page_size: 20, page_number: page } });
    list = (d.data || []).filter((o) => localPhone(o.bill_phone_number) === u.phone && o.status !== 7);
  }
  const items = list.map((o) => ({
    id: o.id,
    date: o.inserted_at || o.created_at || null,
    status: STATUS[o.status] || 'Đang xử lý',
    group: GROUP(o.status),
    total: o.total_price_after_sub_discount ?? o.total_price ?? null,
    items: (o.items || []).map((it) => ({
      variationId: it.variation_id,
      productId: it.product_id ?? it.variation_info?.product_id ?? null,
      name: it.variation_info?.name || it.name || '',
      image: it.variation_info?.images?.[0] || null,
      quantity: it.quantity,
    })),
  }));
  // Trạng thái thanh toán qua Zalo Checkout (bảng checkout_orders)
  if (items.length && env.DB) {
    const ids = items.map((o) => String(o.id));
    const { results } = await env.DB.prepare(`SELECT ref, method, status FROM checkout_orders WHERE kind = 'shop' AND ref IN (${ids.map(() => '?').join(',')})`).bind(...ids).all().catch(() => ({ results: [] }));
    for (const r of results) {
      const o = items.find((x) => String(x.id) === r.ref);
      if (o) o.payment = /^COD/.test(r.method || '') ? 'Thanh toán khi nhận hàng' : r.status === 'paid' ? 'Đã thanh toán' : 'Chờ shop xác nhận chuyển khoản';
    }
  }
  const pages = d.total_pages ?? d.page_info?.total_pages ?? null;
  return { items, page, more: pages ? page < pages : (d.data || []).length === 20 };
}

// Xử lý các đường dẫn tài khoản. Trả về undefined nếu không phải route của file này.
export async function handleAccount(request, env, url, deps) {
  const { json, pancake } = deps;
  const p = url.pathname;
  const m = request.method;
  if (m === 'POST' && p === '/api/auth/login') return json(await login(env, await request.json()));
  if (m === 'POST' && p === '/api/auth/guest') return json(await guestLogin(env, await request.json()));
  if (!p.startsWith('/api/me') && p !== '/api/auth/phone') return undefined;

  const uid = await sessionUser(env, request);
  if (!uid) return json({ error: 'Vui lòng đăng nhập Zalo' }, 401);
  if (m === 'POST' && p === '/api/auth/phone') return json(await savePhone(env, uid, await request.json()));
  if (m === 'GET' && p === '/api/me') {
    const user = await getUser(env, uid);
    if (!user) return json({ error: 'Vui lòng đăng nhập Zalo' }, 401);
    return json({ user: publicUser(user), addresses: await addresses(env, uid) });
  }
  if (m === 'POST' && p === '/api/me/addresses') return json(await saveAddress(env, uid, await request.json()));
  const del = /^\/api\/me\/addresses\/(\d+)$/.exec(p);
  if (m === 'DELETE' && del) return json(await deleteAddress(env, uid, Number(del[1])));
  if (m === 'GET' && p === '/api/me/points') {
    if (isGuest(uid)) return json({ guest: true, points: 0, logs: [] });
    const u = await getUser(env, uid);
    if (!u?.phone) return json({ needPhone: true, points: 0, logs: [] });
    const cfg = deps.appConfig ? await deps.appConfig(env, deps.ctx).catch(() => ({})) : {};
    return json(await customerPoints(env, pancake, u.phone, { pointValue: cfg.pointValue }), 200, { 'cache-control': 'private, max-age=60' });
  }
  if (m === 'GET' && p === '/api/me/orders') return json(await orderHistory(env, uid, url, pancake), 200, { 'cache-control': 'private, max-age=60' });
  return json({ error: 'Không tìm thấy' }, 404);
}
