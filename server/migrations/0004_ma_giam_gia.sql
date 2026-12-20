-- Mã giảm giá: lượt dùng (ref = mã lịch sân Sxxxxx hoặc O<mã đơn Pancake>)
CREATE TABLE IF NOT EXISTS promo_uses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  ref TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promo_uses_code ON promo_uses (code, phone);
-- Lịch sân: mã đã dùng và phần giảm của từng buổi (để doanh thu trang quản lý đúng)
ALTER TABLE court_bookings ADD COLUMN promo TEXT;
ALTER TABLE court_bookings ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;
