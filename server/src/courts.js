// Đặt sân cầu lông (giai đoạn 2).
//
//   GET  /api/courts?date=YYYY-MM-DD            -> { date, court, bank, courts: [{ court, busy: [[start,end]] }] }
//   POST /api/courts/quote  { slots, kind }      -> giá tạm tính (không cần đăng nhập)
//   POST /api/courts/book   { slots, kind, pay, note }  (cần đăng nhập Zalo)
//        slots: [{ court, date, start, end }]  start/end = phút trong ngày (VD 18:00 = 1080)
//        kind: 'single' | 'monthly' (monthly = giữ cùng sân, cùng giờ vào các thứ `weekdays` trong 4 tuần, từ slot.date)
//        Mỗi buổi tối thiểu minMinutes (Cài đặt app, mặc định 60 phút)
//        pay: 'deposit' | 'full'
//   POST /api/courts/<code>/paid    khách báo đã chuyển khoản -> báo nhân viên qua Telegram
//   POST /api/courts/<code>/cancel  huỷ (trước N giờ theo Cài đặt app)
//   GET  /api/me/courts             lịch sân của khách
//   POST /api/telegram/<bí mật>     webhook bot Telegram (nhân viên bấm Xác nhận / Huỷ)
//   GET  /api/telegram/setup        gắn webhook cho bot (chạy 1 lần sau khi có token)
//   GET  /admin                     trang quản lý cho nhân viên (link lấy bằng /quanly trong nhóm Telegram)
//   GET  /api/admin/day?date=       POST /api/admin/book   POST /api/admin/status   (header x-admin)
//
// Lịch chưa chuyển khoản sau HOLD_MIN phút thì tự mở lại cho người khác.

import { sessionUser, getUser } from './account.js';
import { ADMIN_HTML } from './admin-page.js';
import { applyPromo, recordUse } from './promo.js';
import { linkOrder, settle } from './checkout.js';
import { webhookUrl } from './orders-sync.js';
import { pointsText } from './points.js';
import { sepaySetupText } from './sepay.js';

const HOLD_MIN = 10;
const WEEKS = 4;
const VN = 7 * 3600e3;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const s = (x, max = 200) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const dow = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const todayVN = () => new Date(Date.now() + VN).toISOString().slice(0, 10);
// thời điểm (ms UTC) của 1 giờ trong ngày theo giờ Việt Nam
const at = (date, min) => Date.parse(`${date}T00:00:00Z`) + min * 60e3 - VN;
const dm = (date) => date.split('-').reverse().slice(0, 2).join('/');
const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const vnd = (n) => `${Number(n).toLocaleString('vi-VN')}đ`;

function db(env) {
  if (!env.DB) throw fail('Máy chủ chưa có cơ sở dữ liệu', 503);
  return env.DB;
}

// Lịch còn hiệu lực (đang chiếm sân): đã xác nhận, hoặc chờ mà còn trong thời gian giữ / đã báo chuyển khoản
const ACTIVE = `(status = 'confirmed' OR (status = 'pending' AND (paid_at IS NOT NULL OR created_at > ?)))`;
const holdCutoff = () => Date.now() - HOLD_MIN * 60e3;

// Giá 1 ô (theo giờ, chia theo bước) — giá cao điểm áp cho khung cao điểm T2–T6 và cả ngày T7, CN
function slotPrice(c, date, min, kind) {
  if (kind === 'monthly' && c.priceMonthly) return c.priceMonthly;
  const d = dow(date);
  const peak = d === 0 || d === 6 || (min >= c.peakFrom * 60 && min < c.peakTo * 60);
  return peak ? (c.pricePeak || c.priceWeekday) : (c.priceWeekday || c.pricePeak);
}

function priceOf(c, slot, kind) {
  let total = 0; let peakSlots = 0; let normalSlots = 0;
  for (let m = slot.start; m < slot.end; m += c.step) {
    const p = slotPrice(c, slot.date, m, kind);
    if (p == null) return null;
    total += (p * c.step) / 60;
    const d = dow(slot.date);
    if (d === 0 || d === 6 || (m >= c.peakFrom * 60 && m < c.peakTo * 60)) peakSlots++; else normalSlots++;
  }
  return { total: Math.round(total), peakSlots, normalSlots };
}

// Kiểm tra & mở rộng các ô khách chọn thành danh sách buổi cụ thể.
// Cố định tháng: khách chọn các thứ trong tuần (weekdays) + ngày bắt đầu; giữ cùng sân, cùng giờ trong 4 tuần.
export function monthlyDates(from, weekdays) {
  const out = [];
  for (let i = 0; i < WEEKS * 7; i++) { const d = addDays(from, i); if (weekdays.includes(dow(d))) out.push(d); }
  return out;
}

function expand(c, body) {
  const kind = body.kind === 'monthly' ? 'monthly' : 'single';
  const raw = Array.isArray(body.slots) ? body.slots.slice(0, 8) : [];
  if (!raw.length) throw fail('Chọn sân và giờ trước');
  const today = todayVN();
  const maxDate = addDays(today, 30);
  const min = c.minMinutes || 60;
  const weekdays = kind === 'monthly' ? [...new Set((Array.isArray(body.weekdays) ? body.weekdays : []).map(Number).filter((x) => x >= 0 && x <= 6))] : [];
  if (kind === 'monthly' && !weekdays.length) throw fail('Chọn ít nhất 1 thứ trong tuần');
  const out = [];
  for (const r of raw) {
    const court = parseInt(r.court, 10);
    const start = parseInt(r.start, 10);
    const end = parseInt(r.end, 10);
    const date = s(r.date, 10);
    if (!(court >= 1 && court <= c.count)) throw fail('Sân không hợp lệ');
    const limit = kind === 'monthly' ? addDays(today, 45) : maxDate; // gia hạn cố định được đặt sớm hơn
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > limit) throw fail(`Ngày không hợp lệ (đặt trước tối đa ${kind === 'monthly' ? 45 : 30} ngày)`);
    if (!(start >= c.open * 60 && end <= c.close * 60 && end > start) || start % c.step || end % c.step) throw fail('Giờ không hợp lệ');
    if (end - start < min) throw fail(`Mỗi buổi đặt tối thiểu ${min >= 60 && min % 60 === 0 ? `${min / 60} giờ` : `${min} phút`}`);
    const dates = kind === 'monthly' ? monthlyDates(date, weekdays).filter((d) => at(d, start) > Date.now()) : [date];
    if (kind === 'single' && at(date, start) < Date.now()) throw fail('Khung giờ này đã qua');
    if (!dates.length) throw fail('Không còn buổi nào trong khoảng đã chọn');
    for (const d of dates) out.push({ court, date: d, start, end });
  }
  return { kind, slots: out, weekdays };
}

