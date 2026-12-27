import { noStyleElements } from '@iraven/odin-ui/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: '/',
  plugins: [noStyleElements(), react(), tailwindcss()],
  // One copy each, or a component of @iraven/odin-ui does not see the page's own.
  resolve: { dedupe: ['react', 'react-dom', 'react-router'] },
});
