import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The server's security policy blocks inlined data: URLs.
  build: { assetsInlineLimit: 0 },
  worker: { format: "es" },
  // Only the design preview uses this; see tools/preview_server.py.
  // SOULLINK_API=http://127.0.0.1:8802 sends /api to a real server too (to try the game player's upload end to end); `fs.allow` lets the dev server read the readers' tables in tools/data.
  server: { proxy: { "/preview-api": { target: "http://127.0.0.1:8790", ws: true }, ...(process.env.SOULLINK_API ? { "/api": { target: process.env.SOULLINK_API, ws: true } } : {}) }, fs: { allow: [".."] } },
});