function quote(c, kind, slots, pay, discount = 0) {
  let amount = 0; let peakSlots = 0; let normalSlots = 0;
  for (const x of slots) {
    const p = priceOf(c, x, kind);
    if (!p) return { amount: null, deposit: null };
    amount += p.total; peakSlots += p.peakSlots; normalSlots += p.normalSlots;
  }
  const full = amount;
  amount = Math.max(0, amount - discount);
  const pct = c.depositPct || 100;
  const deposit = pay === 'full' ? amount : Math.min(amount, Math.ceil((amount * pct) / 100 / 1000) * 1000);
  return { amount, deposit, peakSlots, normalSlots, full, discount };
}

async function availability(env, dates) {
  const qs = dates.map(() => '?').join(',');
  const { results } = await db(env).prepare(
    `SELECT court, start_min, end_min FROM court_bookings WHERE date IN (${qs}) AND ${ACTIVE} ORDER BY court, start_min`,
  ).bind(...dates, holdCutoff()).all();
  return results;
}

// Mã giảm giá cho tiền sân (tính trên tổng tiền trước giảm)
async function courtPromo(env, deps, code, c, kind, slots, phone) {
  if (!code || !deps.promos) return null;
  const base = quote(c, kind, slots, 'full');
  if (base.amount == null) return null;
  // Mã Pancake giới hạn danh mục: áp dụng nếu sản phẩm "Thuê sân…" nằm trong danh mục đó
  const courtCats = (await deps.allProducts(env, deps.ctx)).filter((p) => deps.plain(p.name).includes('thue san')).flatMap((p) => p.categories.map((x) => String(x.id)));
  const eligible = (cats) => (courtCats.some((x) => cats.has(x)) ? base.amount : 0);
  return applyPromo(env, await deps.promos(env, deps.ctx), { code, scope: 'court', subtotal: base.amount, phone, holdCutoff: holdCutoff(), eligible });
}

const bookingCode = () => `S${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

async function book(env, deps, request, body) {
  const uid = await sessionUser(env, request);
  if (!uid) throw fail('Vui lòng đăng nhập Zalo để đặt sân', 401);
  const user = await getUser(env, uid);
  const cfg = await deps.appConfig(env, deps.ctx);
  const c = cfg.court;
  const { kind, slots } = expand(c, body);
  const pay = body.pay === 'full' ? 'full' : 'deposit';
  const name = s(body.name, 80) || user?.name || 'Khách Zalo';
  const phone = s(body.phone, 15).replace(/[\s.]/g, '') || user?.phone || '';
  if (!/^(0|\+84)\d{9}$/.test(phone)) throw fail('Cần số điện thoại để shop liên hệ');
  const promo = await courtPromo(env, deps, body.promo, c, kind, slots, phone);
  const q = quote(c, kind, slots, pay, promo?.discount || 0);
  if (q.amount == null) throw fail('Shop chưa cập nhật giá sân, vui lòng gọi hoặc chat với shop', 409);
  // Phần giảm chia đều cho từng buổi (buổi cuối nhận phần lẻ) để doanh thu theo ngày đúng
  const per = promo ? Math.floor(promo.discount / slots.length) : 0;
  const share = (i) => (promo ? (i === slots.length - 1 ? promo.discount - per * (slots.length - 1) : per) : 0);

  const code = bookingCode();
  const now = Date.now();
  const D = db(env);
  // Mỗi buổi chèn kèm điều kiện "không trùng giờ" để 2 người bấm cùng lúc không đặt trùng
  const stmts = slots.map((x, i) => D.prepare(
    `INSERT INTO court_bookings (code, user_id, court, date, start_min, end_min, kind, pay, amount, deposit, name, phone, note, status, created_at, promo, discount)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending', ?14, ?16, ?17
     WHERE NOT EXISTS (SELECT 1 FROM court_bookings WHERE court = ?3 AND date = ?4 AND start_min < ?6 AND end_min > ?5
       AND (status = 'confirmed' OR (status = 'pending' AND (paid_at IS NOT NULL OR created_at > ?15))))`,
  ).bind(code, uid, x.court, x.date, x.start, x.end, kind, pay, q.amount, q.deposit, name, phone, s(body.note, 300), now, holdCutoff(), promo?.code || null, share(i)));
  const res = await D.batch(stmts);
  const missed = res.map((r, i) => (r.meta?.changes ? null : slots[i])).filter(Boolean);
  if (missed.length) {
    await D.prepare('DELETE FROM court_bookings WHERE code = ?').bind(code).run();
    const m = missed[0];
    throw fail(`Sân ${m.court} ngày ${dm(m.date)} lúc ${hm(m.start)} vừa có người đặt, chọn giờ khác nhé`, 409);
  }
  if (promo) await recordUse(env, promo, phone, code);
  return { code, kind, pay, amount: q.amount, deposit: q.deposit, full: q.full, discount: q.discount, promo, holdMinutes: HOLD_MIN, expiresAt: now + HOLD_MIN * 60e3, bank: cfg.bank, slots };
}

async function rows(env, code, uid) {
  const { results } = await db(env).prepare('SELECT * FROM court_bookings WHERE code = ? AND user_id = ? ORDER BY date, court').bind(code, uid).all();
  if (!results.length) throw fail('Không tìm thấy lịch đặt sân', 404);
  return results;
}

const describe = (list) => {
  const first = list[0];
  const courts = [...new Set(list.map((r) => r.court))].join(', ');
  const time = `${hm(first.start_min)}–${hm(first.end_min)}`;
  if (first.kind === 'monthly') {
    const dates = [...new Set(list.map((r) => r.date))].sort();
    const days = [...new Set(dates.map(dow))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DOW[d]).join(', ');
    return `Sân ${courts} · cố định ${days} hằng tuần · ${time} · ${dates.length} buổi (${dm(dates[0])} → ${dm(dates.at(-1))})`;
  }
  const d = dm(first.date);
  return `Sân ${courts} · ${DOW[dow(first.date)]} ${d} · ${time}`;
};

// ---- Telegram ----
async function tgToken(env) {
  const b = env.TELEGRAM_BOT_TOKEN;
  if (!b) return null;
  return typeof b === 'string' ? b : await b.get().catch(() => null);
}
async function tg(env, method, payload) {
  const token = await tgToken(env);
  if (!token) return null;
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) console.error('Telegram lỗi', method, JSON.stringify(d).slice(0, 300));
  return d;
}
async function tgSecret(env) {
  const token = await tgToken(env);
  if (!token) return null;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mhs-tg:${token}`));
  return [...new Uint8Array(h)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function staffChat(env) {
  if (!env.DB) return null;
  const r = await db(env).prepare("SELECT value FROM settings WHERE key = 'telegram_chat'").first();
  return r?.value || null;
}
const keyboard = (code) => ({ inline_keyboard: [[{ text: '✅ Xác nhận', callback_data: `ok:${code}` }, { text: '❌ Huỷ', callback_data: `no:${code}` }]] });

async function notifyStaff(env, list, title) {
  const chat = await staffChat(env);
  if (!chat) return;
  const f = list[0];
  const text = [
    `${title} · <b>${f.code}</b>`,
    esc(describe(list)),
    `Khách: ${esc(f.name)} · ${esc(f.phone)}`,
    `Tổng: ${vnd(f.amount)} · ${f.pay === 'full' ? 'chuyển full' : `cọc ${vnd(f.deposit)}`}`,
    f.promo ? `Mã giảm giá: ${esc(f.promo)}` : '',
    f.note ? `Ghi chú: ${esc(f.note)}` : '',
    'Kiểm tra tài khoản rồi bấm Xác nhận.',
  ].filter(Boolean).join('\n');
  const d = await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup: keyboard(f.code) });
  const mid = d?.result?.message_id;
  if (mid) await db(env).prepare('UPDATE court_bookings SET tg_message_id = ? WHERE code = ?').bind(mid, f.code).run();
}

