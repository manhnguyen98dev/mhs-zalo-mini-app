const BASE = import.meta.env.VITE_API_BASE || '';

export const TOKEN_KEY = 'mhs_session_v1';
const token = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };

async function req(path, opts = {}) {
  const t = token();
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Không kết nối được, thử lại sau'), { status: res.status });
  return data;
}

export const api = {
  config: () => req('/api/config'),
  categories: () => req('/api/categories'),
  // Trả về { items, total, page, pages }
  products: ({ category, q, page, size, kind, sort, instock } = {}) => {
    const p = new URLSearchParams();
    if (category) p.set('category', category);
    if (q) p.set('q', q);
    if (kind) p.set('kind', kind);
    if (sort) p.set('sort', sort);
    if (instock) p.set('instock', '1');
    if (size) p.set('size', size);
    if (page) p.set('page', page);
    return req(`/api/products?${p}`);
  },
  product: (id) => req(`/api/products/${encodeURIComponent(id)}`),
  order: (body) => req('/api/orders', { method: 'POST', body: JSON.stringify(body) }),
  booking: (body) => req('/api/bookings', { method: 'POST', body: JSON.stringify(body) }),
  // Tài khoản khách
  guest: (body) => req('/api/auth/guest', { method: 'POST', body: JSON.stringify(body) }),
  login: (accessToken) => req('/api/auth/login', { method: 'POST', body: JSON.stringify({ accessToken }) }),
  phone: (accessToken, phoneToken) => req('/api/auth/phone', { method: 'POST', body: JSON.stringify({ accessToken, phoneToken }) }),
  me: () => req('/api/me'),
  saveAddress: (a) => req('/api/me/addresses', { method: 'POST', body: JSON.stringify(a) }),
  deleteAddress: (id) => req(`/api/me/addresses/${id}`, { method: 'DELETE' }),
  myOrders: (page = 1) => req(`/api/me/orders?page=${page}`),
  myPoints: () => req('/api/me/points'),
  strings: () => req('/api/strings'),
  // Đặt sân
  courts: (date, weekdays) => req(`/api/courts?date=${date}${weekdays ? `&weekdays=${weekdays}` : ''}`),
  checkoutCod: (body) => req('/api/checkout/cod', { method: 'POST', body: JSON.stringify(body) }),
  checkoutQr: (amount, info) => req(`/api/checkout/qr?amount=${encodeURIComponent(amount)}&info=${encodeURIComponent(info || '')}`),
  cartQuote: (body) => req('/api/cart/quote', { method: 'POST', body: JSON.stringify(body) }),
  promoCheck: (body) => req('/api/promo/check', { method: 'POST', body: JSON.stringify(body) }),
  courtQuote: (body) => req('/api/courts/quote', { method: 'POST', body: JSON.stringify(body) }),
  courtBook: (body) => req('/api/courts/book', { method: 'POST', body: JSON.stringify(body) }),
  courtPaid: (code, zaloOrderId) => req(`/api/courts/${code}/paid`, { method: 'POST', body: JSON.stringify({ zaloOrderId }) }),
  courtCancel: (code) => req(`/api/courts/${code}/cancel`, { method: 'POST', body: '{}' }),
  myCourts: () => req('/api/me/courts'),
};

export const money = (n) => (n == null ? 'Liên hệ' : `${Number(n).toLocaleString('vi-VN')}đ`);

// Thông tin cửa hàng (hiện ở trang chủ)
export const SHOP = {
  name: 'Mạnh Hoàng Sport',
  address: '192 đường 4A, Lê Hương, Thanh Hóa',
  hours: '7h–22h',
  phone: '0325696333',
  phoneText: '0325.696.333',
};

// Các môn ở trang chủ: tìm theo tên sản phẩm (danh mục trên Pancake đang chia theo loại hàng, không theo môn)
export const SPORTS = [
  { key: 'cau-long', label: 'Cầu lông', q: 'cầu lông' },
  { key: 'pickleball', label: 'Pickleball', q: 'pickleball' },
  { key: 'bong-da', label: 'Bóng đá', q: 'bóng đá' },
  { key: 'bong-chuyen', label: 'Bóng chuyền', q: 'bóng chuyền' },
  { key: 'bong-ro', label: 'Bóng rổ', q: 'bóng rổ' },
];

// Danh mục hiện ở trang Danh mục (id theo Pancake). Bỏ bớt danh mục trùng, danh mục theo hãng, KM.
export const CATEGORY_CHIPS = [
  { key: 'vot-cl', label: 'Vợt cầu lông', q: 'vợt cầu lông' },
  { key: 'vot-pk', label: 'Vợt pickleball', q: 'vợt pickleball' },
  { key: 'giay-cl', label: 'Giày cầu lông', cat: '1843017373,615026044' },
  { key: 'giay-pk', label: 'Giày pickleball', cat: '1229029281,1536015475' },
  { key: 'giay', label: 'Giày thể thao', cat: '615032710,1027244' },
  { key: 'quan-ao', label: 'Quần áo', cat: '922026989,1229029285,615030099' },
  { key: 'cuoc', label: 'Cước', cat: '615032713,615032705' },
  { key: 'cau', label: 'Quả cầu lông', cat: '1843022034,308027257' },
  { key: 'quan-can', label: 'Quấn cán', cat: '615032712' },
  { key: 'tat', label: 'Tất', cat: '615032714' },
  { key: 'balo', label: 'Balo, túi', cat: '1229029284' },
  { key: 'bao-ho', label: 'Đồ bảo hộ', cat: '1843022033' },
  { key: 'bong', label: 'Bóng', cat: '615032700,615032711,308025459,1229029282,1536022166' },
];

// Loại cước căng vợt. Sửa theo cước shop đang dùng.
export const STRINGS = ['[Cước 1]', '[Cước 2]', '[Cước 3]'];
