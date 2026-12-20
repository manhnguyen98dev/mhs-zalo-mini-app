-- Giai đoạn 2: đặt sân cầu lông. Mỗi dòng = 1 buổi trên 1 sân; 1 lần đặt (code) có thể nhiều dòng (nhiều sân / cố định tháng).
CREATE TABLE IF NOT EXISTS court_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  court INTEGER NOT NULL,
  date TEXT NOT NULL,             -- YYYY-MM-DD giờ Việt Nam
  start_min INTEGER NOT NULL,     -- phút trong ngày
  end_min INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'single',   -- single | monthly
  pay TEXT NOT NULL DEFAULT 'deposit',   -- deposit | full
  amount INTEGER NOT NULL,        -- tổng tiền cả lần đặt
  deposit INTEGER NOT NULL,       -- số tiền cần chuyển
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', -- pending | confirmed | cancelled
  paid_at INTEGER,                -- lúc khách bấm "đã chuyển khoản"
  tg_message_id INTEGER,
  pancake_order_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS court_bookings_day ON court_bookings(date, court);
CREATE INDEX IF NOT EXISTS court_bookings_code ON court_bookings(code);
CREATE INDEX IF NOT EXISTS court_bookings_user ON court_bookings(user_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
