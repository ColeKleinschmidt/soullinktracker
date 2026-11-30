import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The server's security policy blocks inlined data: URLs.
  build: { assetsInlineLimit: 0 },
  worker: { format: "es" },
});
