import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { readFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(version) },
  base: "./",
  build: {
    assetsInlineLimit: mode === 'web' ? 0 : 1000000,
    emptyOutDir: mode === 'web',
    target: 'es2022',
  },
  optimizeDeps: { exclude: ['./src/piano-synth/client.js'] },
  plugins: [
    vue({
      template: {
        compilerOptions: { isCustomElement: (tag) => tag.startsWith("mdui-") || tag === "hex-color-picker" },
      },
    }),
  ],
}));
