import { difference, FAMILY_LABEL, counted, headcount, headline, label, notChecked, rowsOf, sumOf, type Piece } from "./explain.js";
import { FAMILY, type Family, type Group, type ResumePair, type Result } from "./types.js";

/** Everything here comes from applicants, so everything is escaped. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FAMILIES: Family[] = ["contact", "connection", "document", "reference"];

export const STYLE = `:root{color-scheme:light dark;--page:#f9f9f9;--card:#fff;--ink:#191919;--muted:#666;--line:#e7e7e7;--contact:#257de0;--connection:#d4571b;--document:#008f73;--reference:#a87400}
@media(prefers-color-scheme:dark){:root{--page:#0b0b0b;--card:#191919;--ink:#efefef;--muted:#9c9c9c;--line:#303030;--contact:#338ced;--connection:#e76624;--document:#00a888;--reference:#d28e05}}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:860px;margin:auto;padding:40px 16px 80px}
h1{font-size:30px;line-height:1.2;margin:0 0 8px}h2{font-size:20px;margin:48px 0 4px}h3{font-size:17px;margin:0 0 12px}h4{font-size:15px;margin:20px 0 4px}p{margin:0 0 12px;max-width:65ch}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin:16px 0}.muted{color:var(--muted);fill:var(--muted)}
.scroll{overflow-x:auto}.narrow{list-style:none;padding:0;font-size:14px}.narrow li{padding:8px 0;border-top:1px solid var(--line)}.narrow i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px}
@media(min-width:760px){.narrow{display:none}}@media(max-width:759px){.wide{display:none}h1{font-size:26px}}svg{display:block;max-width:none}svg text{font-size:13px;fill:var(--ink)}svg text.muted,svg .muted{font-size:12px;fill:var(--muted)}
svg .edge{fill:none;stroke-width:2;opacity:.85}.edge.contact{stroke:var(--contact)}.edge.connection{stroke:var(--connection)}.edge.document{stroke:var(--document)}.edge.reference{stroke:var(--reference)}
.contact{fill:var(--contact);background:var(--contact)}.connection{fill:var(--connection);background:var(--connection)}.document{fill:var(--document);background:var(--document)}.reference{fill:var(--reference);background:var(--reference)}
.person{fill:var(--ink)}.person.limited{fill:var(--card);stroke:var(--ink);stroke-width:2}.node{cursor:default;outline:none}.node:focus-visible text{text-decoration:underline}
svg.active .edge{opacity:.07}svg.active .node{opacity:.3}svg.active .on.edge{opacity:1}svg.active .on.node{opacity:1}
.legend{list-style:none;display:flex;flex-wrap:wrap;gap:4px 18px;padding:0;margin:0 0 8px;font-size:14px;color:var(--muted)}.legend i,.legend b{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px}.legend b.ring{border-radius:50%;border:2px solid var(--ink)}
.pair{border-top:1px solid var(--line);margin:0;padding:10px 0}.pair summary{color:var(--ink)}.lines{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;margin-top:10px;font-size:14px}.lines>*{min-width:0;overflow-wrap:anywhere}.lines b{font-size:13px}.lines p{margin:0;max-width:none;padding:8px 12px;background:var(--page);border-radius:8px}.lines p b{display:none}mark{background:none;color:inherit;text-decoration:underline;text-decoration-color:var(--document);text-decoration-thickness:2px;text-underline-offset:3px}
@media(max-width:759px){.lines{grid-template-columns:1fr;gap:4px}.lines>b{display:none}.lines p b{display:block;color:var(--muted)}.lines p:nth-of-type(even){margin-bottom:12px}}@media print{section,.lines p{break-inside:avoid}}
ul{margin:0;padding-left:20px}
details{margin-top:16px}summary{cursor:pointer;color:var(--muted)}table{border-collapse:collapse;font-size:14px;margin-top:8px;min-width:600px}th,td{text-align:left;padding:6px 12px 6px 0;border-top:1px solid var(--line);vertical-align:top}`;

/** A resume in a folder is known by its path, and the end says the most. */
const shortId = (id: string) => { const file = id.split(/[\\/]/).at(-1)!; return file.length > 16 ? `…${file.slice(-15)}` : file; };
/** More lines than this can't be told apart. */
const DRAWN = 16;

