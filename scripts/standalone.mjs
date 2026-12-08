import { readFile, writeFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const mime = {
  ".mid": "audio/midi",
  ".wav": "audio/wav",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};
const files = [
  "mark.svg",
  "art/metronome.webp",
  "audio/click1.wav",
  "audio/click2.wav",
];
for (const file of await readdir(path.join(dist, "midi"))) {
  if (/^D\d{3}\.mid$/.test(file)) files.push(`midi/${file}`);
}
const assets = Object.fromEntries(
  await Promise.all(
    files.map(async (key) => {
      const bytes = await readFile(path.join(dist, key));
      return [
        key,
        `data:${mime[path.extname(key)]};base64,${bytes.toString("base64")}`,
      ];
    }),
  ),
);
let html = await readFile(path.join(dist, "index.html"), "utf8");
const scriptTag = html.match(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/);
const cssTag = html.match(
  /<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/,
);
if (!scriptTag || !cssTag) throw new Error("找不到静态构建入口");
const javascript = await readFile(path.join(dist, scriptTag[1]), "utf8");
const css = await readFile(path.join(dist, cssTag[1]), "utf8");
// Keep module execution deferred until the document has been parsed.
html = html.replace(
  scriptTag[0],
  () =>
    `<script>window.PianoPilotAssets=${JSON.stringify(assets)}</script>\n<script type="module">${javascript.replace(/<\/script/gi, "<\\/script")}</script>`,
);
html = html.replace(cssTag[0], () => `<style>${css}</style>`);
html = html.replace('href="./mark.svg"', () => `href="${assets["mark.svg"]}"`);
await writeFile(path.join(root, "Piano Pilot.html"), html);
console.log(
  `独立网页包含 ${files.length} 项媒体资源，${(Buffer.byteLength(html) / 1048576).toFixed(2)} MiB`,
);
