import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Content-Security-Policy, injected as a <meta> tag into production
 * builds only (GitHub Pages cannot set response headers, and the dev
 * server needs inline scripts / HMR websockets that a strict CSP would
 * block). The same policy ships inside the native apps' WebView.
 *
 * - script-src 'self': no inline/eval scripts (React inline *styles*
 *   still need style-src 'unsafe-inline').
 * - connect-src: the Supabase API + realtime websockets only.
 * - worker-src 'self': the PWA service worker.
 * frame-ancestors / X-Content-Type-Options cannot be set via <meta>;
 * they need real headers, which GitHub Pages doesn't offer — see
 * docs/SECURITY.md.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function cspMetaPlugin(): Plugin {
  return {
    name: 'habitflow-csp-meta',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

// Base path by target:
// - GitHub Pages (default production build): '/habitflow/' — project sites
//   are served from /<repo-name>/. Override with VITE_BASE for a custom domain.
// - Native Capacitor build (`vite build --mode native`): './' relative
//   assets, because the app is served from the WebView's local origin
//   (capacitor://localhost / https://localhost), not a sub-path.
// - Local dev (`npm run dev`): '/' so http://localhost:5173/ works directly.
export default defineConfig(({ command, mode }) => ({
  plugins: [react(), cspMetaPlugin()],
  base:
    process.env.VITE_BASE ??
    (mode === 'native' ? './' : command === 'serve' ? '/' : '/habitflow/'),
}));
