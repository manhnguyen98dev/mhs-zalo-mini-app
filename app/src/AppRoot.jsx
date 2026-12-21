import React from 'react';
import { App, ZMPRouter, AnimationRoutes, Route, SnackbarProvider } from 'zmp-ui';
import { CartProvider } from './cart.jsx';
import { ConfigProvider } from './config.jsx';
import { AuthProvider } from './auth.jsx';
import Policy from './pages/Policy.jsx';
import BottomNav from './components/BottomNav.jsx';
import Home from './pages/Home.jsx';
import Category from './pages/Category.jsx';
import Product from './pages/Product.jsx';
import Cart from './pages/Cart.jsx';
import Booking from './pages/Booking.jsx';
import Account from './pages/Account.jsx';
import Orders from './pages/Orders.jsx';
import Addresses from './pages/Addresses.jsx';
import Courts from './pages/Courts.jsx';
import CourtPay from './pages/CourtPay.jsx';
import MyCourts from './pages/MyCourts.jsx';

export default function AppRoot() {
  return (
    <App>
      <SnackbarProvider>
        <ConfigProvider>
        <AuthProvider>
        <CartProvider>
          <ZMPRouter>
            <AnimationRoutes>
              <Route path="/" element={<Home />} />
              <Route path="/category" element={<Category />} />
              <Route path="/product/:id" element={<Product />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/booking" element={<Booking />} />
              <Route path="/account" element={<Account />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/addresses" element={<Addresses />} />
              <Route path="/courts" element={<Courts />} />
              <Route path="/court-pay/:code" element={<CourtPay />} />
              <Route path="/my-courts" element={<MyCourts />} />
              <Route path="/policy" element={<Policy />} />
            </AnimationRoutes>
            <BottomNav />
          </ZMPRouter>
        </CartProvider>
        </AuthProvider>
        </ConfigProvider>
      </SnackbarProvider>
    </App>
  );
}
