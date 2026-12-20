import React from 'react';
import { useNavigate } from 'zmp-ui';
import { money } from '../api.js';

export default function ProductCard({ p }) {
  const nav = useNavigate();
  return (
    <button className="card" onClick={() => nav(`/product/${p.id}`)}>
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <div className="ph" />}
      <div className="body">
        <span className="name">{p.name}</span>
        <span className="row wrap" style={{ gap: 6, alignItems: 'baseline' }}>
          <span className="price" style={{ fontSize: 15 }}>{money(p.minPrice)}</span>
          {p.minListPrice && <span style={{ fontSize: 12, color: '#777', textDecoration: 'line-through' }}>{money(p.minListPrice)}</span>}
          {p.minListPrice && <span className="tag" style={{ fontSize: 11, padding: '2px 6px' }}>-{Math.round((1 - p.minPrice / p.minListPrice) * 100)}%</span>}
        </span>
        {!p.inStock && <span className="muted">Tạm hết hàng</span>}
      </div>
    </button>
  );
}
