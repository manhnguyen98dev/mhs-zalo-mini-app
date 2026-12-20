export const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
export const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const todayVN = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const dowOf = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
export const dm = (d) => d.split('-').reverse().slice(0, 2).join('/');
// Mã QR chuyển khoản (VietQR) có sẵn số tiền + nội dung
export const qrUrl = (bank, amount, info) => (bank?.name && bank?.account
  ? `https://img.vietqr.io/image/${encodeURIComponent(bank.name)}-${encodeURIComponent(bank.account)}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(info)}&accountName=${encodeURIComponent(bank.owner || '')}`
  : null);
