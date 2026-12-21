// Điểm tích lũy: dùng chính điểm của Pancake POS (khách mua tại quầy và trên app cộng chung theo số điện thoại).
//   GET /api/me/points  -> { points, level: { name, discount, type }, value, logs: [{ amount, note, at }] }
// Đổi điểm: khách chọn "Dùng điểm" ở giỏ hàng (thanh toán tiền mặt), đơn ghi chú số điểm muốn dùng,
// nhân viên trừ điểm trên POS khi xác nhận đơn (API Pancake chưa công bố trường trừ điểm trên đơn).

const localPhone = (p) => {
  const d = String(p || '').replace(/\D/g, '').replace(/^84/, '0');
  return d.length === 9 ? `0${d}` : d;
};
const phonesOf = (c) => [c.phone_number, ...(c.phone_numbers || []), c.phone].filter(Boolean).map(localPhone);

export async function findCustomer(env, pancake, phone) {
  const want = localPhone(phone);
  if (!/^0\d{9}$/.test(want)) return null;
  const d = await pancake(env, '/customers', { query: { search: want, page_size: 20 } });
  const list = (d.data || d.customers || []).filter((c) => phonesOf(c).includes(want));
  // trùng số: lấy khách có nhiều điểm nhất
  return list.sort((a, b) => (Number(b.reward_point) || 0) - (Number(a.reward_point) || 0))[0] || null;
}

async function levels(env, pancake) {
  const key = new Request('https://cache.local/customer-levels-v1');
  const hit = await caches.default.match(key);
  if (hit) return hit.json();
  let list = [];
  try { const d = await pancake(env, '/customer_levels'); list = d.data || d.customer_levels || []; } catch (e) { console.error('Đọc hạng khách lỗi', e.message); }
  await caches.default.put(key, new Response(JSON.stringify(list), { headers: { 'cache-control': 'max-age=3600' } }));
  return list;
}

export async function customerPoints(env, pancake, phone, { pointValue } = {}) {
  const c = await findCustomer(env, pancake, phone);
  if (!c) return { points: 0, level: null, value: pointValue || null, logs: [], found: false };
  const lv = c.level_id != null ? (await levels(env, pancake)).find((l) => String(l.id) === String(c.level_id)) : null;
  let logs = [];
  try {
    const d = await pancake(env, '/customers/point_logs', { query: { customer_id: c.id, page_size: 10 } });
    logs = (d.data || d.point_logs || [])
      .filter((x) => x.customer_id == null || String(x.customer_id) === String(c.id))
      .slice(0, 10)
      .map((x) => ({ amount: Number(x.amount) || 0, note: String(x.note || '').slice(0, 120), at: x.inserted_at || null }));
  } catch (e) { console.error('Đọc lịch sử điểm lỗi', e.message); }
  return {
    found: true,
    points: Math.max(0, Math.floor(Number(c.reward_point) || 0)),
    level: lv ? { name: lv.name, discount: lv.discount ?? null, type: lv.discount_type ?? null } : null,
    value: pointValue || null,
    logs,
  };
}

// Nhân viên gõ /diem 09xxxxxxxx trong nhóm Telegram
export async function pointsText(env, pancake, phone) {
  const c = await findCustomer(env, pancake, phone);
  if (!c) return `Không tìm thấy khách có SĐT ${localPhone(phone)} trên Pancake.`;
  const r = await customerPoints(env, pancake, phone);
  const keys = Object.keys(c).filter((k) => /point|level|rank|member/i.test(k)).map((k) => `${k}=${JSON.stringify(c[k])}`).join(', ');
  return [
    `⭐ ${c.name || 'Khách'} · ${localPhone(phone)}`,
    `Điểm: ${r.points.toLocaleString('vi-VN')}${r.level ? ` · Hạng ${r.level.name}` : ''}`,
    ...r.logs.slice(0, 5).map((l) => `• ${l.amount > 0 ? '+' : ''}${l.amount} ${l.note}`),
    keys ? `(dữ liệu Pancake: ${keys})` : '',
  ].filter(Boolean).join('\n');
}
