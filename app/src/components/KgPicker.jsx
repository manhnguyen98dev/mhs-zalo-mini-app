import React from 'react';
import { useConfig } from '../config.jsx';

// Chọn mức căng: lưu theo đơn vị 0.1 kg (số nguyên) để tránh lỗi số thập phân.
const MIN = 80, MAX = 140, STEP = 2;

export default function KgPicker({ value, onChange }) {
  const { kgPresets: PRESETS } = useConfig();
  const set = (v) => onChange(Math.max(MIN, Math.min(MAX, v)));
  const big = { width: 56, height: 56, borderRadius: 12, border: '1px solid #DDD', background: '#fff', fontSize: 24, fontWeight: 600, cursor: 'pointer' };
  return (
    <div className="lbl">
      Mức căng (kg)
      <div className="row" style={{ gap: 10 }}>
        <button style={big} onClick={() => set(value - STEP)} aria-label="Giảm 0,2 kg">−</button>
        <div style={{ flex: 1, height: 56, borderRadius: 12, background: 'var(--red-bg)', border: '2px solid var(--red)', display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 4, paddingTop: 10 }}>
          <span style={{ fontSize: 26, fontWeight: 800, color: 'var(--red)' }}>{(value / 10).toFixed(1)}</span>
          <span style={{ fontSize: 14, color: 'var(--red)' }}>kg</span>
        </div>
        <button style={big} onClick={() => set(value + STEP)} aria-label="Tăng 0,2 kg">+</button>
      </div>
      <input type="range" min={MIN / 10} max={MAX / 10} step={STEP / 10} value={value / 10}
        onChange={(e) => set(Math.round(parseFloat(e.target.value) * 10))}
        aria-label="Kéo chọn mức căng" style={{ width: '100%', accentColor: 'var(--red)', height: 28 }} />
      <div className="row wrap" style={{ gap: 6 }}>
        {PRESETS.map((p) => (
          <button key={p} className={`opt ${value === p ? 'on' : ''}`} style={{ minWidth: 58 }} onClick={() => set(p)}>{(p / 10).toFixed(1)}</button>
        ))}
      </div>
    </div>
  );
}
