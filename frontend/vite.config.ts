import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    watch: { usePolling: !!process.env.CAM_DEV_PROXY },
    proxy: {
      "/api": {
        target: process.env.CAM_DEV_PROXY || "http://localhost:8000",
        rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ""),
      },
    },
  },
});
