// Build the browser version into dist/site. Run "npm run build" first.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { STYLE } from "../dist/src/html.js";
const root = new URL("..", import.meta.url), site = new URL("dist/site/", root);
rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
await build({ entryPoints: ["web/app.ts"], outfile: "dist/site/app.js", bundle: true, minify: true, format: "esm", target: "es2022" });
for (const file of ["index.html", "icon.svg", "card.png"]) cpSync(new URL(`web/${file}`, root), new URL(file, site));
writeFileSync(new URL("style.css", site), STYLE + "\n" + readFileSync(new URL("web/style.css", root), "utf8"));
cpSync(new URL("dist/vendor/", root), new URL("vendor/", site), { recursive: true });
