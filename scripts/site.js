// Build the browser version into dist/site. Run "npm run build" first.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { findGroups } from "../dist/src/detect.js";
import { peopleIn } from "../dist/src/explain.js";
import { graphFigure, STYLE } from "../dist/src/html.js";
import { demoPopulation } from "../dist/src/synthetic.js";
const root = new URL("..", import.meta.url), site = new URL("dist/site/", root);
rmSync(site, { recursive: true, force: true });
mkdirSync(site, { recursive: true });
await build({ entryPoints: ["web/app.ts", "web/compare.ts"], outdir: "dist/site", bundle: true, minify: true, format: "esm", target: "es2022" });
// The picture on the first screen is the real result for the example, not a drawing of it
const demo = findGroups(demoPopulation().map(({ ring: _ring, scenario: _scenario, ...applicant }) => applicant));
const page = readFileSync(new URL("web/index.html", root), "utf8"), place = "<!-- evidence graph -->";
if (!page.includes(place)) throw new Error("web/index.html has no place for the evidence graph");
writeFileSync(new URL("index.html", site), page.replace(place, () => `<figure data-people="${peopleIn(demo)}">${graphFigure(demo.groups[0])}<figcaption>Found among ${peopleIn(demo)} invented applicants. Each line is something two or more of them share.</figcaption><button id="replay" class="plain" hidden>Play again</button></figure>`));
for (const file of ["icon.svg", "card.png"]) cpSync(new URL(`web/${file}`, root), new URL(file, site));
writeFileSync(new URL("style.css", site), STYLE + "\n" + readFileSync(new URL("web/style.css", root), "utf8"));
cpSync(new URL("dist/vendor/", root), new URL("vendor/", site), { recursive: true });
