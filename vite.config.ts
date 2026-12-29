import { defineConfig, type Plugin } from "vite";

/**
 * The page draws emoji as one-color icons (Noto Emoji, bundled). An emoji
 * followed by U+FE0F asks for the system's colored picture instead, so that
 * mark is taken out of the client's own text as it's bundled.
 */
const plainEmoji: Plugin = {
  name: "plain-emoji",
  transform: (code, id) => (/[\\/]src[\\/](client|shared)[\\/].*\.ts$/.test(id) && code.includes("\uFE0F") ? { code: code.replaceAll("\uFE0F", ""), map: null } : null),
};

// The client is a plain TypeScript + Three.js app. In dev, Vite serves it on
// 5173 and the game server runs separately on 8787 (the client connects to it
// over a WebSocket). In production, `npm run build` emits the client into
// dist/client and the server serves those static files itself.
export default defineConfig({
  root: "src/client",
  plugins: [plainEmoji],
  publicDir: "public",
  build: {
    outDir: "../../dist/client",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // three.js and xterm change rarely: their own chunks cache across releases.
        manualChunks: { three: ["three"], xterm: ["@xterm/xterm", "@xterm/addon-fit", "@xterm/headless"] },
      },
    },
    chunkSizeWarningLimit: 800,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
});
