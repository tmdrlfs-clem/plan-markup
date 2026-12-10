// Builds the fill lab into one HTML file (pdf.js and its worker inside), so it opens with a double-click.
// Run from the repo: node spikes/fill-lab/build.mjs
import { build } from "rolldown";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

const result = await build({
  input: path.join(here, "lab.ts"),
  platform: "browser",
  resolve: { alias: { "@": path.join(root, "src") } },
  output: { format: "esm", minify: true, codeSplitting: false },
  write: false,
});
const chunks = (result.output ?? result).filter((o) => o.type === "chunk");
const app = chunks.map((c) => c.code).join("\n");
const worker = fs.readFileSync(path.join(root, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"), "utf8");
const safe = (js) => js.replace(/<\/(script)/gi, "<\\/$1");
const html = fs
  .readFileSync(path.join(here, "template.html"), "utf8")
  .replace("<!--WORKER-->", () => `<script>window.__PDF_WORKER__ = ${safe(JSON.stringify(worker))};</script>`)
  .replace("<!--APP-->", () => `<script type="module">\n${safe(app)}\n</script>`);
const file = path.join(out, "fill-lab.html");
fs.writeFileSync(file, html);
console.log(`${file} (${(html.length / 1e6).toFixed(1)} MB)`);
