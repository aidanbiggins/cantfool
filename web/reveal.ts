/**
 * The few seconds in which the connected people come out of the crowd.
 *
 * It is drawn on top of the finished report, and everything in it is read from the graphs
 * in that report. So it can't show a connection that isn't there, and to skip it is to
 * take it away. When it plays, the comparison is done: it says what was found, never what
 * is being checked.
 */
type Point = { x: number; y: number };
interface Person { from: Point; to: Point; limited: boolean; lit: number; late: number }
interface Clue { from: Point; to: Point; color: string; name: string; detail: string; at: number; people: Person[] }
interface Line { person: Person; clue: Clue; bend: number; at: number }
interface Stage { canvas: HTMLCanvasElement; width: number; height: number; full: boolean; background: string }

const APPEAR = 700, TRAVEL = 440, HOLD = 380, GATHER = 950, FADE = 360;
/** More dots than this are a gray surface, not a crowd. */
const MOST = 700;
/** With more clues than this, their labels would cover each other. */
const LABELS = 8;
const ORDER = ["document", "connection", "contact", "reference"];

/** The crowd stands in the dark, and the lights come up when the group forms. These are the colors of the dark theme. */
const DARK: Record<string, string> = { back: "#0b0b0b", ink: "#efefef", muted: "#9c9c9c", contact: "#338ced", connection: "#e76624", document: "#00a888", reference: "#d28e05" };

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => (v < 0.5 ? 4 * v ** 3 : 1 - (-2 * v + 2) ** 3 / 2);
const out = (v: number) => 1 - (1 - v) ** 3;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: Point, b: Point, t: number): Point => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) });
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A color between two, each written as #rgb or #rrggbb. */
function blend(a: string, b: string, t: number): string {
  const parts = (c: string) => (c.length === 4 ? [...c.slice(1)].map((x) => x + x) : c.slice(1).match(/../g)!).map((x) => parseInt(x, 16));
  const x = parts(a), y = parts(b);
  return `rgb(${x.map((v, i) => Math.round(mix(v, y[i]!, t))).join(" ")})`;
}

