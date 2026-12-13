import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: {
    port: 5174,
    strictPort: true,
    host: "127.0.0.1",
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: "chrome110", minify: "esbuild" },
  base: "./",
});