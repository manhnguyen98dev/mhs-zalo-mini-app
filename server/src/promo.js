// Mã giảm giá. Shop khai báo trong tab "Cài đặt app" của Google Sheet, mỗi mã 1 dòng:
//   Mục = "Mã giảm giá" · Tên = mã (VD KHAITRUONG) · Giá trị = "10%" hoặc "50000"
//   Tuỳ chọn (cách nhau dấu ;):  hàng | sân | tất cả ; từ 300000 ; tối đa 50000 ; từ ngày 01/01/2027 ; đến 31/01/2027 ;
//                                100 lượt ; 1 lần/khách ; tắt
// Ngoài ra đọc thêm mã tạo trên Pancake POS (Khuyến mãi → Mã giảm giá), xem pancakeVouchers.
// Danh sách mã KHÔNG gửi ra /api/config; app chỉ hỏi POST /api/promo/check.
//
// Lượt dùng lưu ở bảng promo_uses (D1). Lịch sân hết hạn giữ chỗ / bị huỷ thì trả lại lượt.

const VN = 7 * 3600e3;
const todayVN = () => new Date(Date.now() + VN).toISOString().slice(0, 10);
const money = (x) => { const n = parseInt(String(x || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : null; };
const vnd = (n) => `${Number(n).toLocaleString('vi-VN')}đ`;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const ymd = (m) => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
export const normCode = (x) => String(x || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 30);

export function parsePromos(rows, plain) {
  return rows.map((r) => {
    const code = normCode(r[1]);
    const v = String(r[2] || '').trim();
    if (!code || !v) return null;
    const p = { source: 'sheet', categories: null, fromTs: null, toTs: null, code, percent: null, amount: null, scope: 'all', min: 0, max: null, from: null, to: null, limit: null, perCustomer: null, off: false };
    if (/%/.test(v)) p.percent = Math.min(100, parseFloat(v.replace(',', '.')) || 0);
    else p.amount = money(v);
    for (const raw of String(r[3] || '').split(';')) {
      const t = plain(raw).trim();
      let m;
      if (!t) continue;
      if (/^(tat|ngung|khoa)$/.test(t)) p.off = true;
      else if (/^(hang|mua hang|don hang|san pham)$/.test(t)) p.scope = 'shop';
      else if (/^(san|dat san|thue san)$/.test(t)) p.scope = 'court';
      else if (/^tat ca$/.test(t)) p.scope = 'all';
      else if ((m = /^tu ngay\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) p.from = ymd(m);
      else if ((m = /^den(?: ngay)?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t))) p.to = ymd(m);
      else if ((m = /^(?:don )?tu\s*([\d.,]+)/.exec(t))) p.min = money(m[1]) || 0;
      else if ((m = /^toi da\s*([\d.,]+)/.exec(t))) p.max = money(m[1]);
      else if ((m = /^(\d+)\s*lan\s*\/?\s*(?:moi )?khach/.exec(t))) p.perCustomer = Number(m[1]);
      else if ((m = /^(\d+)\s*luot/.exec(t))) p.limit = Number(m[1]);
    }
    if (!p.percent && !p.amount) return null;
    return p;
  }).filter(Boolean);
}

export function promoLabel(p) {
  const what = p.percent ? `Giảm ${p.percent}%${p.max ? ` (tối đa ${vnd(p.max)})` : ''}` : `Giảm ${vnd(p.amount)}`;
  const where = p.scope === 'shop' ? ' cho đơn hàng' : p.scope === 'court' ? ' tiền sân' : '';
  return `${what}${where}${p.categories ? ' (áp dụng cho một số danh mục)' : ''}${p.min ? `, đơn từ ${vnd(p.min)}` : ''}${p.to ? `, hạn ${p.to.split('-').reverse().join('/')}` : ''}`;
}

// Mã giảm giá tạo trên Pancake POS (GET /vouchers). Tên voucher = mã khách nhập.
// promo_code_info: discount, is_percent, max_discount_by_percent; coupon_info.category_ids: chỉ giảm cho các danh mục đó (gồm danh mục con)
export async function pancakeVouchers(env, deps) {
  const key = new Request('https://cache.local/pancake-vouchers-v1');
  const hit = await caches.default.match(key);
  let list;
  if (hit) list = await hit.json();
  else {
    const d = await deps.pancake(env, '/vouchers', { query: { page_size: 100 } });
    const cats = deps.flatCats((await deps.pancake(env, '/categories').catch(() => ({}))).data || []);
    const below = (id) => { const out = [String(id)]; for (const c of cats) if (String(c.parentId) === String(id)) out.push(...below(c.id)); return out; };
    list = (d.data || []).map((v) => {
      const info = v.promo_code_info || {};
      const ci = v.coupon_info || {};
      const ids = ci.is_categories && Array.isArray(ci.category_ids) && ci.category_ids.length ? [...new Set(ci.category_ids.flatMap(below))] : null;
      const ts = (x) => (x ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(x) ? x : `${x}Z`) : null);
      return {
        source: 'pancake', id: v.id, code: normCode(v.name), scope: 'all', min: 0, limit: null, perCustomer: null, from: null, to: null,
        percent: info.is_percent ? Number(info.discount) || 0 : null, amount: info.is_percent ? null : Number(info.discount) || null,
        max: Number(info.max_discount_by_percent) || null, off: !v.is_activated || v.is_removed === true,
        fromTs: ts(v.start_time), toTs: ts(v.end_time), categories: ids,
      };
    }).filter((p) => p.code && (p.percent || p.amount));
    deps.ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify(list), { headers: { 'cache-control': 'max-age=120' } })));
  }
  return list.map((p) => ({ ...p, categories: p.categories ? new Set(p.categories) : null }));
}