/** The same crowd every time. */
function numbers(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Points that keep their distance. The first few are far from each other. */
function scatter(count: number, x0: number, y0: number, x1: number, y1: number, random: () => number): Point[] {
  const points: Point[] = [];
  for (let i = 0; i < count; i++) {
    let best: Point | undefined, room = -1;
    for (let k = 0; k < 12; k++) {
      const p = { x: mix(x0, x1, random()), y: mix(y0, y1, random()) };
      let near = Infinity;
      for (const q of points) near = Math.min(near, apart(p, q));
      if (near > room) { room = near; best = p; }
    }
    points.push(best!);
  }
  return points;
}

function script(root: ParentNode, count: number, connected: number | undefined, stage: Stage) {
  const { width, height, full } = stage, random = numbers(7), frame = stage.canvas.getBoundingClientRect();
  const style = getComputedStyle(document.documentElement), color = (name: string) => style.getPropertyValue(`--${name}`).trim();
  // Limited evidence is worth a question, not a finding, so those people stay in the crowd when there is a finding
  const all = [...root.querySelectorAll<SVGElement>("svg[data-strength]")], strong = all.filter((s) => s.dataset.strength === "strong");
  const svgs = strong.length ? strong : all;
  const drawn = svgs.map((svg) => ({ svg, nodes: [...svg.querySelectorAll<SVGElement>(".node[data-p]")] }));
  const tied = drawn.reduce((sum, { nodes }) => sum + new Set(nodes.map((n) => n.dataset.who)).size, 0);

  const pad = full ? Math.max(24, width * 0.06) : 26, top = full ? Math.max(110, height * 0.17) : 26, bottom = full ? 70 : 64;
  const shown = Math.min(Math.max(count, tied), Math.max(MOST, tied));
  const places = scatter(shown, pad, top, width - pad, height - bottom, random);
  // The first places are the ones furthest apart, so the lines between them can be seen
  const theirs = places.splice(0, tied);
  for (let i = theirs.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [theirs[i], theirs[j]] = [theirs[j]!, theirs[i]!]; }
  const middle = { x: width / 2, y: (top + height - bottom) / 2 }, reach = Math.hypot(width, height) / 2;
  const crowd = places.map((p) => ({ ...p, phase: random() * 6.3, late: (apart(p, middle) / reach) * 0.6 }));

  // On a phone the report has a list instead of the graph, so people gather in a circle
  const small = drawn.some(({ svg }) => !svg.getBoundingClientRect().width);
  const columns = Math.ceil(Math.sqrt(drawn.length)), rows = Math.ceil(drawn.length / columns);
  const people: Person[] = [], clues: Clue[] = [], lines: Line[] = [];
  let next = 0, scale = 1;
  drawn.forEach(({ svg, nodes }, g) => {
    if (!small) scale = svg.getBoundingClientRect().width / 780;
    const cell = { x: mix(pad, width - pad, ((g % columns) + 0.5) / columns), y: mix(top, height - bottom, (Math.floor(g / columns) + 0.5) / rows) };
    const radius = Math.min((width - 2 * pad) / columns, (height - top - bottom) / rows) * 0.42;
    const around = (i: number, n: number, r: number): Point => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return { x: cell.x + Math.cos(a) * r, y: cell.y + Math.sin(a) * r }; };
    const target = (shape: Element, i: number, n: number, r: number): Point => {
      if (small) return around(i, n, r);
      const box = shape.getBoundingClientRect();
      return { x: box.x + box.width / 2 - frame.x, y: box.y + box.height / 2 - frame.y };
    };
    // Someone can have two rows. They start as one dot.
    const start = new Map<string, Point>();
    const byRow = new Map<string, Person>();
    nodes.forEach((n, i) => {
      const who = n.dataset.who!;
      if (!start.has(who)) start.set(who, theirs[next++]!);
      const shape = n.querySelector(".person")!;
      const p: Person = { from: start.get(who)!, to: target(shape, i, nodes.length, radius), limited: shape.classList.contains("limited"), lit: Infinity, late: random() * 0.18 };
      byRow.set(n.dataset.p!, p);
      people.push(p);
    });
    const hubs = [...svg.querySelectorAll<SVGElement>(".node[data-e]")];
    hubs.forEach((n, j) => {
      const mine = [...svg.querySelectorAll<SVGElement>(`.edge[data-e="${n.dataset.e}"]:not(.hit)`)].map((e) => byRow.get(e.dataset.p!)!);
      if (!mine.length) return;
      const center = { x: mine.reduce((s, p) => s + p.from.x, 0) / mine.length, y: mine.reduce((s, p) => s + p.from.y, 0) / mine.length };
      // Near the middle of its people, but not on top of anything
      let from = center, best = -Infinity;
      for (let k = 0; k < 60; k++) {
        const p = { x: Math.min(width - (small ? 155 : 200), Math.max(pad + 10, center.x + (random() - 0.5) * width * 0.4)), y: Math.min(height - bottom - 12, Math.max(top + 12, center.y + (random() - 0.5) * height * 0.5)) };
        const room = Math.min(90, ...clues.map((c) => Math.hypot((c.from.x - p.x) * 0.4, (c.from.y - p.y) * 1.6)), ...people.map((q) => apart(p, q.from) * 1.6));
        const score = room - apart(p, center) * 0.25;
        if (score > best) { best = score; from = p; }
      }
      const clue: Clue = { from, to: target(n.querySelector(".hub")!, j, hubs.length, radius * 0.45), color: n.dataset.kind!, name: n.dataset.name!, detail: n.querySelectorAll("text")[1]?.textContent ?? "", at: 0, people: mine };
      clues.push(clue);
      mine.forEach((person, i) => lines.push({ person, clue, bend: (i % 2 ? 1 : -1) * (0.12 + random() * 0.12), at: i }));
    });
  });

  // One kind of evidence after the other, in all groups at once
  const kinds = [...new Map(clues.map((c) => [c.name, c.color])).entries()].sort((a, b) => ORDER.indexOf(a[1]) - ORDER.indexOf(b[1]));
  const slot = Math.min(330, 1450 / Math.max(1, kinds.length));
  for (const clue of clues) {
    const k = kinds.findIndex(([name]) => name === clue.name), same = clues.filter((c) => c.name === clue.name);
    clue.at = APPEAR + k * slot + (same.indexOf(clue) / same.length) * slot * 0.6;
  }
  for (const l of lines) {
    l.at = l.clue.at + (l.at / l.clue.people.length) * 140;
    l.person.lit = Math.min(l.person.lit, l.at);
  }
  const gather = APPEAR + kinds.length * slot + TRAVEL + HOLD, end = gather + GATHER + FADE;

  const light = Object.fromEntries(Object.keys(DARK).map((name) => [name, color(name === "back" ? stage.background : name)]));
  let colors = DARK, back = DARK.back!;
  const font = style.fontFamily && getComputedStyle(document.body).fontFamily;
  const total = `${count} ${count === 1 ? "applicant" : "applicants"}`, groups = drawn.length;
  const found = `${connected ?? tied} of them are connected${strong.length ? "" : " by limited evidence"}${groups > 1 ? `, in ${groups} groups` : ""}`;
  const labels = clues.length <= LABELS, size = Math.min(6, Math.max(2, Math.sqrt(((width - 2 * pad) * (height - top - bottom)) / shown) * 0.06));
  const context = stage.canvas.getContext("2d")!;

  const circle = (p: Point, r: number) => { context.beginPath(); context.arc(p.x, p.y, r, 0, Math.PI * 2); };
  const write = (text: string, x: number, y: number, size: number, weight: number, fill: string, alpha: number, align: CanvasTextAlign = "left") => {
    if (alpha <= 0) return;
    context.globalAlpha = alpha;
    context.font = `${weight} ${size}px ${font}`;
    context.textAlign = align;
    context.lineJoin = "round";
    context.lineWidth = 5;
    context.strokeStyle = back;
    context.strokeText(text, x, y);
    context.fillStyle = fill;
    context.fillText(text, x, y);
  };
  const caption = (text: string, since: number, until: number, t: number) => {
    const alpha = clamp((t - since) / 110) * (1 - clamp((t - until + 90) / 90));
    if (full) write(text, width / 2, Math.max(64, height * 0.09) + (1 - out(clamp((t - since) / 260))) * 10, width < 600 ? 23 : 32, 700, colors.ink!, alpha, "center");
    else write(text, 21, height - 26, 15, 600, colors.ink!, alpha);
  };

  /** Everything at one moment. The same moment always looks the same. */
  function draw(t: number): void {
    const ratio = stage.canvas.width / width, up = ease(clamp((t - gather - GATHER * 0.25) / (GATHER * 0.75)));
    colors = Object.fromEntries(Object.keys(DARK).map((name) => [name, blend(DARK[name]!, light[name]!, up)]));
    back = colors.back!;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = 1;
    context.fillStyle = back;
    context.fillRect(0, 0, width, height);
    const moved = (late: number) => ease(clamp((t - gather - late * GATHER) / (GATHER * 0.82)));
    const leaving = out(clamp((t - gather) / (GATHER * 0.7))), lit = clamp((t - APPEAR) / 500);

    // The crowd: it steps back when the first connection shows, and leaves when the group forms
    const r = size;
    context.fillStyle = colors.muted!;
    for (const d of crowd) {
      const born = clamp((t / APPEAR - d.late) / 0.4);
      if (!born || leaving === 1) continue;
      const away = 1 + leaving * 0.22;
      const p = { x: middle.x + (d.x - middle.x) * away + Math.sin(t / 700 + d.phase) * 2, y: middle.y + (d.y - middle.y) * away + Math.cos(t / 800 + d.phase) * 2 };
      context.globalAlpha = out(born) * mix(0.62, 0.3, lit) * (1 - leaving);
      circle(p, r * (born < 1 ? 1 + Math.sin(born * Math.PI) * 0.7 : 1));
      context.fill();
    }

    const placeOf = (p: Person) => between(p.from, p.to, moved(p.late));
    const hubOf = (c: Clue) => between(c.from, c.to, moved(0.08));
    context.lineCap = "round";
    for (const l of lines) {
      const grown = ease(clamp((t - l.at) / TRAVEL));
      if (!grown) continue;
      const a = placeOf(l.person), b = hubOf(l.clue), g = moved(0.08), s = small ? 0 : scale;
      const dx = b.x - a.x, dy = b.y - a.y, bend = l.bend * (small ? 1 : 1 - g);
      const p0 = { x: a.x + 8 * s * g, y: a.y }, p3 = { x: b.x - 9 * s * g, y: b.y };
      const free1 = { x: a.x + dx * 0.33 - dy * bend, y: a.y + dy * 0.33 + dx * bend }, free2 = { x: a.x + dx * 0.67 - dy * bend, y: a.y + dy * 0.67 + dx * bend };
      const p1 = small ? free1 : between(free1, { x: a.x + 130 * s, y: a.y }, g), p2 = small ? free2 : between(free2, { x: b.x - 130 * s, y: b.y }, g);
      // The first part of the curve, up to where the line has come
      const q0 = between(p0, p1, grown), q1 = between(p1, p2, grown), q2 = between(p2, p3, grown), m0 = between(q0, q1, grown), m1 = between(q1, q2, grown), tip = between(m0, m1, grown);
      context.beginPath();
      context.moveTo(p0.x, p0.y);
      context.bezierCurveTo(q0.x, q0.y, m0.x, m0.y, tip.x, tip.y);
      context.strokeStyle = colors[l.clue.color]!;
      for (const [wide, alpha] of [[18, 0.07], [10, 0.12], [5, 0.22]] as const) {
        context.globalAlpha = alpha * (1 - g);
        context.lineWidth = wide;
        context.stroke();
      }
      context.globalAlpha = 0.85;
      context.lineWidth = 2 * (small ? 1 : mix(1, scale, g));
      context.stroke();
      if (grown < 1) {
        context.fillStyle = colors[l.clue.color]!;
        context.globalAlpha = 0.3;
        circle(tip, 11);
        context.fill();
        context.globalAlpha = 1;
        context.fillStyle = colors.ink!;
        circle(tip, 3);
        context.fill();
      }
    }

    const ring = (p: Point, since: number, tint: string, size: number) => {
      const age = (t - since) / 620;
      if (age <= 0 || age >= 1) return;
      context.globalAlpha = (1 - age) * 0.7;
      context.strokeStyle = tint;
      context.lineWidth = 2.5 * (1 - age) + 0.5;
      circle(p, 6 + out(age) * size);
      context.stroke();
    };
    for (const p of people) {
      const born = clamp((t / APPEAR - (apart(p.from, middle) / reach) * 0.6) / 0.4);
      if (!born) continue;
      // Without a line of their own they still belong to the group, so they show when it forms
      const on = out(clamp((t - Math.min(p.lit, gather)) / 220)), at = placeOf(p);
      ring(at, p.lit, colors.ink!, 20);
      context.globalAlpha = out(born) * mix(0.62, 1, on);
      circle(at, mix(r, 6 * (small ? 1 : mix(1, scale, moved(p.late))), on));
      context.fillStyle = on ? (p.limited ? back : colors.ink!) : colors.muted!;
      context.fill();
      if (on && p.limited) { context.strokeStyle = colors.ink!; context.lineWidth = 2; context.stroke(); }
    }
    for (const c of clues) {
      const came = c.at + TRAVEL * 0.8, on = clamp((t - came) / 260);
      if (!on) continue;
      const at = hubOf(c), g = moved(0.08), s = small ? 1 : mix(1, scale, g), side = 14 * s * (on < 1 ? out(on) * (1 + Math.sin(on * Math.PI) * 0.5) : 1);
      ring(at, came, colors[c.color]!, 34);
      context.globalAlpha = 1;
      context.fillStyle = colors[c.color]!;
      context.beginPath();
      context.roundRect(at.x - side / 2, at.y - side / 2, side, side, 4 * s);
      context.fill();
      if (labels) {
        // Labels would run into each other on the way
        const gone = Math.max(1 - g / 0.3, small ? 0 : (g - 0.75) / 0.25);
        write(c.name, at.x + 16 * s, at.y - 2 * s, 13 * s, mix(1, 0, g) > 0.5 ? 600 : 400, colors.ink!, on * gone);
        if (!small) write(c.detail, at.x + 16 * s, at.y + 14 * s, 12 * s, 400, colors.muted!, on * gone);
      }
    }

    caption(total, 120, APPEAR + 60, t);
    kinds.forEach(([name], k) => caption(name, APPEAR + k * slot + 60, k + 1 < kinds.length ? APPEAR + (k + 1) * slot + 60 : gather - 60, t));
    caption(found, gather + 60, Infinity, t);
    if (shown < count) write(`${shown} of them are drawn`, width / 2, Math.max(64, height * 0.09) + 26, 14, 400, colors.muted!, 1 - clamp((t - gather) / 200), "center");
    if (full) write("Click to skip", width / 2, height - 26, 13, 400, colors.muted!, clamp((t - 500) / 300) * (1 - leaving), "center");
    stage.canvas.style.opacity = String((full ? 1 : clamp(t / 140)) * (1 - clamp((t - gather - GATHER) / FADE)));
  }
  return { draw, end };
}

