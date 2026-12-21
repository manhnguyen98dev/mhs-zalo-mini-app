import React from 'react';
import { useNavigate, useLocation } from 'zmp-ui';
import { useCart } from '../cart.jsx';

const I = {
  home: <path d="M3 11l9-7 9 7v9h-6v-6H9v6H3z" />,
  cat: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  cal: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
  cart: <><path d="M3 4h2l2.5 11h11L21 7H7" /><circle cx="9" cy="19.5" r="1.5" /><circle cx="17" cy="19.5" r="1.5" /></>,
};

const TABS = [
  { to: '/', label: 'Trang chủ', icon: 'home' },
  { to: '/category', label: 'Danh mục', icon: 'cat' },
  { to: '/booking', label: 'Đặt lịch', icon: 'cal' },
  { to: '/cart', label: 'Giỏ hàng', icon: 'cart' },
  { to: '/account', label: 'Tài khoản', icon: 'user' },
];

export default function BottomNav() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const { count } = useCart();
  if (pathname.startsWith('/product') || pathname === '/orders' || pathname === '/addresses' || pathname.startsWith('/court') || pathname === '/my-courts' || pathname === '/policy') return null; // trang sản phẩm có thanh mua riêng
  return (
    <nav className="nav">
      {TABS.map((t) => (
        <button key={t.to} className={pathname === t.to ? 'on' : ''} onClick={() => nav(t.to, { animate: false })}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{I[t.icon]}</svg>
          {t.label}
          {t.icon === 'cart' && count > 0 && <span className="badge">{count}</span>}
        </button>
      ))}
    </nav>
  );
}
