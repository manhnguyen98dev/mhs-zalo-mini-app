-- Giai đoạn 1: tài khoản khách đăng nhập bằng Zalo
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,            -- id Zalo của khách (theo app)
  name TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  phone TEXT,                     -- 0xxxxxxxxx, chỉ có khi khách đồng ý chia sẻ
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_phone ON users(phone);

CREATE TABLE IF NOT EXISTS addresses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS addresses_user ON addresses(user_id);