function graph(g: Group): string {
  const rows = rowsOf(g), people = rows.map((r) => r.member), evidence = g.evidence.slice(0, DRAWN);
  const rowP = 30, rowE = 48;
  const height = Math.max(people.length * rowP, evidence.length * rowE) + 16;
  const y = (i: number, count: number) => (height / count) * (i + 0.5);
  const px = 270, ex = 530;
  const edges: string[] = [];
  evidence.forEach((e, j) => {
    const y2 = y(j, evidence.length);
    people.forEach((m, i) => {
      if (!e.applicants.includes(m.id)) return;
      const y1 = y(i, people.length);
      edges.push(`<path class="edge ${FAMILY[e.kind]}" data-p="p${i}" data-e="e${j}" d="M${px + 8} ${y1.toFixed(1)}C${px + 130} ${y1.toFixed(1)} ${ex - 130} ${y2.toFixed(1)} ${ex - 9} ${y2.toFixed(1)}"/>`);
    });
  });
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const idsOf = (i: number) => rows[i]!.ids.join(", "), shown = (i: number) => (rows[i]!.ids.length > 1 ? `${rows[i]!.ids.length} times` : shortId(rows[i]!.ids[0]!));
  const nodes = people.map((m, i) =>
    `<g class="node" data-p="p${i}" tabindex="0" role="img"><title>${esc(m.name)}, ${esc(idsOf(i))}: ${m.strength} evidence</title><rect x="0" y="${(y(i, people.length) - rowP / 2).toFixed(1)}" width="${px + 14}" height="${rowP}" fill="transparent"/><text x="${px - 14}" y="${(y(i, people.length) + 4).toFixed(1)}" text-anchor="end">${esc(cut(m.name, 22))} <tspan class="muted">${esc(shown(i))}</tspan></text><circle class="person ${m.strength}" cx="${px}" cy="${y(i, people.length).toFixed(1)}" r="6"/></g>`);
  const hubs = evidence.map((e, j) => {
    const cy = y(j, evidence.length);
    return `<g class="node" data-e="e${j}" tabindex="0" role="img"><title>${esc(label(e))}: ${esc(e.detail)}, ${headcount(g, e.applicants)} applicants</title><rect x="${ex - 14}" y="${(cy - rowE / 2).toFixed(1)}" width="254" height="${rowE}" fill="transparent"/><rect class="hub ${FAMILY[e.kind]}" x="${ex - 7}" y="${(cy - 7).toFixed(1)}" width="14" height="14" rx="4"/><text x="${ex + 16}" y="${(cy - 2).toFixed(1)}">${esc(label(e))}</text><text class="muted" x="${ex + 16}" y="${(cy + 14).toFixed(1)}">${esc(cut(e.detail, 24))}, ${headcount(g, e.applicants)} people</text></g>`;
  });
  return `<div class="scroll wide"><svg viewBox="0 0 780 ${height}" width="780" role="group" aria-label="Which applicants share which evidence">${edges.join("")}${nodes.join("")}${hubs.join("")}</svg></div>`;
}

/** Each person once, also when they applied three times. */
const namesOf = (g: Group, ids: string[]): string => {
  const names = [...new Map(g.members.filter((m) => ids.includes(m.id)).map((m) => [m.person, m.name])).values()];
  return esc(names.slice(0, 12).join(", ")) + (names.length > 12 ? ` and ${names.length - 12} more` : "");
};

/** The graph, and on a narrow screen the same as a list. */
export const graphFigure = (g: Group): string => `${graph(g)}<ul class="narrow">${g.evidence.slice(0, DRAWN).map((e) => `<li><i class="${FAMILY[e.kind]}"></i><b>${esc(label(e))}</b> <span class="muted">${esc(e.detail)}</span><br>${namesOf(g, e.applicants)}</li>`).join("")}</ul>`;

const pieces = (list: Piece[]) => list.map((p) => (p.differs ? `<mark>${esc(p.text)}</mark>` : esc(p.text))).join(" ");

/** Two resumes side by side, so that nobody has to take a percentage on trust. */
function comparison(pair: ResumePair, nameOf: (id: string) => string, open: boolean): string {
  const [a, b] = pair.applicants.map((id) => esc(nameOf(id))) as [string, string];
  const rows = pair.lines.map(([x, y]) => { const [left, right] = difference(x, y); return `<p><b>${a}</b>${pieces(left)}</p><p><b>${b}</b>${pieces(right)}</p>`; }).join("");
  const shown = pair.lines.length < pair.matched ? ` <span class="muted">${pair.lines.length} of ${pair.matched} matching lines</span>` : "";
  return `<details class="pair"${open ? " open" : ""}><summary>${a} and ${b}: ${pair.overlap}% of lines match${shown}</summary><div class="lines"><b>${a}</b><b>${b}</b>${rows}</div></details>`;
}

