import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project sites are served from /<repo-name>/, so production
// builds use base '/habitflow/'. Local dev (`npm run dev`) uses '/' so the
// app is reachable at http://localhost:5173/ directly.
// Override with VITE_BASE if you rename the repository or use a custom domain.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: process.env.VITE_BASE ?? (command === 'serve' ? '/' : '/habitflow/'),
}));