// Số lượt đã dùng (lịch sân chỉ tính khi còn hiệu lực)
async function used(env, code, phone, holdCutoff) {
  const active = `(u.ref NOT LIKE 'S%' OR EXISTS (SELECT 1 FROM court_bookings b WHERE b.code = u.ref
      AND (b.status = 'confirmed' OR (b.status = 'pending' AND (b.paid_at IS NOT NULL OR b.created_at > ?2)))))`;
  const all = await env.DB.prepare(`SELECT COUNT(DISTINCT u.ref) n FROM promo_uses u WHERE u.code = ?1 AND ${active}`).bind(code, holdCutoff).first();
  const mine = phone
    ? await env.DB.prepare(`SELECT COUNT(DISTINCT u.ref) n FROM promo_uses u WHERE u.code = ?1 AND u.phone = ?3 AND ${active}`).bind(code, holdCutoff, phone).first()
    : { n: 0 };
  return { all: all?.n || 0, mine: mine?.n || 0 };
}

// Trả về { code, discount, label } hoặc ném lỗi tiếng Việt
export async function applyPromo(env, promos, { code, scope, subtotal, phone, holdCutoff, eligible }) {
  const c = normCode(code);
  if (!c) return null;
  const p = promos.find((x) => x.code === c);
  const today = todayVN();
  if (!p || p.off) throw fail('Mã giảm giá không đúng hoặc đã ngừng');
  if (p.scope !== 'all' && p.scope !== scope) throw fail(p.scope === 'court' ? 'Mã này chỉ dùng khi đặt sân' : 'Mã này chỉ dùng cho đơn mua hàng');
  if (p.from && today < p.from) throw fail(`Mã dùng từ ngày ${p.from.split('-').reverse().join('/')}`);
  if (p.to && today > p.to) throw fail('Mã giảm giá đã hết hạn');
  if (p.fromTs && Date.now() < p.fromTs) throw fail(`Mã dùng từ ngày ${new Date(p.fromTs + VN).toISOString().slice(0, 10).split('-').reverse().join('/')}`);
  if (p.toTs && Date.now() > p.toTs) throw fail('Mã giảm giá đã hết hạn');
  if (p.min && subtotal < p.min) throw fail(`Mã áp dụng cho đơn từ ${vnd(p.min)}`);
  if ((p.limit || p.perCustomer) && env.DB) {
    const u = await used(env, c, phone, holdCutoff ?? Date.now() - 10 * 60e3);
    if (p.limit && u.all >= p.limit) throw fail('Mã giảm giá đã hết lượt');
    if (p.perCustomer && u.mine >= p.perCustomer) throw fail('Bạn đã dùng mã này rồi');
  }
  // Mã giới hạn danh mục: chỉ tính trên phần hàng thuộc danh mục đó
  const base = p.categories ? (eligible ? eligible(p.categories) : 0) : subtotal;
  if (p.categories && !base) throw fail(scope === 'court' ? 'Mã này không áp dụng cho tiền sân' : 'Mã này không áp dụng cho sản phẩm trong giỏ');
  let discount = p.percent ? Math.floor((base * p.percent) / 100 / 1000) * 1000 : p.amount;
  if (p.max) discount = Math.min(discount, p.max);
  discount = Math.max(0, Math.min(discount, base));
  return { code: c, discount, label: promoLabel(p) };
}

