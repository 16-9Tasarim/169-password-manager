import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  root: "mobile",
  publicDir: path.resolve(__dirname, "public"),
  envPrefix: "VITE_",
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  build: {
    outDir: "www",
    emptyOutDir: true,
    sourcemap: false,
  },
});
