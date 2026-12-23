/** Small replacements for Node modules, so the same code runs in a browser. */

const K = Uint32Array.from({ length: 64 }, (_, i) => root(prime(i), 1 / 3));
function prime(n: number): number {
  for (let p = 2; ; p++) {
    let divides = false;
    for (let d = 2; d * d <= p; d++) if (p % d === 0) { divides = true; break; }
    if (!divides && n-- === 0) return p;
  }
}
/** The first 32 bits of the fraction, which is how SHA-256 defines its constants. */
function root(n: number, power: number): number {
  const r = n ** power;
  return ((r - Math.floor(r)) * 2 ** 32) >>> 0;
}

/** SHA-256 as hex. */
export function sha256(text: string): string {
  const bytes = new TextEncoder().encode(text), length = ((bytes.length + 8) >> 6) * 64 + 64;
  const padded = new Uint8Array(length), view = new DataView(padded.buffer);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  view.setUint32(length - 8, Math.floor(bytes.length / 2 ** 29));
  view.setUint32(length - 4, bytes.length * 8);
  const state = Uint32Array.from({ length: 8 }, (_, i) => root(prime(i), 1 / 2)), w = new Uint32Array(64);
  const turn = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15]!, y = w[i - 2]!;
      w[i] = w[i - 16]! + (turn(x, 7) ^ turn(x, 18) ^ (x >>> 3)) + w[i - 7]! + (turn(y, 17) ^ turn(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, h] = state as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t = (h + (turn(e, 6) ^ turn(e, 11) ^ turn(e, 25)) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const u = ((turn(a, 2) ^ turn(a, 13) ^ turn(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { state[i] = state[i]! + v; });
  }
  return [...state].map((v) => v.toString(16).padStart(8, "0")).join("");
}

export const isIPv4 = (s: string) => /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/.test(s);

export function isIPv6(s: string): boolean {
  const last = s.slice(s.lastIndexOf(":") + 1);
  const halves = (isIPv4(last) ? `${s.slice(0, -last.length)}0:0` : s).split("::");
  const parts = halves.flatMap((h) => (h ? h.split(":") : []));
  return halves.length <= 2 && parts.every((p) => /^[\da-f]{1,4}$/i.test(p)) && (halves.length === 2 ? parts.length < 8 : parts.length === 8);
}
