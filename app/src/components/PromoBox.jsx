import React, { useState } from 'react';
import { money } from '../api.js';

// Ô nhập mã giảm giá. applied = { code, discount, label } | null; error = câu báo lỗi từ máy chủ
export default function PromoBox({ applied, error, onApply, onClear }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  async function apply() {
    const c = code.trim().toUpperCase();
    if (!c) return;
    setBusy(true);
    try { await onApply(c); } finally { setBusy(false); }
  }
  if (applied) return (
    <div className="note ok" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ flex: 1 }}>🎟 {applied.code} · −{money(applied.discount)}<br /><span style={{ fontWeight: 400, fontSize: 12 }}>{applied.label}</span></span>
      <button className="chip" style={{ border: '1px solid #9CC9A9', background: '#fff' }} onClick={() => { setCode(''); onClear(); }}>Bỏ mã</button>
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div className="row" style={{ gap: 8 }}>
        <input className="in" style={{ flex: 1, textTransform: 'uppercase' }} value={code} onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && apply()} placeholder="Mã giảm giá" autoCapitalize="characters" />
        <button className="btn" style={{ padding: '0 16px', height: 44 }} disabled={busy || !code.trim()} onClick={apply}>{busy ? '…' : 'Áp dụng'}</button>
      </div>
      {error && <span style={{ color: 'var(--red)', fontSize: 13 }}>{error}</span>}
    </div>
  );
}
