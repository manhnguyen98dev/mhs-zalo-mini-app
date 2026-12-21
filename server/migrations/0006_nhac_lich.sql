-- Đánh dấu lịch sân đã nhắc nhân viên trước giờ chơi
ALTER TABLE court_bookings ADD COLUMN reminded INTEGER NOT NULL DEFAULT 0;
