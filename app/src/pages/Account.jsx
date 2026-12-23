import React, { useEffect, useState } from 'react';
import { api, money } from '../api.js';
import { Page, Header, useNavigate, useSnackbar } from 'zmp-ui';
import { openChat } from 'zmp-sdk/apis';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../config.jsx';

const Row = ({ title, sub, onClick }) => (
  <button className="between" onClick={onClick} style={{ border: 0, background: 'none', padding: '12px 0', width: '100%', textAlign: 'left', cursor: 'pointer', borderTop: '1px solid #EEE' }}>
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><b style={{ fontSize: 14, fontWeight: 600 }}>{title}</b>{sub && <span className="muted">{sub}</span>}</span>
    <span aria-hidden="true" style={{ color: '#999' }}>›</span>
  </button>
);

export default function Account() {
  const auth = useAuth();
  const { shop } = useConfig();
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const [busy, setBusy] = useState(false);
  // Điểm tích lũy (điểm Pancake, cộng chung khi mua tại cửa hàng)
  const [pts, setPts] = useState(null);
  const [showLogs, setShowLogs] = useState(false);
  useEffect(() => { if (auth.user?.phone && !auth.user?.guest) api.myPoints().then(setPts).catch(() => setPts(null)); }, [auth.user?.phone]);
  const run = (fn) => async () => {
    setBusy(true);
    try { await fn(); } catch (e) { openSnackbar({ text: e.message || 'Có lỗi, thử lại sau', type: 'error' }); } finally { setBusy(false); }
  };
  const chat = () => (shop.zaloOA
    ? openChat({ type: 'oa', id: shop.zaloOA }).catch(() => { window.location.href = `https://zalo.me/${shop.zaloOA}`; })
    : (window.location.href = `tel:${shop.phone}`));

  if (!auth.ready) return <Page className="page"><Header title="Tài khoản" showBackIcon={false} /><div className="empty">Đang tải…</div></Page>;

  if (!auth.loggedIn) return (
    <Page className="page">
      <Header title="Tài khoản" showBackIcon={false} />
      <div className="pad" style={{ gap: 12 }}>
        <div className="box" style={{ alignItems: 'center', textAlign: 'center', padding: 24 }}>
          <div style={{ width: 64, height: 64, borderRadius: 32, background: '#ECEAE5' }} />
          <b style={{ fontSize: 16 }}>Chào bạn!</b>
          <span className="muted" style={{ fontSize: 13 }}>Đăng nhập bằng Zalo để đặt hàng, đặt lịch căng vợt, lưu địa chỉ và xem lại đơn đã mua.</span>
          <button className="btn big" style={{ width: '100%' }} disabled={busy} onClick={run(auth.login)}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập bằng Zalo'}</button>
        </div>
        <div className="box" style={{ gap: 0, paddingTop: 2, paddingBottom: 2 }}>
          <Row title="Chat với shop" sub="Hỏi giá căng vợt, in áo, tư vấn" onClick={chat} />
          <Row title="Chính sách & Điều khoản" onClick={() => nav('/policy')} />
        </div>
      </div>
    </Page>
  );

  const { user, defaultAddress } = auth;
  return (
    <Page className="page">
      <Header title="Tài khoản" showBackIcon={false} />
      <div className="pad" style={{ gap: 12 }}>
        <div className="box" style={{ flexDirection: 'row', alignItems: 'center' }}>
          {user.avatar ? <img src={user.avatar} alt="" style={{ width: 56, height: 56, borderRadius: 28, objectFit: 'cover' }} /> : <div style={{ width: 56, height: 56, borderRadius: 28, background: '#ECEAE5' }} />}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
            <b style={{ fontSize: 16 }}>{user.name || 'Khách Zalo'}</b>
            {user.phone
              ? <span className="muted" style={{ fontSize: 13 }}>{user.phone}</span>
              : <button className="btn outline" style={{ height: 34, alignSelf: 'flex-start' }} disabled={busy} onClick={run(auth.sharePhone)}>Liên kết số điện thoại</button>}
          </div>
        </div>
        {user.phone && pts && !pts.guest && (
          <div className="box" style={{ gap: 6 }}>
            <div className="between">
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span className="muted" style={{ fontSize: 12 }}>Điểm tích lũy</span>
                <b style={{ fontSize: 20 }}>⭐ {pts.points.toLocaleString('vi-VN')} điểm</b>
              </span>
              {pts.level && <span className="chip on" style={{ fontSize: 12 }}>Hạng {pts.level.name}</span>}
            </div>
            {pts.value > 0 && pts.points > 0 && <span className="muted" style={{ fontSize: 12 }}>≈ {money(pts.points * pts.value)} khi dùng</span>}
            <span className="muted" style={{ fontSize: 12 }}>Mua tại cửa hàng hoặc trên app đều được cộng điểm theo số điện thoại. Chọn "Dùng điểm" ở giỏ hàng để trừ vào đơn.</span>
            {pts.logs?.length > 0 && <button className="btn outline" style={{ height: 32, alignSelf: 'flex-start' }} onClick={() => setShowLogs(!showLogs)}>{showLogs ? 'Ẩn lịch sử' : 'Lịch sử điểm'}</button>}
            {showLogs && pts.logs.map((l, i) => (
              <div key={i} className="between" style={{ fontSize: 13, borderTop: '1px solid #EEE', paddingTop: 6 }}>
                <span className="muted" style={{ fontSize: 13 }}>{l.note || (l.amount > 0 ? 'Cộng điểm' : 'Dùng điểm')}{l.at ? ` · ${new Date(/Z|[+-]\d\d:?\d\d$/.test(l.at) ? l.at : `${l.at}Z`).toLocaleDateString('vi-VN')}` : ''}</span>
                <b style={{ color: l.amount < 0 ? 'var(--red)' : undefined }}>{l.amount > 0 ? '+' : ''}{l.amount}</b>
              </div>
            ))}
          </div>
        )}
        {user.guest && <span className="note">Bạn đang dùng tài khoản khách theo máy này: xem được đơn và lịch sân đã đặt trên máy. Điểm tích lũy và lịch sử mua theo số điện thoại sẽ hiện khi đăng nhập Zalo.</span>}
        {!user.phone && <span className="note">Liên kết số điện thoại Zalo để xem lại đơn đã mua và điền sẵn khi đặt hàng.</span>}
        <div className="box" style={{ gap: 0, paddingTop: 2, paddingBottom: 2 }}>
          <Row title="Đơn hàng của tôi" sub="Theo dõi đơn, mua lại nhanh" onClick={() => nav('/orders')} />
          <Row title="Địa chỉ nhận hàng" sub={defaultAddress ? defaultAddress.address : 'Chưa có địa chỉ'} onClick={() => nav('/addresses')} />
          <Row title="Lịch sân của tôi" sub="Đặt sân cầu lông, xem lịch đã đặt" onClick={() => nav('/my-courts')} />
          <Row title="Đặt lịch căng vợt / thay đế" onClick={() => nav('/booking', { animate: false })} />
          <Row title="Chat với shop" onClick={chat} />
          <Row title="Chính sách & Điều khoản" onClick={() => nav('/policy')} />
        </div>
        <button className="btn outline" onClick={auth.logout}>Đăng xuất</button>
      </div>
    </Page>
  );
}
