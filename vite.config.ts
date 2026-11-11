import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function injectMobileDrawerInDevelopment(): Plugin {
  return {
    name: "darkfinmo-mobile-drawer-dev",
    transformIndexHtml: {
      order: "post",
      handler(html, context) {
        const script = '<script type="module" src="/mobile-nav.mjs"></script>';
        if (!context.server || html.includes(script)) return html;
        return html.replace(/<\/body>/i, `${script}\n</body>`);
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), injectMobileDrawerInDevelopment()],
  publicDir: false,
  base: "/",
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: process.env.API_PROXY_TARGET || "http://127.0.0.1:3000",
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    manifest: true,
    sourcemap: false,
  },
});