export async function recordUse(env, promo, phone, ref) {
  if (!promo || !env.DB) return;
  await env.DB.prepare('INSERT INTO promo_uses (code, phone, ref, amount, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(promo.code, phone || '', String(ref), promo.discount, Date.now()).run()
    .catch((e) => console.error('Lưu lượt dùng mã lỗi', e.message));
}

// ---- Khuyến mãi tự động theo giá trị đơn trên Pancake (promotion_advance, type discount_by_order_price) ----
// level_order_prices: [{ discount, is_percent, max_discount_by_percent, order_price_min, order_price_max }]
// coupon_info.category_ids (is_categories): chỉ tính các sản phẩm thuộc danh mục đó. promotion_classify 'exclude' = không cộng dồn.
// Bỏ qua khuyến mãi gắn nhóm/hạng khách (app không biết khách thuộc nhóm nào).
// Danh sách khuyến mãi Pancake (thu gọn, cache 2 phút) dùng chung cho khuyến mãi theo đơn và giảm giá sản phẩm
async function promotionData(env, deps) {
  const key = new Request('https://cache.local/pancake-promotions-v2');
  const hit = await caches.default.match(key);
  if (hit) return hit.json();
  const d = await deps.pancake(env, '/promotion_advance', { query: { page_size: 100 } });
  const cats = deps.flatCats((await deps.pancake(env, '/categories').catch(() => ({}))).data || []);
  const out = {
    cats: cats.map((c) => ({ id: String(c.id), parentId: c.parentId == null ? null : String(c.parentId) })),
    list: (d.data || []).filter((p) => p.is_activated && !p.is_removed).map((p) => ({
      id: p.id, name: p.name, type: p.type, promotion_classify: p.promotion_classify, start_time: p.start_time, end_time: p.end_time,
      customer_tags: p.customer_tags, customer_level_ids: p.customer_level_ids, order_sources: p.order_sources,
      level_order_prices: p.level_order_prices, coupon_info: p.coupon_info, is_activated: p.is_activated,
      items: (p.items || []).map((it) => ({ product_id: it.product_id, variation_id: it.variation_id, category_id: it.category_id,
        coupon_item_info: it.coupon_item_info, limited_quantity: it.limited_quantity, limited_quantity_used: it.limited_quantity_used })),
    })),
  };
  deps.ctx.waitUntil(caches.default.put(key, new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=120' } })));
  return out;
}
const tsOf = (x) => (x ? Date.parse(/Z|[+-]\d\d:?\d\d$/.test(x) ? x : `${x}Z`) : null);
const belowOf = (cats) => { const f = (id) => { const out = [String(id)]; for (const c of cats) if (c.parentId === String(id)) out.push(...f(c.id)); return out; }; return f; };

export async function pancakeAutoPromos(env, deps) {
  let list;
  {
    const { cats: cl, list: raw } = await promotionData(env, deps);
    const below = belowOf(cl);
    const ts = tsOf;
    list = raw.filter((p) => p.type === 'discount_by_order_price' && p.is_activated && !p.is_removed
      && !(p.customer_tags || []).length && !(p.customer_level_ids || []).length && (p.level_order_prices || []).length)
      .map((p) => {
        const ci = p.coupon_info || {};
        return {
          id: p.id, name: p.name || 'Khuyến mãi', exclude: p.promotion_classify === 'exclude',
          fromTs: ts(p.start_time), toTs: ts(p.end_time), sources: (p.order_sources || []).map(String),
          categories: ci.is_categories && (ci.category_ids || []).length ? [...new Set(ci.category_ids.flatMap(below))] : null,
          levels: p.level_order_prices.map((l) => ({ min: Number(l.order_price_min) || 0, max: Number(l.order_price_max) || 0, discount: Number(l.discount) || 0, percent: !!l.is_percent, cap: Number(l.max_discount_by_percent) || 0 }))
            .filter((l) => l.discount > 0).sort((a, b) => a.min - b.min),
        };
      }).filter((p) => p.levels.length);
  }
  return list.map((p) => ({ ...p, categories: p.categories ? new Set(p.categories) : null }));
}

const levelText = (l) => (l.percent ? `giảm ${l.discount}%${l.cap ? ` (tối đa ${vnd(l.cap)})` : ''}` : `giảm ${vnd(l.discount)}`);

// Chọn khuyến mãi tự động có lợi nhất cho giỏ. base = { subtotal, eligible(cats) }
// Trả { best: { id, name, discount, exclude, label } | null, hint: câu nhắc mua thêm | null }
// sourceId: 1 mã hoặc danh sách mã (nguồn app + nguồn cha)
const srcHit = (sources, ids) => [].concat(ids ?? []).some((x) => sources.includes(String(x)));

export function bestAuto(list, base, sourceId) {
  const now = Date.now();
  let best = null; let hint = null;
  for (const p of list) {
    if ((p.fromTs && now < p.fromTs) || (p.toTs && now > p.toTs)) continue;
    if (p.sources.length && !srcHit(p.sources, sourceId)) continue;
    const amt = p.categories ? base.eligible(p.categories) : base.subtotal;
    const lv = p.levels.filter((l) => amt >= l.min && (!l.max || amt <= l.max)).pop();
    if (lv) {
      let discount = lv.percent ? Math.floor((amt * lv.discount) / 100 / 1000) * 1000 : lv.discount;
      if (lv.percent && lv.cap) discount = Math.min(discount, lv.cap);
      discount = Math.min(discount, amt);
      if (discount > 0 && (!best || discount > best.discount)) best = { id: p.id, name: p.name, discount, exclude: p.exclude, label: `${p.name}: đơn từ ${vnd(lv.min)} ${levelText(lv)}` };
    }
    const next = p.levels.find((l) => l.min > amt);
    if (next && amt > 0 && (!hint || next.min - amt < hint.need)) {
      hint = { need: next.min - amt, text: `Mua thêm ${vnd(next.min - amt)}${p.categories ? ' (hàng trong chương trình)' : ''} để được ${levelText(next)}` };
    }
  }
  return { best, hint: hint?.text || null };
}

// ---- Giảm giá theo sản phẩm trên Pancake (promotion_advance type 'coupon') ----
// items[].coupon_item_info { discount, is_percent } gắn theo sản phẩm / biến thể / danh mục.
// coupon_info { discount, is_percent, is_categories, category_ids }: giảm cùng mức cho cả danh mục.
// Giá sale tính trên giá Pancake (basePrice). Bỏ qua khuyến mãi gắn nhóm/hạng khách hoặc hết số lượng.
export async function pancakeProductPromos(env, deps) {
  const { cats, list } = await promotionData(env, deps);
  const below = belowOf(cats);
  const now = Date.now();
  const rules = [];
  for (const p of list) {
    if (p.type !== 'coupon') continue;
    const from = tsOf(p.start_time); const to = tsOf(p.end_time);
    if ((from && now < from) || (to && now > to)) continue;
    if ((p.customer_tags || []).length || (p.customer_level_ids || []).length) continue;
    const sources = (p.order_sources || []).map(String);
    for (const it of p.items || []) {
      const ci = it.coupon_item_info || {};
      if (!(Number(ci.discount) > 0)) continue;
      if (it.limited_quantity > 0 && it.limited_quantity_used >= it.limited_quantity) continue;
      rules.push({ name: p.name, sources, productId: it.product_id ? String(it.product_id) : null, variationId: it.variation_id ? String(it.variation_id) : null,
        cats: it.category_id ? new Set(below(it.category_id)) : null, discount: Number(ci.discount), percent: !!ci.is_percent, max: Number(ci.max_discount_by_percent ?? ci.max_discount) || null });
    }
    const c = p.coupon_info || {};
    if (Number(c.discount) > 0 && c.is_categories && (c.category_ids || []).length) {
      rules.push({ name: p.name, sources, productId: null, variationId: null, cats: new Set(c.category_ids.flatMap(below)), discount: Number(c.discount), percent: !!c.is_percent, max: Number(c.max_discount_by_percent ?? c.max_discount) || null });
    }
  }
  return rules;
}

// Áp giá sale vào danh sách sản phẩm (đã có giá app). Lấy giá thấp nhất giữa giá app và giá sale Pancake.
// Thành tiền 1 dòng theo cách Pancake tính: giảm % có "Tối đa" thì mức tối đa tính cho cả dòng, không phải từng cái
export function lineTotal(v, qty) {
  const r = v.promoRule;
  if (!r || v.basePrice == null) return (v.price || 0) * qty;
  let off = r.percent ? Math.round((v.basePrice * qty * r.discount) / 100) : r.discount * qty;
  if (r.percent && r.max) off = Math.min(off, r.max);
  return Math.max(0, v.basePrice * qty - off);
}

export function withProductPromos(products, rules, sourceId) {
  if (!rules.length) return products;
  const usable = rules.filter((r) => !r.sources.length || srcHit(r.sources, sourceId));
  if (!usable.length) return products;
  return products.map((p) => {
    const pcats = p.categories.map((c) => String(c.id));
    let changed = false;
    const variations = p.variations.map((v) => {
      if (v.basePrice == null) return v;
      let best = null;
      for (const r of usable) {
        const hit = r.variationId ? r.variationId === String(v.id)
          : r.productId ? r.productId === String(p.id)
          : r.cats ? pcats.some((c) => r.cats.has(c)) : false;
        if (!hit) continue;
        let off = r.percent ? Math.round((v.basePrice * r.discount) / 100 / 1000) * 1000 : r.discount;
        if (r.percent && r.max) off = Math.min(off, r.max); // "Tối đa" trên Pancake
        const sale = Math.max(0, v.basePrice - off);
        if (!best || sale < best.sale) best = { sale, name: r.name, rule: { percent: r.percent, discount: r.discount, max: r.max || null } };
      }
      if (!best || v.price == null || best.sale >= v.price) return v;
      changed = true;
      return { ...v, price: best.sale, listPrice: Math.max(v.listPrice || 0, v.basePrice), promoName: best.name, promoRule: best.rule };
    });
    if (!changed) return p;
    const cheapest = variations.filter((v) => v.price != null).sort((a, b) => a.price - b.price)[0];
    return { ...p, variations, minPrice: cheapest?.price ?? null, minListPrice: cheapest?.listPrice ?? null, promoName: variations.find((v) => v.promoName)?.promoName };
  });
}
