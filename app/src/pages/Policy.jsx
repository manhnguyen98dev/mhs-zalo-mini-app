import React from 'react';
import { Page, Header } from 'zmp-ui';
import { useConfig } from '../config.jsx';

// Chính sách bảo mật & Điều khoản sử dụng của Mini App (Zalo yêu cầu có tên đơn vị kinh doanh)
export default function Policy() {
  const { shop = {} } = useConfig() || {};
  const owner = shop.company || shop.name || 'Mạnh Hoàng Sport';
  const S = ({ title, children }) => (
    <div className="box" style={{ gap: 8 }}>
      <h2 className="h3">{title}</h2>
      <div style={{ fontSize: 14, lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>
    </div>
  );
  return (
    <Page className="page">
      <Header title="Chính sách & Điều khoản" />
      <div className="pad" style={{ gap: 12 }}>
        <S title="Đơn vị cung cấp">
          <span>Mini App "Mạnh Hoàng Sport" trên Zalo do <b>{owner}</b> cung cấp và vận hành.</span>
          {shop.taxId && <span>Mã số thuế / ĐKKD: {shop.taxId}</span>}
          {shop.address && <span>Địa chỉ: {shop.address}</span>}
          {shop.phoneText && <span>Hotline: {shop.phoneText}</span>}
          {shop.email && <span>Email: {shop.email}</span>}
        </S>
        <S title="1. Thông tin chúng tôi thu thập">
          <span>• Tên và ảnh đại diện Zalo: chỉ khi bạn bấm đăng nhập và đồng ý.</span>
          <span>• Số điện thoại: khi bạn đồng ý chia sẻ số Zalo hoặc tự nhập khi đặt hàng, đặt sân, đặt lịch.</span>
          <span>• Địa chỉ nhận hàng và ghi chú bạn nhập khi đặt hàng.</span>
          <span>• Lịch sử đơn hàng, lịch sân, mã giảm giá đã dùng.</span>
          <span>Chúng tôi không thu thập vị trí, danh bạ, hình ảnh hay thông tin thẻ ngân hàng.</span>
        </S>
        <S title="2. Mục đích sử dụng">
          <span>• Tạo và giao đơn hàng, xác nhận lịch sân, lịch căng vợt.</span>
          <span>• Liên hệ xác nhận đơn, báo phí giao hàng, hỗ trợ đổi trả.</span>
          <span>• Điền sẵn thông tin cho lần đặt sau, hiển thị lịch sử đơn của bạn.</span>
          <span>Chúng tôi không bán hoặc cho thuê thông tin của bạn.</span>
        </S>
        <S title="3. Chia sẻ thông tin">
          <span>Thông tin đơn hàng được chuyển vào hệ thống quản lý bán hàng của cửa hàng (Pancake POS) và đơn vị vận chuyển khi giao hàng, chỉ trong phạm vi cần thiết để xử lý đơn. Nhân viên cửa hàng nhận thông báo đơn mới để xác nhận.</span>
        </S>
        <S title="4. Lưu trữ và bảo mật">
          <span>Dữ liệu được truyền qua kết nối mã hoá (HTTPS) và chỉ nhân viên có thẩm quyền của {owner} được truy cập. Thông tin được lưu trong thời gian bạn còn sử dụng dịch vụ và theo quy định về lưu trữ chứng từ bán hàng.</span>
        </S>
        <S title="5. Quyền của bạn">
          <span>Bạn có thể xem, sửa, xoá địa chỉ trong mục Tài khoản; đăng xuất bất cứ lúc nào; hoặc liên hệ hotline để yêu cầu xoá toàn bộ dữ liệu cá nhân. Chúng tôi xử lý yêu cầu trong vòng 7 ngày làm việc.</span>
        </S>
        <S title="6. Điều khoản đặt hàng và đặt sân">
          <span>• Giá và khuyến mãi hiển thị trong app là giá áp dụng tại thời điểm đặt; cửa hàng xác nhận lại đơn và phí giao hàng qua Zalo hoặc điện thoại.</span>
          <span>• Lịch sân chưa chuyển khoản được giữ trong 10 phút. Lịch sân được huỷ miễn phí trước giờ chơi ít nhất 4 tiếng.</span>
          <span>• Đổi trả hàng theo chính sách tại cửa hàng; vui lòng liên hệ hotline để được hỗ trợ.</span>
        </S>
        <span className="muted" style={{ fontSize: 12, textAlign: 'center' }}>Cập nhật ngày 21/12/2026</span>
      </div>
    </Page>
  );
}
