/** Small replacements for Node modules, so the same code runs in a browser. */

export const isIPv4 = (s: string) => /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?!$)|$)){4}$/.test(s);

export function isIPv6(s: string): boolean {
  const last = s.slice(s.lastIndexOf(":") + 1);
  const halves = (isIPv4(last) ? `${s.slice(0, -last.length)}0:0` : s).split("::");
  const parts = halves.flatMap((h) => (h ? h.split(":") : []));
  return halves.length <= 2 && parts.every((p) => /^[\da-f]{1,4}$/i.test(p)) && (halves.length === 2 ? parts.length < 8 : parts.length === 8);
}
