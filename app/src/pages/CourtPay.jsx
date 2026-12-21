import { payBank } from '../checkout.js';
import React, { useEffect, useState } from 'react';
import { Page, Header, useNavigate, useParams, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../config.jsx';
import { qrUrl } from '../courtUtil.js';

export default function CourtPay() {
  const { code } = useParams();
  const nav = useNavigate();
  const { openSnackbar } = useSnackbar();
  const { bank } = useConfig();
  const auth = useAuth();
  const [b, setB] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.myCourts().then((d) => setB(d.items.find((x) => x.code === code) || false)).catch(() => setB(false)); }, [code]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  if (b === null) return <Page className="page"><Header title="Chuyển cọc giữ sân" /><div className="empty">Đang tải…</div></Page>;
  if (!b) return <Page className="page"><Header title="Chuyển cọc giữ sân" /><div className="empty">Không tìm thấy lịch đặt sân</div></Page>;

  const left = Math.max(0, b.expiresAt - now);
  const expired = !b.paid && left === 0;
  const info = `${b.code} ${auth.user?.phone || ''}`.trim();
  const qr = qrUrl(bank, b.deposit, info);
  const mmss = `${String(Math.floor(left / 60000)).padStart(2, '0')}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;

  // Khách đã quét mã QR ở trên bằng app ngân hàng (không qua popup Zalo)
  async function paidByQR() {
    setBusy(true);
    try { await api.courtPaid(b.code); openSnackbar({ text: 'Đã báo shop. Shop sẽ kiểm tra và xác nhận qua Zalo.', type: 'success', duration: 4000 }); nav('/my-courts', { replace: true }); }
    catch (e) { openSnackbar({ text: e.message, type: 'error' }); }
    finally { setBusy(false); }
  }

  async function paid() {
    setBusy(true);
    try {
      // Mở popup chuyển khoản của Zalo (Checkout SDK); Zalo bản cũ thì báo đã chuyển như trước
      const pay = await payBank(b.deposit, info, `Cọc sân ${b.code}`);
      await api.courtPaid(b.code, pay.zaloOrderId); openSnackbar({ text: 'Đã báo shop. Shop sẽ kiểm tra và xác nhận qua Zalo.', type: 'success', duration: 4000 }); nav('/my-courts', { replace: true }); }
    catch (e) { openSnackbar({ text: e.message, type: e.cancelled ? 'warning' : 'error' }); }
    finally { setBusy(false); }
  }

  return (
    <Page className="page">
      <Header title="Chuyển cọc giữ sân" />
      <div className="pad" style={{ gap: 10, padding: '12px 16px' }}>
        <div className="box" style={{ gap: 6 }}>
          <b style={{ fontSize: 14 }}>{b.title}</b>
          <span className="muted" style={{ fontSize: 13 }}>Mã đặt sân: <b>{b.code}</b> · Tổng {money(b.amount)}</span>
        </div>
        {expired ? (
          <div className="box" style={{ textAlign: 'center' }}>
            <span>Đã quá 10 phút giữ sân nên khung giờ đã được mở lại.</span>
            <button className="btn big" onClick={() => nav('/courts', { replace: true })}>Đặt lại</button>
          </div>
        ) : (
          <>
            <div className="box" style={{ alignItems: 'center', textAlign: 'center' }}>
              {qr ? <img src={qr} alt="Mã QR chuyển khoản" style={{ width: 240, maxWidth: '100%', borderRadius: 12 }} />
                : <div className="muted" style={{ padding: 20 }}>Shop chưa cài tài khoản nhận tiền, vui lòng chat với shop.</div>}
              {bank?.account && <span style={{ fontSize: 13 }}>{bank.name} · <b>{bank.account}</b><br />{bank.owner}</span>}
              <div className="between" style={{ width: '100%', fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Số tiền</span><b className="price">{money(b.deposit)}</b></div>
              <div className="between" style={{ width: '100%', fontSize: 14 }}><span className="muted" style={{ fontSize: 14 }}>Nội dung</span><b>{info}</b></div>
            </div>
            {!b.paid && <div className="note">Còn <b>{mmss}</b> để chuyển khoản. Bấm <b>Chuyển khoản</b> để mở app ngân hàng (đã điền sẵn số tiền), hoặc quét mã ở trên. Shop kiểm tra và xác nhận qua Zalo.</div>}
            {b.paid ? <span className="note">Bạn đã báo chuyển khoản. Shop đang kiểm tra.</span>
              : <>
                <button className="btn big" disabled={busy} onClick={paid}>{busy ? 'Đang mở…' : 'Chuyển khoản'}</button>
                <button className="btn outline" disabled={busy} onClick={paidByQR}>Tôi đã chuyển bằng mã QR</button>
              </>}
          </>
        )}
      </div>
    </Page>
  );
}
