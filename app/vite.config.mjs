import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import zaloMiniApp from 'zmp-vite-plugin';

export default () =>
  defineConfig({
    base: '',
    plugins: [zaloMiniApp(), react()],
    build: { assetsInlineLimit: 0 },
  });
