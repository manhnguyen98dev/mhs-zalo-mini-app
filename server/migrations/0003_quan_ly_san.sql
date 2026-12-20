-- Trang quản lý: giá nhân viên tự nhập cho lịch khách gọi điện / đến trực tiếp (để trống = tính theo bảng giá)
ALTER TABLE court_bookings ADD COLUMN custom_price INTEGER;