async function pancakeOrder(env, deps, list) {
  // Đơn Pancake cho thống kê: sản phẩm "Thuê sân cầu lông", phân loại Ngày thường / Cao điểm, số lượng = số ô 30 phút
  try {
    const cfg = await deps.appConfig(env, deps.ctx);
    const c = cfg.court;
    // Dạng 1: 1 sản phẩm "Thuê sân…" có 2 phân loại; Dạng 2: 2 sản phẩm riêng "Thuê sân … ngày thường" / "Thuê sân … cao điểm"
    const products = (await deps.allProducts(env, deps.ctx)).filter((p) => deps.plain(p.name).includes('thue san'));
    const vars = products.flatMap((p) => p.variations.map((v) => ({ ...v, label: deps.plain(`${p.name} ${v.attrs.map((a) => a.value).join(' ')}`) })));
    let normal = 0; let peak = 0;
    for (const r of list) {
      const p = priceOf(c, { date: r.date, start: r.start_min, end: r.end_min }, r.kind);
      if (p) { normal += p.normalSlots; peak += p.peakSlots; }
    }
    const items = [];
    const vPeak = vars.find((v) => /cao diem|cuoi tuan/.test(v.label));
    const vNormal = vars.find((v) => v !== vPeak && /thuong/.test(v.label)) || vars.find((v) => v !== vPeak) || vPeak;
    if (vNormal) {
      if (normal) items.push({ variation_id: vNormal.id, quantity: normal });
      if (peak) items.push({ variation_id: (vPeak || vNormal).id, quantity: peak });
    }
    if (!items.length) {
      await notifyText(env, `⚠️ Lịch ${list[0].code}: không tìm thấy sản phẩm "Thuê sân…" trên Pancake (${products.length} sản phẩm khớp tên), đơn Pancake chưa tạo đơn. Kiểm tra 2 sản phẩm có đang ẩn/hết hàng không.`);
      return;
    }
    const prod = vNormal ? { variations: vars } : null;
    const f = list[0];
    const order = {
      bill_full_name: f.name, bill_phone_number: f.phone, items,
      note: [f.user_id === 'staff' ? `[ĐẶT SÂN TẠI QUẦY] ${f.code}` : `[ĐẶT SÂN ZALO MINI APP] ${f.code}`, describe(list), f.user_id === 'staff' ? `Tổng ${vnd(f.amount)}` : `Tổng ${vnd(f.amount)} · ${f.pay === 'full' ? 'chuyển full' : `cọc ${vnd(f.deposit)}`}${f.promo ? ` · mã ${f.promo}` : ''}`, f.note ? `Ghi chú: ${f.note}` : ''].filter(Boolean).join('\n'),
    };
    // Giá cố định tháng khác giá lẻ: ghi tổng đúng bằng giảm giá đơn
    if (prod && items.length) {
      const listTotal = items.reduce((a, it) => a + (prod.variations.find((v) => v.id === it.variation_id)?.basePrice || 0) * it.quantity, 0);
      if (listTotal > f.amount) order.total_discount = listTotal - f.amount;
    }
    const source = f.user_id === 'staff' ? null : await deps.orderSourceId(env, deps.ctx);
    const res = await deps.pancake(env, '/orders', { method: 'POST', body: source != null ? { ...order, order_sources: source } : order });
    const id = res.data?.id ?? res.id ?? null;
    if (id) await db(env).prepare('UPDATE court_bookings SET pancake_order_id = ? WHERE code = ?').bind(String(id), f.code).run();
    else await notifyText(env, `⚠️ Lịch ${f.code}: Pancake không trả về mã đơn. ${JSON.stringify(res).slice(0, 300)}`);
  } catch (e) {
    const detail = JSON.stringify(e.detail || {}).slice(0, 400);
    console.error('Tạo đơn Pancake cho lịch sân lỗi', e.message, detail);
    await notifyText(env, `⚠️ Chưa tạo được đơn Pancake cho lịch ${list[0]?.code}: ${e.message} ${detail}`).catch(() => {});
  }
}

async function markPaid(env, deps, request, code) {
  const uid = await sessionUser(env, request);
  if (!uid) throw fail('Vui lòng đăng nhập Zalo', 401);
  const list = await rows(env, code, uid);
  if (list[0].status !== 'pending') return { ok: true, status: list[0].status };
  if (!list[0].paid_at && list[0].created_at < holdCutoff()) throw fail('Đã quá thời gian giữ sân, vui lòng đặt lại', 409);
  const body = await request.json().catch(() => ({}));
  if (body.zaloOrderId) await linkOrder(env, { zaloOrderId: String(body.zaloOrderId).slice(0, 64), kind: 'court', ref: code, method: 'BANK', amount: list[0].pay === 'full' ? list[0].amount : list[0].deposit });
  if (!list[0].paid_at) {
    await db(env).prepare('UPDATE court_bookings SET paid_at = ? WHERE code = ?').bind(Date.now(), code).run();
    list.forEach((r) => { r.paid_at = Date.now(); });
    deps.ctx.waitUntil(Promise.all([notifyStaff(env, list, '🏸 LỊCH SÂN MỚI'), pancakeOrder(env, deps, list)]));
  }
  return { ok: true, status: 'pending' };
}

