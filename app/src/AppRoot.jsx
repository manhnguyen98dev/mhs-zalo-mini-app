import React from 'react';
import { App, ZMPRouter, AnimationRoutes, Route, SnackbarProvider } from 'zmp-ui';
import { CartProvider } from './cart.jsx';
import { ConfigProvider } from './config.jsx';
import BottomNav from './components/BottomNav.jsx';
import Home from './pages/Home.jsx';
import Category from './pages/Category.jsx';
import Product from './pages/Product.jsx';
import Cart from './pages/Cart.jsx';
import Booking from './pages/Booking.jsx';

export default function AppRoot() {
  return (
    <App>
      <SnackbarProvider>
        <ConfigProvider>
        <CartProvider>
          <ZMPRouter>
            <AnimationRoutes>
              <Route path="/" element={<Home />} />
              <Route path="/category" element={<Category />} />
              <Route path="/product/:id" element={<Product />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/booking" element={<Booking />} />
            </AnimationRoutes>
            <BottomNav />
          </ZMPRouter>
        </CartProvider>
        </ConfigProvider>
      </SnackbarProvider>
    </App>
  );
}
