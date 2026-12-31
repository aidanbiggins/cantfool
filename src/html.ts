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
.edge.hit{stroke:transparent;stroke-width:14;opacity:1!important;cursor:pointer}[role=button].node{cursor:pointer}.clue{border-left:3px solid var(--line);margin:12px 0 0;padding:2px 0 2px 12px;font-size:14px}.clue p{margin:0 0 4px;max-width:none}.clue b{font-weight:600}.clue:empty{border:0;margin:0;padding:0}.pair.found{outline:2px solid var(--document);outline-offset:6px;border-radius:4px}.pair{scroll-margin-top:24px}
.person{fill:var(--ink)}.person.limited{fill:var(--card);stroke:var(--ink);stroke-width:2}.node{cursor:default;outline:none}.node:focus-visible text{text-decoration:underline}
svg.active .edge{opacity:.07}svg.active .node{opacity:.3}svg.active .on.edge{opacity:1}svg.active .on.node{opacity:1}
.legend{list-style:none;display:flex;flex-wrap:wrap;gap:4px 18px;padding:0;margin:0 0 8px;font-size:14px;color:var(--muted)}.legend i,.legend b{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px}.legend b.ring{border-radius:50%;border:2px solid var(--ink)}
.pair{border-top:1px solid var(--line);margin:0;padding:10px 0}.pair summary{color:var(--ink)}.lines{display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;margin-top:10px;font-size:14px}.lines>*{min-width:0;overflow-wrap:anywhere}.lines b{font-size:13px}.lines p{margin:0;max-width:none;padding:8px 12px;background:var(--page);border-radius:8px}.lines p b{display:none}mark{background:none;color:inherit;text-decoration:underline;text-decoration-color:var(--document);text-decoration-thickness:2px;text-underline-offset:3px}
@media(max-width:759px){.lines{grid-template-columns:1fr;gap:4px}.lines>b{display:none}.lines p b{display:block;color:var(--muted)}.lines p:nth-of-type(even){margin-bottom:12px}}@media print{.clue{display:none}section,.lines p{break-inside:avoid}}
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
  // A number, because an id can be a file name with someone's name in it
  const who = [...new Set(people.map((m) => m.person))];
  const nodes = people.map((m, i) =>
    `<g class="node" data-p="p${i}" data-who="${who.indexOf(m.person)}" data-name="${esc(m.name)}" tabindex="0" role="img"><title>${esc(m.name)}, ${esc(idsOf(i))}: ${m.strength} evidence</title><rect x="0" y="${(y(i, people.length) - rowP / 2).toFixed(1)}" width="${px + 14}" height="${rowP}" fill="transparent"/><text x="${px - 14}" y="${(y(i, people.length) + 4).toFixed(1)}" text-anchor="end">${esc(cut(m.name, 22))} <tspan class="muted">${esc(shown(i))}</tspan></text><circle class="person ${m.strength}" cx="${px}" cy="${y(i, people.length).toFixed(1)}" r="6"/></g>`);
  const hubs = evidence.map((e, j) => {
    const cy = y(j, evidence.length);
    return `<g class="node" data-e="e${j}" data-kind="${FAMILY[e.kind]}" data-name="${esc(label(e))}" data-detail="${esc(e.detail)}" tabindex="0" role="img"><title>${esc(label(e))}: ${esc(e.detail)}, ${headcount(g, e.applicants)} applicants</title><rect x="${ex - 14}" y="${(cy - rowE / 2).toFixed(1)}" width="254" height="${rowE}" fill="transparent"/><rect class="hub ${FAMILY[e.kind]}" x="${ex - 7}" y="${(cy - 7).toFixed(1)}" width="14" height="14" rx="4"/><text x="${ex + 16}" y="${(cy - 2).toFixed(1)}">${esc(label(e))}</text><text class="muted" x="${ex + 16}" y="${(cy + 14).toFixed(1)}">${esc(cut(e.detail, 24))}, ${headcount(g, e.applicants)} people</text></g>`;
  });
  return `<div class="scroll wide"><svg data-strength="${g.strength}" viewBox="0 0 780 ${height}" width="780" role="group" aria-label="Which applicants share which evidence">${edges.join("")}${nodes.join("")}${hubs.join("")}</svg></div>`;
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
function comparison(pair: ResumePair, nameOf: (id: string) => string, rowOf: (id: string) => number, open: boolean): string {
  const [a, b] = pair.applicants.map((id) => esc(nameOf(id))) as [string, string];
  const rows = pair.lines.map(([x, y]) => { const [left, right] = difference(x, y); return `<p><b>${a}</b>${pieces(left)}</p><p><b>${b}</b>${pieces(right)}</p>`; }).join("");
  const shown = pair.lines.length < pair.matched ? ` <span class="muted">${pair.lines.length} of ${pair.matched} matching lines</span>` : "";
  return `<details class="pair" data-of="${pair.applicants.map((id) => `p${rowOf(id)}`).join(" ")}"${open ? " open" : ""}><summary>${a} and ${b}: ${pair.overlap}% of lines match${shown}</summary><div class="lines"><b>${a}</b><b>${b}</b>${rows}</div></details>`;
}

