// Đồng bộ trạng thái đơn hàng app từ Pancake POS.
//
//   POST /api/pancake/webhook/<khoá>   Pancake gửi khi đơn tạo/cập nhật (Cấu hình > Nâng cao > Kết nối bên thứ 3 > Webhook/API, loại "orders")
//   Cron 15 phút: kiểm tra lại các đơn chưa xong (phòng khi webhook lỡ)
//   Nhân viên gõ /webhook trong nhóm Telegram để lấy đường dẫn (khoá không bao giờ hiện trong app).
//
// Mỗi lần trạng thái đổi: ghi app_orders + order_events, rồi gọi onStatusChange (chỗ nối tích điểm / tin Zalo sau này).

export const APP_NOTE = '[ĐƠN ZALO MINI APP]';
export const DONE = new Set([3, 16]);           // Đã nhận, Hoàn thành
export const CANCEL = new Set([4, 5, 6, 7, 15]); // Đang hoàn, Đã hoàn, Đã huỷ, Đã xoá, Hoàn một phần
const FINAL = (st) => DONE.has(st) || CANCEL.has(st);
const localPhone = (p) => String(p || '').replace(/\D/g, '').replace(/^84/, '0');

export async function trackOrder(env, { id, phone, total, status = 0, userId = null }) {
  if (!env.DB || id == null) return;
  const now = Date.now();
  await env.DB.prepare(
    'INSERT OR IGNORE INTO app_orders (order_id, phone, total, status, created_at, updated_at, checked_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(String(id), localPhone(phone), Math.round(Number(total) || 0), status, now, now, now, userId).run();
}

// Nhận 1 đơn Pancake (từ webhook hoặc kiểm tra định kỳ). Trả về true nếu trạng thái đổi.
export async function applyOrder(env, deps, o, via) {
  if (!o || o.id == null || o.status == null) return false;
  const D = env.DB;
  const id = String(o.id);
  const status = Number(o.status);
  const now = Date.now();
  let row = await D.prepare('SELECT * FROM app_orders WHERE order_id = ?').bind(id).first();
  if (!row) {
    // đơn app tạo trước khi có bảng này (nhận ra qua ghi chú) thì theo dõi luôn; đơn khác bỏ qua
    if (!String(o.note || '').includes(APP_NOTE)) return false;
    await trackOrder(env, { id, phone: o.bill_phone_number, total: o.total_price_after_sub_discount ?? o.total_price, status: -1 });
    row = { order_id: id, status: -1 };
  }
  const total = Number(o.total_price_after_sub_discount ?? o.total_price);
  await D.prepare('UPDATE app_orders SET status = ?, total = COALESCE(?, total), updated_at = ?, checked_at = ? WHERE order_id = ?')
    .bind(status, Number.isFinite(total) ? Math.round(total) : null, now, now, id).run();
  if (row.status === status) return false;
  const from = row.status < 0 ? null : row.status;
  await D.prepare('INSERT INTO order_events (order_id, from_status, to_status, via, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, from, status, via, now).run();
  await onStatusChange(env, deps, { ...row, status }, from, status).catch((e) => console.error('Xử lý đổi trạng thái lỗi', id, e.message));
  return true;
}

// Chỗ nối các tính năng theo trạng thái đơn (tích điểm, giới thiệu, tin Zalo). Hiện chỉ ghi lịch sử.
async function onStatusChange(env, deps, order, from, to) {} // eslint-disable-line no-unused-vars

async function webhookKey(env) {
  const D = env.DB;
  const r = await D.prepare("SELECT value FROM settings WHERE key = 'pancake_webhook_key'").first();
  if (r?.value) return r.value;
  const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await D.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('pancake_webhook_key', ?)").bind(key).run();
  return (await D.prepare("SELECT value FROM settings WHERE key = 'pancake_webhook_key'").first()).value;
}
export async function webhookUrl(env, origin) { return `${origin}/api/pancake/webhook/${await webhookKey(env)}`; }

// Pancake có thể gửi { data: đơn }, { type, data }, mảng, hoặc chính đơn
function ordersIn(body) {
  const x = body?.data ?? body?.order ?? body;
  const list = Array.isArray(x) ? x : [x];
  return list.filter((o) => o && typeof o === 'object' && o.id != null && o.status != null);
}

export async function pancakeWebhook(env, deps, request, key) {
  if (!env.DB) return { status: 503, body: { error: 'Chưa có cơ sở dữ liệu' } };
  if (key !== (await webhookKey(env))) return { status: 404, body: { error: 'Không tìm thấy' } };
  const body = await request.json().catch(() => null);
  let changed = 0;
  for (const o of ordersIn(body)) if (await applyOrder(env, deps, o, 'webhook')) changed++;
  return { status: 200, body: { ok: true, changed } };
}

// Cron: kiểm tra lại tối đa 20 đơn chưa xong, đơn lâu chưa kiểm tra nhất trước. Bỏ đơn quá 60 ngày.
export async function syncOpenOrders(env, deps) {
  if (!env.DB) return;
  const D = env.DB;
  const old = Date.now() - 60 * 864e5;
  const { results } = await D.prepare(
    'SELECT order_id FROM app_orders WHERE status NOT IN (3, 16, 4, 5, 6, 7, 15) AND created_at > ? ORDER BY checked_at LIMIT 20',
  ).bind(old).all();
  for (const r of results) {
    try {
      const d = await deps.pancake(env, `/orders/${r.order_id}`);
      const o = d.data ?? d.order ?? d;
      if (o?.id != null) await applyOrder(env, deps, o, 'poll');
      else await D.prepare('UPDATE app_orders SET checked_at = ? WHERE order_id = ?').bind(Date.now(), r.order_id).run();
    } catch (e) {
      await D.prepare('UPDATE app_orders SET checked_at = ? WHERE order_id = ?').bind(Date.now(), r.order_id).run();
      console.error('Kiểm tra đơn lỗi', r.order_id, e.message);
    }
  }
}

export { FINAL };
