import React, { useEffect, useMemo, useState } from 'react';
import { Page, Header, useLocation } from 'zmp-ui';
import { api } from '../api.js';
import { useConfig } from '../config.jsx';
import ProductCard from '../components/ProductCard.jsx';

export default function Category() {
  const { categoryChips: CATEGORY_CHIPS } = useConfig();
  const { search } = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const [chip, setChip] = useState(null); // một mục trong CATEGORY_CHIPS
  const [sort, setSort] = useState('asc');
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const kind = params.get('kind');
  const q = chip ? chip.q || '' : params.get('q') || '';
  const cat = chip ? chip.cat || '' : params.get('cat') || '';

  useEffect(() => {
    setList(null); setErr('');
    api.products({ category: cat, q }).then(setList).catch((e) => setErr(e.message));
  }, [cat, q]);

  const shown = useMemo(() => {
    let xs = list || [];
    if (kind) xs = xs.filter((p) => p.kind === kind);
    return [...xs].sort((a, b) => ((a.minPrice ?? 1e12) - (b.minPrice ?? 1e12)) * (sort === 'asc' ? 1 : -1));
  }, [list, kind, sort]);

  const title = chip ? chip.label : params.get('label') || (q ? `Tìm: ${q}` : 'Danh mục sản phẩm');

  return (
    <Page className="page">
      <Header title={title} />
      <div style={{ background: '#fff', padding: '10px 16px', borderBottom: '1px solid var(--line)' }}>
        <div className="scroll-x">
          <button className={`chip ${!chip ? 'on' : ''}`} style={{ background: !chip ? undefined : 'var(--bg)' }} onClick={() => setChip(null)}>Tất cả</button>
          {CATEGORY_CHIPS.map((c) => (
            <button key={c.key} className={`chip ${chip?.key === c.key ? 'on' : ''}`} style={{ background: chip?.key === c.key ? undefined : 'var(--bg)' }} onClick={() => setChip(c)}>{c.label}</button>
          ))}
        </div>
      </div>
      <div className="pad" style={{ gap: 12 }}>
        <div className="between muted" style={{ fontSize: 13 }}>
          <span>{list ? `${shown.length} sản phẩm` : ''}</span>
          <button className="opt" style={{ border: 0, background: 'none' }} onClick={() => setSort(sort === 'asc' ? 'desc' : 'asc')}>Giá {sort === 'asc' ? 'thấp → cao' : 'cao → thấp'}</button>
        </div>
        {err && <div className="empty">{err}</div>}
        {!list && !err && <div className="empty">Đang tải…</div>}
        {list && !shown.length && <div className="empty">Chưa có sản phẩm</div>}
        <div className="grid2">{shown.map((p) => <ProductCard key={p.id} p={p} />)}</div>
      </div>
    </Page>
  );
}