async function cancel(env, deps, request, code) {
  const uid = await sessionUser(env, request);
  if (!uid) throw fail('Vui lòng đăng nhập Zalo', 401);
  const list = await rows(env, code, uid);
  const c = (await deps.appConfig(env, deps.ctx)).court;
  const live = list.filter((r) => r.status === 'pending' || r.status === 'confirmed');
  if (!live.length) return { ok: true };
  const first = Math.min(...live.map((r) => at(r.date, r.start_min)));
  if (first - Date.now() < c.cancelHours * 3600e3) throw fail(`Chỉ huỷ được trước ${c.cancelHours} giờ. Vui lòng gọi hoặc chat với shop.`, 409);
  await db(env).prepare("UPDATE court_bookings SET status = 'cancelled' WHERE code = ? AND status IN ('pending','confirmed')").bind(code).run();
  if (list[0].paid_at) deps.ctx.waitUntil(notifyStaff(env, list, '⚠️ KHÁCH HUỶ LỊCH (hoàn cọc nếu đã nhận)'));
  return { ok: true };
}

async function myCourts(env, request) {
  const uid = await sessionUser(env, request);
  if (!uid) throw fail('Vui lòng đăng nhập Zalo', 401);
  const { results } = await db(env).prepare('SELECT * FROM court_bookings WHERE user_id = ? ORDER BY created_at DESC LIMIT 200').bind(uid).all();
  const groups = new Map();
  for (const r of results) { if (!groups.has(r.code)) groups.set(r.code, []); groups.get(r.code).push(r); }
  const cutoff = holdCutoff();
  const items = [...groups.values()].map((list) => {
    list.sort((a, b) => (a.date + a.start_min).localeCompare(b.date + b.start_min));
    const f = list[0];
    let status = f.status;
    if (status === 'pending' && !f.paid_at && f.created_at < cutoff) status = 'expired';
    const lastEnd = Math.max(...list.map((r) => at(r.date, r.end_min)));
    const group = status === 'cancelled' || status === 'expired' ? 'cancel' : lastEnd < Date.now() ? 'past' : 'upcoming';
    return {
      code: f.code, kind: f.kind, title: describe(list), status, group, paid: !!f.paid_at,
      amount: f.amount, deposit: f.deposit, pay: f.pay, expiresAt: f.created_at + HOLD_MIN * 60e3,
      firstStart: Math.min(...list.map((r) => at(r.date, r.start_min))),
      slots: list.map((r) => ({ court: r.court, date: r.date, start: r.start_min, end: r.end_min })),
    };
  });
  return { items };
}

// Nhân viên bấm nút trong nhóm Telegram, hoặc gõ /lichsan để gắn nhóm nhận thông báo
async function telegramWebhook(env, update, origin, deps) {
  const D = db(env);
  const msg = update.message;
  if (msg?.text && /^\/(lichsan|start)/.test(msg.text) && msg.chat) {
    await D.prepare("INSERT INTO settings (key, value) VALUES ('telegram_chat', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(msg.chat.id)).run();
    await tg(env, 'sendMessage', { chat_id: msg.chat.id, text: '✅ Đã gắn nhóm này để nhận lịch đặt sân từ Zalo Mini App.' });
    return;
  }
  if (msg?.text && /^\/quanly/.test(msg.text) && msg.chat) {
    if (String(msg.chat.id) !== (await staffChat(env))) return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Chỉ nhóm nhân viên đã gắn (/lichsan) mới mở được trang quản lý.' });
    const link = `${origin}/admin#t=${await adminToken(env)}`;
    return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: `🗂 Trang quản lý lịch sân (dùng được 7 ngày, gõ /quanly để lấy link mới):\n${link}`, disable_web_page_preview: true });
  }
  if (msg?.text && /^\/diem/.test(msg.text) && msg.chat) {
    if (String(msg.chat.id) !== (await staffChat(env))) return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Chỉ nhóm nhân viên đã gắn (/lichsan) mới tra được điểm.' });
    const phone = msg.text.replace(/^\/diem\S*/, '').trim();
    const text = phone ? await pointsText(env, deps.pancake, phone).catch((e) => `Lỗi đọc Pancake: ${e.message}`) : 'Gõ /diem kèm số điện thoại, ví dụ /diem 0912345678';
    return tg(env, 'sendMessage', { chat_id: msg.chat.id, text });
  }
  if (msg?.text && /^\/sepay/.test(msg.text) && msg.chat) {
    if (String(msg.chat.id) !== (await staffChat(env))) return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Chỉ nhóm nhân viên đã gắn (/lichsan) mới lấy được thông tin.' });
    return tg(env, 'sendMessage', { chat_id: msg.chat.id, disable_web_page_preview: true, text: await sepaySetupText(env, origin) });
  }
  if (msg?.text && /^\/webhook/.test(msg.text) && msg.chat) {
    if (String(msg.chat.id) !== (await staffChat(env))) return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Chỉ nhóm nhân viên đã gắn (/lichsan) mới lấy được đường dẫn.' });
    return tg(env, 'sendMessage', { chat_id: msg.chat.id, disable_web_page_preview: true, text: [
      '🔗 Webhook đồng bộ trạng thái đơn (không chia sẻ ra ngoài):', await webhookUrl(env, origin), '',
      'Pancake POS > Cấu hình > Nâng cao > Kết nối bên thứ 3 > Webhook/API > Chi tiết > tab Webhook URL:',
      '• Dán đường dẫn trên vào ô Webhook URL', '• Loại dữ liệu: chọn Đơn hàng (orders)', '• Bật và Lưu'].join('\n') });
  }
  if (msg?.text && /^\/baocao/.test(msg.text) && msg.chat) {
    if (String(msg.chat.id) !== (await staffChat(env))) return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: 'Chỉ nhóm nhân viên đã gắn (/lichsan) mới xem được báo cáo.' });
    await tg(env, 'sendChatAction', { chat_id: msg.chat.id, action: 'typing' });
    return tg(env, 'sendMessage', { chat_id: msg.chat.id, text: (await reportCommand(env, deps, msg.text)).slice(0, 4000) });
  }
  const cb = update.callback_query;
  if (!cb?.data) return;
  const chat = await staffChat(env);
  if (String(cb.message?.chat?.id) !== chat) return tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: 'Nhóm này không quản lý lịch sân' });
  const [act, code] = cb.data.split(':');
  const by = [cb.from?.first_name, cb.from?.last_name].filter(Boolean).join(' ') || 'nhân viên';
  if (act === 'pay') {
    // Đơn shop chuyển khoản: báo Zalo Checkout là đã nhận tiền
    await settle(env, 'shop', code, true);
    const txt = `💰 Đã nhận tiền · ${by}`;
    await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: txt });
    if (cb.message) await tg(env, 'editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${cb.message.text}\n\n${txt}` });
    return;
  }
  const status = act === 'ok' ? 'confirmed' : 'cancelled';
  const r = await D.prepare("UPDATE court_bookings SET status = ? WHERE code = ? AND status = 'pending'").bind(status, code).run();
  const done = r.meta?.changes ? `${status === 'confirmed' ? '✅ Đã xác nhận' : '❌ Đã huỷ'} bởi ${by}` : 'Lịch này đã được xử lý trước đó';
  await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: done });
  if (cb.message) await tg(env, 'editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `${cb.message.text}\n\n${done}` });
  if (r.meta?.changes) await settle(env, 'court', code, status === 'confirmed');
  if (status === 'confirmed') await ensurePancake(env, deps, code);
}

