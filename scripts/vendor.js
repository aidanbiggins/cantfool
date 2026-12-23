// Copy the parts of pdf.js that read text. All of pdf.js would be ten times larger.
import { cpSync, mkdirSync, rmSync } from "node:fs";
const from = new URL("../node_modules/pdfjs-dist/", import.meta.url), to = new URL("../dist/vendor/", import.meta.url);
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) cpSync(new URL(`legacy/build/${file}`, from), new URL(file, to));
cpSync(new URL("cmaps/", from), new URL("cmaps/", to), { recursive: true });
cpSync(new URL("LICENSE", from), new URL("LICENSE", to));
