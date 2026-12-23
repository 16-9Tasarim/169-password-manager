import { defineConfig } from "vite";
import path from "node:path";

/** One self-contained script for the page that the phone app serves on localhost (Ekip Merkezi Google sign-in). */
export default defineConfig({
  publicDir: false,
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    outDir: "mobile/www",
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: { input: path.resolve(__dirname, "mobile/ekip-auth.ts"), output: { format: "iife", entryFileNames: "ekip-auth.js" } },
  },
});
