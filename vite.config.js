import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  base: "./",
  build: { assetsInlineLimit: 1000000, emptyOutDir: false, target: 'es2022' },
  optimizeDeps: { exclude: ['./src/piano-synth/client.js'] },
  plugins: [
    vue({
      template: {
        compilerOptions: { isCustomElement: (tag) => tag.startsWith("mdui-") || tag === "hex-color-picker" },
      },
    }),
  ],
});
