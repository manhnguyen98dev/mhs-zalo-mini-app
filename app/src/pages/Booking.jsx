import React, { useEffect, useState } from 'react';
import { Page, Header, useNavigate, useSnackbar } from 'zmp-ui';
import { api, money } from '../api.js';
import { useConfig } from '../config.jsx';
import KgPicker from '../components/KgPicker.jsx';
import { useStrings } from '../strings.js';
import { useAuth } from '../auth.jsx';

const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

export default function Booking() {
  const nav = useNavigate();
  const { strings: SHEET_STRINGS, stringPrices: SHEET_SP = {}, pickupTimes: TIMES } = useConfig();
  const strList = useStrings();
  const STRINGS = strList?.length ? strList.map((s) => s.name) : SHEET_STRINGS;
  const SP = Object.fromEntries(STRINGS.map((n) => [n, strList?.find((s) => s.name === n)?.price ?? SHEET_SP[n]]).filter(([, v]) => v));
  const { openSnackbar } = useSnackbar();
  const [svc, setSvc] = useState('racket');
  const [strPick, setStr] = useState('');
  const [kg, setKg] = useState(100);
  const [count, setCount] = useState(1);
  const [desc, setDesc] = useState('');
  const [timePick, setTime] = useState('18h');
  const str = strPick === 'Mang cước theo' || STRINGS.includes(strPick) ? strPick : STRINGS[0];
  const time = TIMES.includes(timePick) ? timePick : TIMES[Math.floor(TIMES.length / 2)];
  const [date, setDate] = useState(today());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const auth = useAuth();
  useEffect(() => {
    const a = auth.defaultAddress;
    setName((x) => x || a?.name || auth.user?.name || '');
    setPhone((x) => x || auth.user?.phone || a?.phone || '');
  }, [auth.user, auth.defaultAddress]);

  async function submit() {
    if (!name.trim() || !phone.trim()) return openSnackbar({ text: 'Điền họ tên và số điện thoại', type: 'warning' });
    setBusy(true);
    try {
      // Chỉ tài khoản Zalo mới đặt được (503 = máy chủ chưa bật tài khoản: tạm cho đặt như cũ)
      if (!auth.loggedIn) await auth.login({ name, phone }).catch((e) => { if (e.status !== 503) throw e; });
      await api.booking({
        service: svc, time, date, customer: { name, phone },
        racket: svc === 'racket' ? { string: str, kg: kg / 10, count } : undefined,
        shoe: svc === 'shoe' ? { desc } : undefined,
      });
      openSnackbar({ text: 'Đã gửi lịch! Shop sẽ xác nhận và báo giá qua Zalo.', type: 'success', duration: 4000 });
      nav('/', { replace: true });
    } catch (e) {
      openSnackbar({ text: e.message, type: 'error' });
    } finally { setBusy(false); }
  }

  return (
    <Page className="page">
      <Header title="Đặt lịch dịch vụ" showBackIcon={false} />
      <div className="pad" style={{ gap: 10, padding: '12px 16px' }}>
        <span className="muted" style={{ fontSize: 13 }}>Đặt trước, tới cửa hàng lấy luôn. Shop báo giá qua Zalo.</span>
        <div className="box">
          <h2 className="h3">Chọn dịch vụ</h2>
          <div className="grid2" style={{ gap: 8 }}>
            <button className={`opt ${svc === 'racket' ? 'on' : ''}`} onClick={() => setSvc('racket')}>Căng vợt</button>
            <button className={`opt ${svc === 'shoe' ? 'on' : ''}`} onClick={() => setSvc('shoe')}>Thay đế giày</button>
          </div>
        </div>

        {svc === 'racket' ? (
          <div className="box">
            <h2 className="h3">Thông tin căng vợt</h2>
            <label className="lbl">Loại cước<select className="in" value={str} onChange={(e) => setStr(e.target.value)}>{STRINGS.map((s) => <option key={s} value={s}>{SP[s] ? `${s} · ${money(SP[s])}` : s}</option>)}<option>Mang cước theo</option></select></label>
            {SP[str] ? <span className="note">Tiền cước {str}: <b>{money(SP[str] * count)}</b>{count > 1 ? ` (${count} vợt)` : ''}. Công căng shop báo khi xác nhận lịch.</span> : <span className="note">Shop báo giá căng qua Zalo khi xác nhận lịch.</span>}
            <KgPicker value={kg} onChange={setKg} />
            <label className="lbl">Số vợt cần căng<input className="in" type="number" min="1" value={count} onChange={(e) => setCount(Math.max(1, parseInt(e.target.value, 10) || 1))} /></label>
          </div>
        ) : (
          <div className="box">
            <h2 className="h3">Thông tin giày</h2>
            <label className="lbl">Mô tả<input className="in" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="VD: bong đế mũi giày" /></label>
            <span className="note">Gửi ảnh giày qua Zalo của shop để được tư vấn chính xác.</span>
          </div>
        )}

        <div className="box">
          <h2 className="h3">Thời gian tới lấy</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,minmax(0,1fr))', gap: 8 }}>
            {TIMES.map((t) => <button key={t} className={`opt ${time === t ? 'on' : ''}`} style={{ padding: 0 }} onClick={() => setTime(t)}>{t}</button>)}
          </div>
          <label className="lbl">Ngày<input className="in" type="date" value={date} min={today()} onChange={(e) => setDate(e.target.value)} /></label>
        </div>

        <div className="box">
          <label className="lbl">Họ tên<input className="in" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nguyễn Văn A" /></label>
          <label className="lbl">Số điện thoại<input className="in" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xx xxx xxx" /></label>
          <button className="btn big" disabled={busy} onClick={submit}>{busy ? 'Đang gửi…' : auth.loggedIn ? 'Gửi yêu cầu đặt lịch' : 'Đăng nhập Zalo & gửi lịch'}</button>
        </div>
      </div>
    </Page>
  );
}
