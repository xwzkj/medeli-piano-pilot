import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  base: "./",
  build: { assetsInlineLimit: 1000000, emptyOutDir: false },
  plugins: [
    vue({
      template: {
        compilerOptions: { isCustomElement: (tag) => tag.startsWith("mdui-") || tag === "hex-color-picker" },
      },
    }),
  ],
});