export interface Showing { stop(): void; begin(): void }

/**
 * Play it over `over`, or over the whole window without it. It waits for begin().
 * `connected` is how many people that are, for when someone is in two groups.
 * Returns null when there is nothing to show, or when someone prefers no motion.
 */
export function reveal(root: ParentNode, count: number, { over, done, connected }: { over?: HTMLElement; done?: () => void; connected?: number } = {}): Showing | null {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || matchMedia("print").matches || !root.querySelector("svg .node")) return null;
  const canvas = document.createElement("canvas"), full = !over;
  canvas.className = full ? "reveal full" : "reveal";
  canvas.setAttribute("aria-hidden", "true");
  (over ?? document.body).append(canvas);
  const { width, height } = canvas.getBoundingClientRect(), ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);

  let timer = 0, ended = false;
  const listening = new AbortController(), options = { signal: listening.signal, passive: true };
  const stop = () => {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(timer);
    listening.abort();
    canvas.remove();
    done?.();
  };
  const wide = innerWidth, from = scrollY;
  // A phone changes the height when its address bar hides
  addEventListener("resize", () => { if (innerWidth !== wide) stop(); }, options);
  addEventListener("beforeprint", stop, options);
  addEventListener("keydown", (e) => { if (full || e.key === "Escape") stop(); }, options);
  canvas.addEventListener("click", stop, options);
  if (full) {
    for (const event of ["wheel", "touchmove"]) addEventListener(event, stop, options);
    addEventListener("scroll", () => { if (Math.abs(scrollY - from) > 2) stop(); }, options);
  }
  try {
    const { draw, end } = script(root, count, connected, { canvas, width, height, full, background: full ? "page" : "card" });
    draw(0);
    return {
      stop,
      begin() {
        if (ended || timer) return;
        // A hidden tab gets no frames, so it starts when someone looks
        let start: number | undefined;
        const step = (now: number) => {
          start ??= now;
          if (now - start >= end) return stop();
          try { draw(now - start); } catch { return stop(); }
          timer = requestAnimationFrame(step);
        };
        timer = requestAnimationFrame(step);
      },
    };
  } catch {
    // The report below is complete without it
    stop();
    return null;
  }
}
