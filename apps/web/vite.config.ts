import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vite";

// Two entry points, one codebase: the operator terminal on the workshop floor
// and the read-only TV dashboard in the owner's office.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        operator: resolve(import.meta.dirname, "index.html"),
        dashboard: resolve(import.meta.dirname, "dashboard.html"),
      },
    },
  },
  server: {
    port: 5173,
    // Proxying keeps dev same-origin so the session cookie behaves exactly as it
    // will in production, where both are served from the one on-site server.
    proxy: {
      "/api": { target: "http://localhost:3000", changeOrigin: true },
      "/socket.io": { target: "http://localhost:3000", ws: true },
    },
  },
})
