import { bareName, givenNameFirst, isVariant, preferredName } from "./names.js";
import { isIPv4, isIPv6 } from "./platform.js";

const LATIN: Record<string, string> = { ł: "l", ø: "o", đ: "d", ð: "d", þ: "th", ß: "ss", æ: "ae", œ: "oe", ı: "i" };

/** Applicants control these fields. No real one is longer than this. */
const limit = (text: string) => String(text).slice(0, 500);

/** Lowercase, strip Latin accents, keep every other script intact. */
export function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/[łøđðþßæœı]/g, (c) => LATIN[c] ?? c);
}

export function nameTokens(name: string): string[] {
  return fold(bareName(limit(name)))
    .replace(/['’`.]/g, "")
    .split(/[^\p{L}\p{M}]+/u)
    .filter(Boolean);
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function script(name: string): string {
  if (CJK.test(name)) return "cjk";
  for (const s of ["Latin", "Cyrillic", "Arabic", "Devanagari", "Greek", "Hebrew", "Thai"]) {
    if (new RegExp(`\\p{Script=${s}}`, "u").test(name)) return s;
  }
  return "other";
}

export const otherScript = (a: string, b: string): boolean => /\p{L}/u.test(a) && /\p{L}/u.test(b) && script(a) !== script(b);

/**
 * Could these be one person? "unknown" means the names are in different
 * scripts (李明 / Li Ming), where a mismatch tells us nothing.
 */
export function samePerson(a: string, b: string): "yes" | "no" | "unknown" {
  const alsoA = preferredName(limit(a)), alsoB = preferredName(limit(b));
  const plain = compareNames(a, b);
  if (plain !== "no") return plain;
  return (alsoA && compareNames(alsoA, b) === "yes") || (alsoB && compareNames(a, alsoB) === "yes") ? "yes" : "no";
}

function compareNames(a: string, b: string): "yes" | "no" | "unknown" {
  const ta = nameTokens(givenNameFirst(limit(a)));
  const tb = nameTokens(givenNameFirst(limit(b)));
  if (!ta.length || !tb.length) return "unknown";
  if (script(a) !== script(b)) return "unknown";
  if (script(a) === "cjk") {
    const spell = (t: string[]) => [t.join(""), [...t].reverse().join("")];
    return spell(ta).some((s) => spell(tb).includes(s)) ? "yes" : "no";
  }
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const matches = (x: string, y: string) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  const rest = [...long];
  const familyName = long.at(-1);
  let full = 0, variant = false;
  for (const token of short) {
    const i = rest.findIndex((t) => matches(token, t));
    if (i < 0) {
      // Sam and Samuel, but not in the last word: Ada Frank and Ada Francis are two people
      const j = rest.findIndex((t) => t !== familyName && isVariant(token, t));
      if (j < 0 || variant || token === short.at(-1)) return "no";
      variant = true;
      rest.splice(j, 1);
      continue;
    }
    if (token.length > 1 && rest[i]!.length > 1) full++;
    rest.splice(i, 1);
  }
  // "J. S." proves nothing, and one shared word is not a name
  if (full === 0) return "no";
  // "Ada Vance Paul Ruiz" must not pass for both Ada Vance and Paul Ruiz
  if (ta.length !== tb.length && !matches(ta[0]!, tb[0]!) && !isVariant(ta[0]!, tb[0]!)) return "no";
  return short.length > 1 || long.length === 1 ? "yes" : "unknown";
}

const VIETNAMESE = new Set("nguyen tran le pham hoang huynh phan vu vo dang bui do ho ngo duong ly".split(" "));

/**
 * Words that may be this person's family name. Word order differs between
 * cultures, so this can be more than one, and it can miss (see LIMITS.md).
 */
export function surnames(name: string, given?: string): Set<string> {
  // Петров and Петрова
  const masculine = (family: string) => family.replace(/(?<=[ое]в|ин)а$/, "");
  const own = given ? masculine(nameTokens(given).join(" ")) : "";
  if (own) return new Set([own]);
  const [family, ...after] = bareName(limit(name)).split(",");
  if (after.length && nameTokens(family!).length) return new Set([nameTokens(family!).join(" ")]);
  const tokens = nameTokens(name);
  if (!tokens.length) return new Set();
  if (CJK.test(name)) return new Set(tokens.length > 1 ? [tokens[0]!, tokens.at(-1)!] : [[...tokens[0]!][0]!]);
  const out = new Set([masculine(tokens.at(-1)!)]);
  if (VIETNAMESE.has(tokens[0]!)) out.add(tokens[0]!);
  return out;
}

const JUNK = new Set(["", "na", "none", "null", "undefined", "unknown", "nil", "test", "0", "-", "no", "tbd"]);
const isJunk = (value: string) => JUNK.has(value.toLowerCase().replace(/[^a-z0-9-]/g, ""));

export function email(raw: string | undefined): string | null {
  const text = limit(raw ?? "").replace(/\p{Cf}/gu, "");
  // "Ada Vance <ada@example.com>", or the end of a sentence
  const value = (text.match(/<([^<>]+@[^<>]+)>/)?.[1] ?? text).trim().toLowerCase().replace(/\.+$/, "");
  const at = value.lastIndexOf("@");
  if (at < 1 || !value.slice(at + 1).includes(".")) return null;
  let local = value.slice(0, at).split("+")[0]!;
  let domain = value.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  if (!local || /^(none|noemail|no-?reply|na|test)$/.test(local)) return null;
  return `${local}@${domain}`;
}

/** At most this many addresses or numbers of one person. Applicants control this text. */
const MAX_VALUES = 10;

/** "a@example.com, b@example.com" or "Work: a@example.com": exports put several into one cell. */
export const emails = (raw: string | undefined): string[] => {
  const parts = limit(raw ?? "").split(/[,;|\r\n]|(?<=@\S+)\s+/).map((part) => email(part.replace(/^[^@:]{1,30}:/, "")));
  return [...new Set(parts.filter((e): e is string => !!e))].slice(0, MAX_VALUES);
};

/** The same for phone numbers, as written: the country code matters later. */
export const phoneParts = (raw: string | undefined): string[] => {
  const text = limit(raw ?? "");
  const parts = text.split(/[,;|\r\n]|\s\/\s|(?<=[\d)])\s+(?=\p{L}{1,20}:)/u).filter((part) => phone(part) || isMangledPhone(part));
  // "4,155,550,142" is one number that a spreadsheet formatted
  return parts.length ? parts.slice(0, MAX_VALUES) : text.trim() ? [text] : [];
};

/** Excel turns long phone numbers into this, and the lost digits make strangers match. */
export const isMangledPhone = (raw: string) => limit(raw).split(";").some((part) => /\d[eE]\+?\d{1,2}\s*$/.test(part));

export function phone(raw: string | undefined): string | null {
  if (raw && isMangledPhone(raw)) return null;
  // "+44 (0)7911 123456" repeats the zero that only local callers dial
  let digits = limit(raw ?? "").replace(/^(\s*(?:\+|00)\s*\d{1,3}[\s.-]*)\(0\)/, "$1").replace(/(ext|x)\.?\s*\d+\s*$/i, "").replace(/\D/g, "").replace(/^00/, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length < 7 || digits.length > 15) return null;
  if (/^(\d)\1+$/.test(digits) || "01234567890".includes(digits)) return null;
  return digits;
}

/**
 * 07911 123456 and +44 7911 123456 are one number. The country isn't known for
 * the first, so this looks for exactly one international number that ends the same.
 */
export function phoneBook(raws: (string | undefined)[]): (raw: string | undefined) => string | null {
  const full = new Map<string, string | null>();
  for (const raw of raws) {
    const digits = /^\s*(?:\+|00)/.test(raw ?? "") ? phone(raw) : null;
    if (!digits) continue;
    for (let code = 1; code <= 3; code++) {
      const local = digits.slice(code);
      if (local.length >= 9) full.set(local, full.has(local) && full.get(local) !== digits ? null : digits);
    }
  }
  return (raw) => {
    const digits = phone(raw);
    return digits?.startsWith("0") ? (full.get(digits.slice(1)) ?? digits) : digits;
  };
}

export function ip(raw: string | undefined): string | null {
  let value = raw?.trim().toLowerCase() ?? "";
  if (value.startsWith("::ffff:") && isIPv4(value.slice(7))) value = value.slice(7);
  if (isIPv4(value)) {
    const [a, b] = value.split(".").map(Number) as [number, number];
    const reserved =
      a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    return reserved ? null : value;
  }
  if (!isIPv6(value) || value === "::" || value === "::1" || /^f[cde]/.test(value)) return null;
  // Households get a /64, and devices rotate the rest
  const [head = "", tail] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** A type of device, a browser, an object or a number that Excel shortened. Strangers share these. */
const NOT_A_DEVICE = /^(?:(?:desktop|mobile|phone|tablet|laptop|computer|pc|iphone|ipad|android|windows|mac|macos|macbook|macintosh|linux|chrome|safari|firefox|edge|true|false)(?: ?(?:pro|air|\d[\d.]*(?![\d.])))*|mozilla\/.*|\[object object\]|\d(?:\.\d+)?E\+\d+)$/is;

export function device(raw: string | undefined): string | null {
  const value = raw?.trim() ?? "";
  return isJunk(value) || NOT_A_DEVICE.test(value.slice(0, 100)) || value.length < 4 || /^[0\W_]+$/.test(value) ? null : value;
}

/** What software leaves in the author field. nameTokens turns "python-docx" into "python docx" and drops digits. */
const DEFAULT_AUTHORS =
  /^(microsoft( office| word)?( user)?|adobe( acrobat)?|wps( office)?|template|desktop|laptop|office user|user|admin(istrator)?|owner|author|canva|python docx|docx|docx ?js|docx j|google docs|reportlab|openpyxl|pandoc|chatgpt|openai|anthropic|claude ai|anonymous|root|libreoffice|openoffice|apache poi|un ?named|windows user|pc|home|hp|dell|lenovo|acer|asus|resume|cv)$/;

/** Some software puts a random number there instead: 3f2504e0-4f89-11d3-9a0c-0305e82c3301 */
const RANDOM_ID = /^\s*\{?[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\}?\s*$/i;

export function author(raw: string | undefined): string | null {
  if (RANDOM_ID.test(raw ?? "")) return null;
  const value = nameTokens(raw ?? "").join(" ");
  return isJunk(value) || value.length < 3 || DEFAULT_AUTHORS.test(value) ? null : value;
}

/** "Available upon request" and the like. Shared by millions, so never evidence. */
const NOT_A_REFERENCE = /\b(available|request|requested|provided?|furnish(ed)?|supplied|supply|applicable|none|object)\b|^(?:(?:please|see|refer|to|in|on|per|the|my|attached) )*(?:resume|cv|attached|attachment)$/;

export function reference(input: string): string | null {
  const raw = limit(input);
  const byEmail = email(raw.match(/[^\s<>,;()@]+@[^\s<>,;()@]+/)?.[0]);
  if (byEmail) return byEmail;
  const byPhone = phone(raw.match(/\+?\d[\d\s().-]{6,30}\d/)?.[0]);
  if (byPhone) return byPhone;
  const tokens = nameTokens(raw);
  if (tokens.join("").length < 5 || NOT_A_REFERENCE.test(tokens.join(" "))) return null;
  return tokens.length >= 2 ? tokens.join(" ") : null;
}

/** Pages of a site itself. */
const SITE_PAGE = new Set("about account apps blog collections contact customer-stories dashboard enterprise events explore features groups help join login marketplace new notifications orgs pricing readme search security settings signup site sponsors team topics trending users".split(" "));
/** What templates have in place of a name, such as "your-name" or "firstname-lastname". */
const FILLER = /username|firstname|lastname|profile|linkedin|github|gitlab|handle|sample|example|first|last|full|your|user|name|john|jane|smith|test|here|link|url|doe|my|id|x|[-_.\d]/g;
/** The example people in popular resume templates. Some applicants change the text and forget the address behind it. */
const TEMPLATE_PEOPLE = new Set("jake jdoe posquit0 sb2nov billryan billryan8 mmayer marissamayer moderncv".split(" "));
const isPlaceholder = (slug: string) => slug.replace(FILLER, "") === "";
const PROFILE = /(?<![\w@.-])(?:https?:\/\/)?(?:www\.|[a-z]{2}\.)?(linkedin\.com\/in|github\.com|gitlab\.com)\/([^\s/?#|,;()<>"'\]]{1,200})([^\s|,;()<>"'\]]{0,300})/gi;

/** Links to a person's page. A link to a project is left out, because a whole team shares it. */
function* profileLinks(text: string): Generator<string> {
  for (const [, site, raw, rest] of text.matchAll(PROFILE)) {
    let slug = raw!;
    try { slug = decodeURIComponent(slug); } catch { /* use it as it is */ }
    slug = slug.normalize("NFC").toLowerCase().replace(/[.:…]+$/, "");
    const host = site!.toLowerCase();
    // A link that ends in "-" continues on the next line, and its first half can fit several people
    if (slug.length < 3 || slug.endsWith("-") || SITE_PAGE.has(slug) || TEMPLATE_PEOPLE.has(slug) || isPlaceholder(slug)) continue;
    if (!host.startsWith("linkedin") && !/^\/?(?:[?#.].*)?$/.test(rest!)) continue;
    yield `${host}/${slug}`;
  }
}
export const profile = (raw: string | undefined): string | null => profileLinks(limit(raw ?? "")).next().value ?? null;

/** Does a profile link spell out this name? */
export const spells = (link: string, name: string): boolean => {
  const tokens = nameTokens(name).filter((t) => t.length > 1), slug = fold(link.slice(link.lastIndexOf("/") + 1));
  return tokens.length > 1 && tokens.every((t) => slug.includes(t));
};

/** What comes before any references is about the applicant. */
export const ownPart = (text: string) => text.slice(0, 60_000).split(/^[ \t]*(?:professional |personal )?references?[ \t:]*$/im)[0]!;

/**
 * The applicant's own page on each site: the one with their name in it, or else the first.
 * `hidden` are addresses behind words. Nobody knows where in the resume they were, so when
 * it lists references, a hidden address may be theirs and needs the applicant's name in it.
 */
export function ownProfiles(text: string, name: string, hidden: string[] = []): string[] {
  const own = ownPart(text), sites = new Map<string, string>();
  const listsReferences = own.length < Math.min(text.length, 60_000);
  const links = [...profileLinks(own.replace(/\p{Cf}/gu, "")), ...[...profileLinks(hidden.join("\n"))].filter((l) => !listsReferences || spells(l, name))];
  for (const link of links) {
    const site = link.slice(0, link.lastIndexOf("/")), first = sites.get(site);
    if (!first || (!spells(first, name) && spells(link, name))) sites.set(site, link);
  }
  return [...sites.values()];
}

/** Remove control and bidirectional characters: input is untrusted and gets printed. */
export function clean(text: string): string {
  return text.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").replace(/\s+/g, " ").trim();
}

export function mask(kind: string, value: string): string {
  if (value.includes("@")) {
    const [local = "", domain = ""] = value.split("@");
    return clean(`${local.slice(0, 2)}…@${domain}`);
  }
  if (/^\d{7,15}$/.test(value)) return `…${value.slice(-4)}`;
  if (kind === "profile") return clean(value.replace(/[^/]+$/, (slug) => `${[...slug].slice(0, 2).join("")}…`));
  if (kind === "device") return clean(`${value.slice(0, 4)}…`);
  if (kind === "ip") return value.includes(":") ? value : value.replace(/\.\d+$/, ".x");
  return clean(value);
}
