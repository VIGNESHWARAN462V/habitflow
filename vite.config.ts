import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Base path by target:
// - GitHub Pages (default production build): '/habitflow/' — project sites
//   are served from /<repo-name>/. Override with VITE_BASE for a custom domain.
// - Native Capacitor build (`vite build --mode native`): './' relative
//   assets, because the app is served from the WebView's local origin
//   (capacitor://localhost / https://localhost), not a sub-path.
// - Local dev (`npm run dev`): '/' so http://localhost:5173/ works directly.
export default defineConfig(({ command, mode }) => ({
  plugins: [react()],
  base:
    process.env.VITE_BASE ??
    (mode === 'native' ? './' : command === 'serve' ? '/' : '/habitflow/'),
}));
