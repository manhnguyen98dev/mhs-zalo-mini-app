import React, { useState } from 'react';
import { Page, Header, useSnackbar } from 'zmp-ui';
import { useAuth } from '../auth.jsx';

const EMPTY = { id: null, name: '', phone: '', address: '', isDefault: false };

export default function Addresses() {
  const auth = useAuth();
  const { openSnackbar } = useSnackbar();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    setBusy(true);
    try { await auth.saveAddress(form); setForm(null); openSnackbar({ text: 'Đã lưu địa chỉ', type: 'success' }); }
    catch (e) { openSnackbar({ text: e.message, type: 'error' }); }
    finally { setBusy(false); }
  }
  async function remove(id) {
    setBusy(true);
    try { await auth.deleteAddress(id); setForm(null); } catch (e) { openSnackbar({ text: e.message, type: 'error' }); } finally { setBusy(false); }
  }

  if (!auth.loggedIn) return <Page className="page"><Header title="Địa chỉ nhận hàng" /><div className="empty">Đăng nhập Zalo ở tab Tài khoản để lưu địa chỉ.</div></Page>;

  if (form) return (
    <Page className="page">
      <Header title={form.id ? 'Sửa địa chỉ' : 'Thêm địa chỉ'} onBackClick={() => setForm(null)} />
      <div className="pad" style={{ gap: 12 }}>
        <div className="box">
          <label className="lbl">Họ tên người nhận<input className="in" value={form.name} onChange={set('name')} /></label>
          <label className="lbl">Số điện thoại<input className="in" type="tel" value={form.phone} onChange={set('phone')} /></label>
          <label className="lbl">Địa chỉ<textarea className="in" rows={3} value={form.address} onChange={set('address')} placeholder="Số nhà, đường, phường/xã, quận/huyện" /></label>
          <label className="row" style={{ fontSize: 14 }}><input type="checkbox" checked={!!form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} /> Đặt làm địa chỉ mặc định</label>
          <button className="btn big" disabled={busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu địa chỉ'}</button>
          {form.id && <button className="btn outline" disabled={busy} onClick={() => remove(form.id)}>Xoá địa chỉ này</button>}
        </div>
      </div>
    </Page>
  );

  return (
    <Page className="page">
      <Header title="Địa chỉ nhận hàng" />
      <div className="pad" style={{ gap: 12 }}>
        {auth.addresses.map((a) => (
          <button key={a.id} className="box" style={{ border: a.isDefault ? '2px solid var(--red)' : 0, textAlign: 'left', cursor: 'pointer', gap: 6 }} onClick={() => setForm(a)}>
            <div className="between"><b style={{ fontSize: 14 }}>{a.name} · {a.phone}</b>{a.isDefault && <span className="tag">Mặc định</span>}</div>
            <span className="muted" style={{ fontSize: 13 }}>{a.address}</span>
          </button>
        ))}
        {!auth.addresses.length && <div className="empty">Chưa có địa chỉ nào</div>}
        <button className="dash" onClick={() => setForm({ ...EMPTY, name: auth.user?.name || '', phone: auth.user?.phone || '' })}>+ Thêm địa chỉ mới</button>
      </div>
    </Page>
  );
}