// Lịch đã xác nhận mà chưa có đơn Pancake (lần trước lỗi) thì tạo lại
async function ensurePancake(env, deps, code) {
  if (!deps) return;
  const { results } = await db(env).prepare("SELECT * FROM court_bookings WHERE code = ? AND status = 'confirmed' ORDER BY date, court").bind(code).all();
  const f = results[0];
  // lịch NV thêm tại quầy chỉ tạo đơn khi NV tích ô Pancake lúc thêm
  if (f && !f.pancake_order_id && !String(f.user_id).startsWith('staff')) await pancakeOrder(env, deps, results);
}

// ---- Trang quản lý cho nhân viên: link ký bằng token bot, hạn 7 ngày ----
async function adminSig(env, exp) {
  const token = await tgToken(env);
  if (!token) return null;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`mhs-admin:${token}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(exp)));
  return [...new Uint8Array(sig)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function adminToken(env) {
  const exp = Math.floor(Date.now() / 1000) + 7 * 86400;
  return `${exp}.${await adminSig(env, exp)}`;
}
async function isAdmin(env, request) {
  const [exp, sig] = String(request.headers.get('x-admin') || '').split('.');
  if (!/^\d+$/.test(exp || '') || Number(exp) < Date.now() / 1000) return false;
  return !!sig && sig === (await adminSig(env, exp));
}

function rowPrice(c, r) {
  if (r.user_id === 'staff-block') return 0;
  if (r.custom_price != null) return r.custom_price;
  const p = priceOf(c, { date: r.date, start: r.start_min, end: r.end_min }, r.kind);
  return p ? Math.max(0, p.total - (r.discount || 0)) : 0;
}

async function adminDay(env, deps, date) {
  const c = (await deps.appConfig(env, deps.ctx)).court;
  const D = db(env);
  const { results } = await D.prepare(
    `SELECT * FROM court_bookings WHERE date = ? AND status != 'cancelled' ORDER BY court, start_min`,
  ).bind(date).all();
  const cutoff = holdCutoff();
  const items = results.filter((r) => !(r.status === 'pending' && !r.paid_at && r.created_at < cutoff)).map((r) => ({
    id: r.id, code: r.code, court: r.court, start: r.start_min, end: r.end_min, name: r.name, phone: r.phone, note: r.note,
    kind: r.kind, status: r.status, paid: !!r.paid_at, source: r.user_id.startsWith('staff') ? (r.user_id === 'staff-block' ? 'block' : 'staff') : 'app',
    price: rowPrice(c, r), promo: r.promo, pay: r.pay, deposit: r.deposit, amount: r.amount,
  }));
  const month = date.slice(0, 7);
  const { results: mrows } = await D.prepare(
    `SELECT * FROM court_bookings WHERE date LIKE ? AND status = 'confirmed'`,
  ).bind(`${month}-%`).all();
  const revenueMonth = mrows.reduce((a, r) => a + rowPrice(c, r), 0);
  const revenueDay = items.filter((x) => x.status === 'confirmed').reduce((a, x) => a + x.price, 0);
  return { date, court: c, items, revenueDay, revenueMonth, month };
}

async function adminBook(env, deps, body) {
  const c = (await deps.appConfig(env, deps.ctx)).court;
  const court = parseInt(body.court, 10);
  const start = parseInt(body.start, 10);
  const end = parseInt(body.end, 10);
  const date = s(body.date, 10);
  const block = body.type === 'block';
  if (!(court >= 1 && court <= c.count)) throw fail('Sân không hợp lệ');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail('Ngày không hợp lệ');
  if (!(start >= c.open * 60 && end <= c.close * 60 && end > start) || start % c.step || end % c.step) throw fail('Giờ không hợp lệ');
  const name = block ? (s(body.name, 80) || 'Khoá sân') : s(body.name, 80);
  const phone = block ? '' : s(body.phone, 15).replace(/[\s.]/g, '');
  if (!block && !name) throw fail('Nhập tên khách');
  const customPrice = body.price === '' || body.price == null ? null : Math.max(0, parseInt(String(body.price).replace(/\D/g, ''), 10) || 0);
  const amount = block ? 0 : customPrice ?? (priceOf(c, { date, start, end }, 'single')?.total || 0);
  const code = bookingCode();
  const now = Date.now();
  const r = await db(env).prepare(
    `INSERT INTO court_bookings (code, user_id, court, date, start_min, end_min, kind, pay, amount, deposit, name, phone, note, status, paid_at, custom_price, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'single', 'full', ?7, ?7, ?8, ?9, ?10, 'confirmed', ?11, ?12, ?11
     WHERE NOT EXISTS (SELECT 1 FROM court_bookings WHERE court = ?3 AND date = ?4 AND start_min < ?6 AND end_min > ?5
       AND (status = 'confirmed' OR (status = 'pending' AND (paid_at IS NOT NULL OR created_at > ?13))))`,
  ).bind(code, block ? 'staff-block' : 'staff', court, date, start, end, amount, name, phone, s(body.note, 300), now, block ? null : customPrice, holdCutoff()).run();
  if (!r.meta?.changes) throw fail('Khung giờ này đã có lịch, chọn giờ khác', 409);
  if (!block && body.pancake) {
    const list = (await db(env).prepare('SELECT * FROM court_bookings WHERE code = ?').bind(code).all()).results;
    deps.ctx.waitUntil(pancakeOrder(env, deps, list));
  }
  return { ok: true, code };
}

async function adminStatus(env, deps, body) {
  const code = s(body.code, 10);
  const status = body.status === 'confirmed' ? 'confirmed' : 'cancelled';
  await db(env).prepare("UPDATE court_bookings SET status = ? WHERE code = ? AND status IN ('pending','confirmed')").bind(status, code).run();
  deps.ctx.waitUntil(settle(env, 'court', code, status === 'confirmed'));
  if (status === 'confirmed') deps.ctx.waitUntil(ensurePancake(env, deps, code));
  return { ok: true };
}

export async function handleCourts(request, env, url, deps) {
  const p = url.pathname;
  const m = request.method;
  const { json } = deps;
  if (m === 'GET' && p === '/api/courts') {
    const date = s(url.searchParams.get('date'), 10) || todayVN();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail('Ngày không hợp lệ');
    // weekdays=1,3 -> lịch cố định tháng: gộp giờ bận của mọi buổi trong 4 tuần
    const wd = (url.searchParams.get('weekdays') || '').split(',').filter((x) => /^[0-6]$/.test(x)).map(Number);
    const dates = wd.length ? monthlyDates(date, wd) : [date];
    const cfg = await deps.appConfig(env, deps.ctx);
    const busy = dates.length ? await availability(env, dates) : [];
    const courts = Array.from({ length: cfg.court.count }, (_, i) => ({ court: i + 1, busy: busy.filter((b) => b.court === i + 1).map((b) => [b.start_min, b.end_min]) }));
    return json({ date, dates, today: todayVN(), now: Date.now(), court: cfg.court, courts }, 200, { 'cache-control': 'no-store' });
  }
  if (m === 'POST' && p === '/api/courts/quote') {
    const body = await request.json();
    const c = (await deps.appConfig(env, deps.ctx)).court;
    const { kind, slots } = expand(c, body);
    const uid = await sessionUser(env, request);
    const phone = uid ? (await getUser(env, uid))?.phone : '';
    let promo = null; let promoError;
    try { promo = await courtPromo(env, deps, body.promo, c, kind, slots, phone); } catch (e) { if (!e.status) throw e; promoError = e.message; }
    return json({ ...quote(c, kind, slots, body.pay === 'full' ? 'full' : 'deposit', promo?.discount || 0), promo, promoError });
  }
  if (m === 'POST' && p === '/api/courts/book') return json(await book(env, deps, request, await request.json()));
  const act = /^\/api\/courts\/(S[A-Z0-9]{5})\/(paid|cancel)$/.exec(p);
  if (m === 'POST' && act) return json(act[2] === 'paid' ? await markPaid(env, deps, request, act[1]) : await cancel(env, deps, request, act[1]));
  if (m === 'GET' && p === '/api/me/courts') return json(await myCourts(env, request), 200, { 'cache-control': 'no-store' });
  if (p === '/admin' && m === 'GET') return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  if (p.startsWith('/api/admin/')) {
    if (!(await isAdmin(env, request))) return json({ error: 'Link quản lý hết hạn. Gõ /quanly trong nhóm Telegram để lấy link mới.' }, 401);
    if (m === 'GET' && p === '/api/admin/day') return json(await adminDay(env, deps, s(url.searchParams.get('date'), 10) || todayVN()), 200, { 'cache-control': 'no-store' });
    if (m === 'POST' && p === '/api/admin/book') return json(await adminBook(env, deps, await request.json()));
    if (m === 'POST' && p === '/api/admin/status') return json(await adminStatus(env, deps, await request.json()));
    return json({ error: 'Không tìm thấy' }, 404);
  }
  if (m === 'GET' && p === '/api/telegram/setup') {
    const secret = await tgSecret(env);
    if (!secret) return json({ ok: false, error: 'Chưa có TELEGRAM_BOT_TOKEN' }, 503);
    const d = await tg(env, 'setWebhook', { url: `${url.origin}/api/telegram/${secret}`, allowed_updates: ['message', 'callback_query'] });
    return json({ ok: !!d?.ok, chat: (await staffChat(env)) ? 'đã gắn nhóm' : 'chưa gắn nhóm: gõ /lichsan trong nhóm nhân viên' });
  }
  if (m === 'POST' && p.startsWith('/api/telegram/')) {
    const secret = await tgSecret(env);
    if (!secret || p !== `/api/telegram/${secret}`) return json({ error: 'Không tìm thấy' }, 404);
    await telegramWebhook(env, await request.json().catch(() => ({})), url.origin, deps);
    return json({ ok: true });
  }
  return undefined;
}

// Gửi 1 tin vào nhóm nhân viên (dùng cho đơn hàng / đặt lịch dịch vụ). Lỗi thì bỏ qua, không ảnh hưởng đơn.
export async function notifyText(env, text, markup) {
  try {
    const chat = await staffChat(env);
    if (chat) await tg(env, 'sendMessage', { chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...(markup ? { reply_markup: markup } : {}) });
  } catch (e) { console.error('Báo Telegram lỗi', e.message); }
}

// Chạy mỗi sáng (cron): lịch sân hôm nay + lịch cố định sắp hết hạn để nhắc khách gia hạn
export async function morningReport(env) {
  const chat = await staffChat(env);
  if (!chat) return;
  const today = todayVN();
  const D = db(env);
  const { results } = await D.prepare(
    `SELECT * FROM court_bookings WHERE date = ? AND (status = 'confirmed' OR (status = 'pending' AND paid_at IS NOT NULL)) ORDER BY court, start_min`,
  ).bind(today).all();
  const lines = [`📅 LỊCH SÂN HÔM NAY · ${DOW[dow(today)]} ${dm(today)}`];
  const courts = [...new Set([1, 2, ...results.map((r) => r.court)])].sort();
  for (const ct of courts) {
    const rs = results.filter((r) => r.court === ct);
    lines.push('', `Sân ${ct}${rs.length ? '' : ': trống cả ngày'}`);
    for (const r of rs) lines.push(`• ${hm(r.start_min)}–${hm(r.end_min)} ${r.name} ${r.phone}${r.kind === 'monthly' ? ' (cố định)' : ''}${r.status === 'pending' ? ' ⏳ chưa xác nhận cọc' : ''}`);
  }
  // Lịch cố định có buổi cuối trong 3 ngày tới
  const { results: ending } = await D.prepare(
    `SELECT code, name, phone, MAX(date) AS last FROM court_bookings WHERE kind = 'monthly' AND status = 'confirmed' GROUP BY code HAVING last >= ? AND last <= ?`,
  ).bind(today, addDays(today, 3)).all();
  if (ending.length) {
    lines.push('', '🔁 Lịch cố định sắp hết, nhắc khách bấm Gia hạn trong app:');
    for (const e of ending) lines.push(`• ${e.code} ${e.name} ${e.phone} · buổi cuối ${dm(e.last)}`);
  }
  await tg(env, 'sendMessage', { chat_id: chat, text: lines.join('\n') });
}

// ---- Nhắc lịch sân: cron 15 phút/lần, báo nhóm nhân viên các lượt bắt đầu trong ~45 phút tới ----
export async function courtReminders(env) {
  if (!env.DB || !(await staffChat(env))) return;
  const D = db(env);
  const today = todayVN();
  const now = new Date(Date.now() + VN);
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const { results } = await D.prepare(
    `SELECT * FROM court_bookings WHERE date = ? AND start_min > ? AND start_min <= ? AND reminded = 0 AND user_id != 'staff-block'
     AND (status = 'confirmed' OR (status = 'pending' AND paid_at IS NOT NULL)) ORDER BY start_min, court`,
  ).bind(today, nowMin, nowMin + 45).all();
  if (!results.length) return;
  const byCode = new Map();
  for (const r of results) byCode.set(r.code, [...(byCode.get(r.code) || []), r]);
  const lines = ['⏰ SẮP TỚI GIỜ CHƠI'];
  for (const rs of byCode.values()) {
    const f = rs[0];
    const where = rs.map((r) => `Sân ${r.court} ${hm(r.start_min)}–${hm(r.end_min)}`).join(', ');
    let money;
    if (f.user_id === 'staff') money = 'đặt tại quầy';
    else if (f.status === 'pending') money = '⏳ chưa xác nhận tiền chuyển';
    else if (f.kind === 'monthly') money = 'lịch cố định';
    else if (f.pay === 'full' || f.deposit >= f.amount) money = 'đã chuyển đủ';
    else money = `đã cọc ${vnd(f.deposit)}, còn thu ${vnd(f.amount - f.deposit)}`;
    lines.push(`• ${where} · ${f.name} ${f.phone} · ${money}`);
  }
  await notifyText(env, lines.join('\n'));
  await D.batch(results.map((r) => D.prepare('UPDATE court_bookings SET reminded = 1 WHERE id = ?').bind(r.id)));
}

// ---- Báo cáo bán hàng + sân cho nhóm nhân viên (thứ Hai 6h, hoặc gõ /baocao) ----
const CANCELLED = new Set([4, 5, 6, 7, 15]);
const pkTime = (x) => Date.parse(/Z$|[+-]\d\d:?\d\d$/.test(String(x)) ? x : `${x}Z`); // Pancake trả giờ UTC không kèm Z
const pct = (a, b) => (b ? ` (${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%)` : '');

// Đơn hàng tạo từ app trong khoảng ngày (giờ VN, tính cả 2 đầu). Nhận diện bằng ghi chú "[ĐƠN ZALO MINI APP]".
async function appOrders(env, deps, from, to) {
  const t0 = at(from, 0); const t1 = at(addDays(to, 1), 0);
  const out = [];
  for (let page = 1; page <= 30; page++) {
    const d = await deps.pancake(env, '/orders', { query: { page_size: 100, page_number: page, updateStatus: 'inserted_at', startDateTime: Math.floor(t0 / 1000), endDateTime: Math.floor(t1 / 1000) } });
    const list = d.data || [];
    let older = false;
    for (const o of list) {
      const t = pkTime(o.inserted_at);
      if (t < t0) { older = true; continue; }
      if (t < t1 && String(o.note || '').includes('[ĐƠN ZALO MINI APP]')) out.push(o);
    }
    if (older || list.length < 100 || page >= (d.total_pages || 1)) break;
  }
  return out;
}

async function periodStats(env, deps, c, from, to) {
  const D = db(env);
  const st = { orders: null, rev: 0, cancelled: 0, done: 0, top: [], courtMin: 0, courtRev: 0, perCourt: {}, codes: 0, staffCodes: 0, hours: {}, newUsers: 0, promos: [] };
  try {
    const orders = await appOrders(env, deps, from, to);
    const ok = orders.filter((o) => !CANCELLED.has(o.status));
    st.orders = ok.length;
    st.cancelled = orders.length - ok.length;
    st.done = ok.filter((o) => [3, 16].includes(o.status)).length;
    st.rev = ok.reduce((a, o) => a + (Number(o.total_price_after_sub_discount ?? o.total_price) || 0), 0);
    const qty = new Map();
    for (const o of ok) for (const it of o.items || []) {
      const name = it.variation_info?.name || it.name || '';
      if (name) qty.set(name, (qty.get(name) || 0) + (Number(it.quantity) || 0));
    }
    st.top = [...qty].sort((a, b) => b[1] - a[1]).slice(0, 5);
  } catch (e) { st.orderError = e.message; }
  const { results } = await D.prepare(
    `SELECT * FROM court_bookings WHERE date >= ? AND date <= ? AND status = 'confirmed' AND user_id != 'staff-block'`,
  ).bind(from, to).all();
  const codes = new Map();
  for (const r of results) {
    const m = r.end_min - r.start_min;
    st.courtMin += m;
    st.courtRev += rowPrice(c, r);
    st.perCourt[r.court] = (st.perCourt[r.court] || 0) + m;
    for (let h = Math.floor(r.start_min / 60); h * 60 < r.end_min; h++) st.hours[h] = (st.hours[h] || 0) + 1;
    codes.set(r.code, r.user_id);
  }
  st.codes = codes.size;
  st.staffCodes = [...codes.values()].filter((u) => String(u).startsWith('staff')).length;
  const u = await D.prepare('SELECT COUNT(*) AS n FROM users WHERE created_at >= ? AND created_at < ?').bind(at(from, 0), at(addDays(to, 1), 0)).first();
  st.newUsers = u?.n || 0;
  const { results: pr } = await D.prepare('SELECT code, COUNT(*) AS n, SUM(amount) AS total FROM promo_uses WHERE created_at >= ? AND created_at < ? GROUP BY code ORDER BY n DESC')
    .bind(at(from, 0), at(addDays(to, 1), 0)).all();
  st.promos = pr;
  return st;
}

export async function salesReport(env, deps, from, to, title) {
  const c = (await deps.appConfig(env, deps.ctx)).court;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  const pFrom = addDays(from, -days); const pTo = addDays(from, -1);
  const [a, b] = await Promise.all([periodStats(env, deps, c, from, to), periodStats(env, deps, c, pFrom, pTo)]);
  const L = [`📊 ${title} · ${dm(from)}–${dm(to)}`, `(so với ${dm(pFrom)}–${dm(pTo)})`, '', '🛒 ĐƠN HÀNG TỪ APP'];
  if (a.orderError) L.push(`• Không đọc được đơn Pancake: ${a.orderError}`);
  else {
    L.push(`• ${a.orders} đơn${pct(a.orders, b.orders)} · ${vnd(a.rev)}${pct(a.rev, b.rev)}`);
    if (a.done) L.push(`• Đã giao/hoàn thành: ${a.done} đơn`);
    if (a.cancelled) L.push(`• Huỷ/hoàn: ${a.cancelled} đơn`);
    if (a.top.length) L.push('• Bán chạy: ' + a.top.map(([n, q]) => `${n} (${q})`).join('; '));
  }
  const open = Math.max(1, (c.close - c.open) * 60);
  L.push('', '🏸 SÂN CẦU LÔNG');
  L.push(`• ${(a.courtMin / 60).toLocaleString('vi-VN')} giờ${pct(a.courtMin, b.courtMin)} · ${vnd(a.courtRev)}${pct(a.courtRev, b.courtRev)}`);
  L.push(`• ${a.codes} lượt đặt (${a.codes - a.staffCodes} qua app, ${a.staffCodes} tại quầy)`);
  for (let ct = 1; ct <= c.count; ct++) L.push(`• Sân ${ct}: kín ${Math.round(((a.perCourt[ct] || 0) / (open * days)) * 100)}% giờ mở cửa`);
  const busy = Object.entries(a.hours).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([h]) => `${h}h`);
  if (busy.length) L.push(`• Giờ đông nhất: ${busy.join(', ')}`);
  L.push('', '👤 KHÁCH', `• Tài khoản mới: ${a.newUsers}${pct(a.newUsers, b.newUsers)}`);
  if (a.promos.length) L.push('• Mã giảm giá: ' + a.promos.map((p) => `${p.code} ×${p.n} (-${vnd(p.total || 0)})`).join('; '));
  return L.join('\n');
}

// Ngày bắt đầu tuần (thứ Hai) chứa `date`
const monday = (date) => addDays(date, -((dow(date) + 6) % 7));

export async function weeklyReport(env, deps) {
  const chat = await staffChat(env);
  if (!chat) return;
  const to = addDays(monday(todayVN()), -1);
  await notifyText(env, await salesReport(env, deps, addDays(to, -6), to, 'BÁO CÁO TUẦN'));
}

// /baocao [truoc|thang|thangtruoc]
async function reportCommand(env, deps, text) {
  const arg = deps.plain ? deps.plain(text.split(/\s+/).slice(1).join('')) : '';
  const today = todayVN();
  if (/thangtruoc/.test(arg)) {
    const to = addDays(`${today.slice(0, 7)}-01`, -1);
    return salesReport(env, deps, `${to.slice(0, 7)}-01`, to, 'BÁO CÁO THÁNG TRƯỚC');
  }
  if (/thang/.test(arg)) return salesReport(env, deps, `${today.slice(0, 7)}-01`, today, 'BÁO CÁO THÁNG NÀY');
  if (/truoc/.test(arg)) { const to = addDays(monday(today), -1); return salesReport(env, deps, addDays(to, -6), to, 'BÁO CÁO TUẦN TRƯỚC'); }
  return salesReport(env, deps, monday(today), today, 'BÁO CÁO TUẦN NÀY');
}

// SePay báo tiền vào có mã lịch trong nội dung: đủ tiền cọc thì tự xác nhận, thiếu / lịch đã huỷ thì báo nhân viên
export async function courtPaidByBank(env, deps, code, amount, last = amount) {
  const D = db(env);
  const { results: list } = await D.prepare('SELECT * FROM court_bookings WHERE code = ? ORDER BY date, court').bind(code).all();
  if (!list.length) return;
  const f = list[0];
  const who = `${f.name} ${f.phone}`;
  if (f.status === 'cancelled' || (f.status === 'pending' && !f.paid_at && f.created_at < holdCutoff())) {
    await notifyText(env, `⚠️ Nhận ${vnd(last)} cho lịch ${code} (${who}) nhưng lịch đã huỷ hoặc hết thời gian giữ sân. Kiểm tra sân còn trống rồi liên hệ khách.`);
    return;
  }
  if (f.status === 'confirmed') {
    await notifyText(env, `💰 Nhận thêm ${vnd(last)} cho lịch ${code} (${who}), lịch đã xác nhận trước đó.`);
    return;
  }
  if (amount < f.deposit) {
    await notifyText(env, `⚠️ Lịch ${code} (${who}): đã nhận tổng ${vnd(amount)}, thiếu ${vnd(f.deposit - amount)} so với ${vnd(f.deposit)}. Chưa tự xác nhận, nhân viên kiểm tra.`);
    return;
  }
  const now = Date.now();
  if (!f.paid_at) await D.prepare('UPDATE court_bookings SET paid_at = ? WHERE code = ?').bind(now, code).run();
  const r = await D.prepare("UPDATE court_bookings SET status = 'confirmed' WHERE code = ? AND status = 'pending'").bind(code).run();
  if (!r.meta?.changes) return;
  const chat = await staffChat(env);
  if (chat && f.tg_message_id) await tg(env, 'editMessageReplyMarkup', { chat_id: chat, message_id: f.tg_message_id, reply_markup: { inline_keyboard: [] } });
  await notifyText(env, [`✅ TỰ XÁC NHẬN LỊCH ${code}: đã nhận ${vnd(amount)} (SePay)`, describe(list), `Khách: ${who}`].join('\n'));
  await settle(env, 'court', code, true);
  await ensurePancake(env, deps, code);
}