function section(g: Group): string {
  const names = new Map(g.members.map((m) => [m.id, m.name]));
  const used = FAMILIES.filter((f) => g.evidence.some((e) => FAMILY[e.kind] === f));
  const pairs = g.evidence.flatMap((e) => e.pairs ?? []);
  const quotes = pairs.length ? `<h4>Compare the resumes</h4><p class="muted">Lines that say the same thing. The words that differ are underlined.</p>${pairs.slice(0, 20).map((p, i) => comparison(p, (id) => names.get(id) ?? id, i === 0)).join("")}` : "";
  const rows = rowsOf(g).map(({ ids, member: m }) =>
    `<tr><td>${esc(m.name)}</td><td>${esc(ids.join(", "))}</td><td>${m.strength === "strong" ? "Strong" : `Limited${m.reason ? `: ${esc(m.reason)}` : ""}`}</td><td>${esc(sumOf(m))}</td><td>${esc(g.evidence.filter((e) => e.applicants.includes(m.id)).map((e) => `${label(e).toLowerCase()} (${e.detail})`).join(", "))}</td></tr>`).join("");
  return `<section><h3>${esc(g.id)}. ${esc(headline(g))}</h3>
<ul class="legend">${used.map((f) => `<li><i class="${f}"></i>${FAMILY_LABEL[f]}</li>`).join("")}${g.members.some((m) => m.strength === "limited") && g.strength === "strong" ? `<li><b class="ring"></b>Tied in by limited evidence</li>` : ""}</ul>
${graphFigure(g)}
${g.evidence.length > DRAWN ? `<p class="muted">${g.evidence.length - DRAWN} more pieces of evidence are in the table below.</p>` : ""}${quotes}
<h4>Rule out first</h4><ul>${g.consider.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
<details><summary>Show how it adds up</summary><div class="scroll"><table><thead><tr><th>Applicant</th><th>ID</th><th>Evidence</th><th>Points</th><th>Shared with the group</th></tr></thead><tbody>${rows}</tbody></table></div></details></section>`;
}

/** Point at a name or a clue to see only its lines. */
export function trace(root: ParentNode): void {
  for (const svg of root.querySelectorAll("svg")) {
    const edges = [...svg.querySelectorAll<SVGElement>(".edge")], nodes = [...svg.querySelectorAll<SVGElement>(".node")];
    const show = (node: SVGElement | null) => {
      svg.classList.toggle("active", !!node);
      for (const x of [...edges, ...nodes]) x.classList.remove("on");
      if (!node) return;
      node.classList.add("on");
      const own = node.dataset.p ? "p" : "e", other = own === "p" ? "e" : "p";
      for (const e of edges) if (e.dataset[own] === node.dataset[own]) {
        e.classList.add("on");
        nodes.find((x) => x.dataset[other] === e.dataset[other])?.classList.add("on");
      }
    };
    for (const n of nodes) {
      n.addEventListener("pointerenter", () => show(n));
      n.addEventListener("pointerleave", () => show(null));
      n.addEventListener("focus", () => show(n));
      n.addEventListener("blur", () => show(null));
    }
  }
}

/** The report without the page around it. */
export function renderBody(r: Result, note = "This page contains personal data and works offline."): string {
  const strong = r.groups.filter((g) => g.strength === "strong"), limited = r.groups.filter((g) => g.strength === "limited");
  const repeats = r.repeats.slice(0, 50).map((p) => `<li>${esc(p.name)} <span class="muted">${esc(p.applicants.join(", "))}</span></li>`).join("");
  return `<h1>${strong.length ? `${strong.length} connected ${strong.length === 1 ? "group" : "groups"} among ${counted(r)}` : `No strongly connected groups among ${counted(r)}`}</h1>
<p class="muted">A connection is a reason to talk to someone, never a reason to reject them. ${esc(note)}</p>${notChecked(r) ? `<p>${esc(notChecked(r))}</p>` : ""}
${strong.length ? `<h2>Strong evidence</h2><p class="muted">At least two independent kinds of evidence.<span class="wide"> Point at a name or a clue to trace it.</span></p>${strong.map(section).join("")}` : ""}
${limited.length ? `<h2>Limited evidence</h2><p class="muted">One kind of evidence, or a weak combination. Worth a question, not a finding.</p>${limited.map(section).join("")}` : ""}
${r.groups.length ? "" : "<p>No connected applicants found. That is not proof that every applicant is genuine.</p>"}
${repeats ? `<h2>Applied more than once</h2><p class="muted">The same person, so not counted as a connection.</p><ul>${repeats}</ul>` : ""}`;
}

/** A single self-contained file. It loads nothing from the network. */
export function renderHtml(r: Result, note?: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Connected applicants</title><style>${STYLE}</style></head><body><main>${renderBody(r, note)}</main><script>(${trace.toString()})(document)</script></body></html>`;
}