function section(g: Group): string {
  const people = rowsOf(g), names = new Map(g.members.map((m) => [m.id, m.name]));
  const used = FAMILIES.filter((f) => g.evidence.some((e) => FAMILY[e.kind] === f));
  const pairs = g.evidence.flatMap((e) => e.pairs ?? []);
  const quotes = pairs.length ? `<h4>Compare the resumes</h4><p class="muted">Lines that say the same thing. The words that differ are underlined.</p>${pairs.slice(0, 20).map((p, i) => comparison(p, (id) => names.get(id) ?? id, (id) => people.findIndex((row) => row.ids.includes(id)), i === 0)).join("")}` : "";
  const rows = people.map(({ ids, member: m }) =>
    `<tr><td>${esc(m.name)}</td><td>${esc(ids.join(", "))}</td><td>${m.strength === "strong" ? "Strong" : `Limited${m.reason ? `: ${esc(m.reason)}` : ""}`}</td><td>${esc(sumOf(m))}</td><td>${esc(g.evidence.filter((e) => e.applicants.includes(m.id)).map((e) => `${label(e).toLowerCase()} (${e.detail})`).join(", "))}</td></tr>`).join("");
  return `<section><h3>${esc(g.id)}. ${esc(headline(g))}</h3>
<ul class="legend">${used.map((f) => `<li><i class="${f}"></i>${FAMILY_LABEL[f]}</li>`).join("")}${g.members.some((m) => m.strength === "limited") && g.strength === "strong" ? `<li><b class="ring"></b>Tied in by limited evidence</li>` : ""}</ul>
${graphFigure(g)}
${g.evidence.length > DRAWN ? `<p class="muted">${g.evidence.length - DRAWN} more pieces of evidence are in the table below.</p>` : ""}${quotes}
<h4>Rule out first</h4><ul>${g.consider.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
<details><summary>Show how it adds up</summary><div class="scroll"><table><thead><tr><th>Applicant</th><th>ID</th><th>Evidence</th><th>Points</th><th>Shared with the group</th></tr></thead><tbody>${rows}</tbody></table></div></details></section>`;
}

/**
 * Point at a name or a clue to see only its lines, and click to see what is behind them.
 * The saved report gets this function as text, so it can't use anything from outside it.
 */
export function trace(root: ParentNode): void {
  for (const svg of root.querySelectorAll("svg")) {
    const edges = [...svg.querySelectorAll<SVGElement>(".edge")], nodes = [...svg.querySelectorAll<SVGElement>(".node")];
    const people = nodes.filter((n) => n.dataset.p), clues = nodes.filter((n) => n.dataset.e);
    const tied = (p: SVGElement, e: SVGElement) => edges.some((x) => x.dataset.p === p.dataset.p && x.dataset.e === e.dataset.e);
    const show = (on: SVGElement[]) => {
      svg.classList.toggle("active", on.length > 0);
      for (const x of [...edges, ...nodes]) x.classList.toggle("on", on.includes(x));
    };
    const around = (n: SVGElement) => {
      const own = n.dataset.p ? "p" : "e", other = own === "p" ? "e" : "p", lines = edges.filter((e) => e.dataset[own] === n.dataset[own]);
      return [n, ...lines, ...nodes.filter((x) => x.dataset[other] && lines.some((e) => e.dataset[other] === x.dataset[other]))];
    };

    const box = document.createElement("div");
    box.className = "clue wide";
    box.setAttribute("role", "status");
    svg.parentElement!.after(box);
    /** Names come from applicants, so they are only ever added as text. */
    const say = (rows: [string, string][]) => box.replaceChildren(...rows.map(([bold, text]) => {
      const p = document.createElement("p"), b = document.createElement("b");
      b.textContent = bold;
      p.append(b, text);
      return p;
    }));
    const list = (names: string[]) => names.slice(0, 12).join(", ") + (names.length > 12 ? ` and ${names.length - 12} more` : "");
    const nameOf = (n: SVGElement) => n.dataset.name!;
    const sharing = (e: SVGElement, but?: SVGElement) => {
      // One person can have two rows
      const seen = new Map(people.filter((p) => tied(p, e)).map((p) => [p.dataset.who, nameOf(p)]));
      if (but) seen.delete(but.dataset.who);
      return list([...seen.values()]);
    };
    const open = (clue: SVGElement | undefined, person?: SVGElement) => {
      const pairs = [...(svg.closest("section")?.querySelectorAll<HTMLDetailsElement>(".pair") ?? [])];
      for (const p of pairs) p.classList.remove("found");
      if (!clue) return say(clues.filter((e) => tied(person!, e)).map((e) => [nameOf(e), ` with ${sharing(e, person)}`]));
      const rows: [string, string][] = [[nameOf(clue), ` (${clue.dataset.detail}): ${sharing(clue)}`]];
      if (clue.dataset.name === "Matching resumes" && pairs.length) {
        // A group can have two different resumes that were copied, so the pair has to belong to this one
        const own = pairs.filter((p) => p.dataset.of!.split(" ").every((row) => people.some((n) => n.dataset.p === row && tied(n, clue))));
        const pair = own.find((p) => !person || p.dataset.of!.split(" ").includes(person.dataset.p!));
        if (pair) {
          pair.open = true;
          pair.classList.add("found");
          pair.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        } else rows.push(["", `Only some pairs are compared below, and none of them is ${person ? `with ${nameOf(person)}` : "one of these"}.`]);
      }
      say(rows);
    };

    for (const n of nodes) {
      n.setAttribute("role", "button");
      n.addEventListener("pointerenter", () => show(around(n)));
      n.addEventListener("pointerleave", () => show([]));
      n.addEventListener("focus", () => show(around(n)));
      n.addEventListener("blur", () => show([]));
      const press = () => (n.dataset.p ? open(undefined, n) : open(n));
      n.addEventListener("click", press);
      n.addEventListener("keydown", (key) => { if (key.key === "Enter" || key.key === " ") { key.preventDefault(); press(); } });
    }
    // A line is too thin to point at, so each gets a wide one that can't be seen. Those overlap,
    // so the line that is nearest counts, not the one on top.
    const paths = new Map<Element, { line: SVGPathElement; points: DOMPoint[] }>();
    const nearest = (at: MouseEvent): SVGElement[] => {
      const m = svg.getScreenCTM()!.inverse(), x = at.clientX * m.a + m.e, y = at.clientY * m.d + m.f;
      const under = document.elementsFromPoint(at.clientX, at.clientY).flatMap((x) => paths.get(x) ?? []);
      let best = paths.get(at.currentTarget as Element)!, least = Infinity;
      for (const path of under) {
        if (!path.points.length) for (let i = 0, all = path.line.getTotalLength(); i <= 240; i++) path.points.push(path.line.getPointAtLength((all * i) / 240));
        for (const p of path.points) { const far = Math.hypot(p.x - x, p.y - y); if (far < least) { least = far; best = path; } }
      }
      const { p, e } = best.line.dataset;
      return [best.line, people.find((n) => n.dataset.p === p)!, clues.find((n) => n.dataset.e === e)!];
    };
    for (const e of edges) {
      const hit = e.cloneNode() as SVGElement;
      hit.setAttribute("class", "edge hit");
      paths.set(hit, { line: e as unknown as SVGPathElement, points: [] });
      hit.addEventListener("pointermove", (at) => show(nearest(at)));
      hit.addEventListener("pointerleave", () => show([]));
      hit.addEventListener("click", (at) => { const [, person, clue] = nearest(at); open(clue, person); });
      svg.insertBefore(hit, nodes[0]!);
    }
  }
}

const HINT = "Point at a name or a clue to trace it. Click a line to see what is behind it.";

/** The report without the page around it. */
export function renderBody(r: Result, note = "This page contains personal data and works offline."): string {
  const strong = r.groups.filter((g) => g.strength === "strong"), limited = r.groups.filter((g) => g.strength === "limited");
  const repeats = r.repeats.slice(0, 50).map((p) => `<li>${esc(p.name)} <span class="muted">${esc(p.applicants.join(", "))}</span></li>`).join("");
  return `<h1>${strong.length ? `${strong.length} connected ${strong.length === 1 ? "group" : "groups"} among ${counted(r)}` : `No strongly connected groups among ${counted(r)}`}</h1>
<p class="muted">A connection is a reason to talk to someone, never a reason to reject them. ${esc(note)}</p>${notChecked(r) ? `<p>${esc(notChecked(r))}</p>` : ""}
${strong.length ? `<h2>Strong evidence</h2><p class="muted">At least two independent kinds of evidence.<span class="wide"> ${HINT}</span></p>${strong.map(section).join("")}` : ""}
${limited.length ? `<h2>Limited evidence</h2><p class="muted">One kind of evidence, or a weak combination. Worth a question, not a finding.${strong.length ? "" : `<span class="wide"> ${HINT}</span>`}</p>${limited.map(section).join("")}` : ""}
${r.groups.length ? "" : "<p>No connected applicants found. That is not proof that every applicant is genuine.</p>"}
${repeats ? `<h2>Applied more than once</h2><p class="muted">The same person, so not counted as a connection.</p><ul>${repeats}</ul>` : ""}`;
}

/** A single self-contained file. It loads nothing from the network. */
export function renderHtml(r: Result, note?: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Connected applicants</title><style>${STYLE}</style></head><body><main>${renderBody(r, note)}</main><script>(${trace.toString()})(document)</script></body></html>`;
}
