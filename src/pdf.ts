import type { ResumeText } from "./resume.js";

/** The parts of pdf.js that are used here. */
export interface PdfJs {
  getDocument(options: Record<string, unknown>): { promise: Promise<PdfDocument>; destroy(): Promise<void> };
}
interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; getAnnotations(): Promise<FormField[]> }>;
  getMetadata(): Promise<{ info?: { Author?: unknown } }>;
}
interface FormField { fieldType?: string; fieldValue?: unknown; password?: boolean; url?: unknown }
export interface TextItem { str: string; transform: number[]; width: number; hasEOL: boolean }

const MAX_PAGES = 15;
/** Pieces of text on a page. A full page of small print has about 2,000. */
const MAX_ITEMS = 20_000;
/** Written without spaces, so a gap between two of these is only spacing. */
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u2f00-\u2fdf]/u;

/** Rebuild lines from the pieces of text on a page, in the order the file has them. */
export function pageLines(items: TextItem[]): { text: string; size: number }[] {
  const lines: { text: string; size: number }[] = [];
  let line = { text: "", size: 0 }, last: { y: number; end: number; size: number } | null = null;
  const next = () => {
    if (line.text.trim()) lines.push(line);
    line = { text: "", size: 0 };
    last = null;
  };
  for (const { str, transform, width, hasEOL } of items) {
    const size = Math.hypot(transform[2]!, transform[3]!) || 10, x = transform[4]!, y = transform[5]!;
    if (last) {
      const em = Math.min(size, last.size), gap = x - last.end;
      // Another height is another line, and a wide gap is another column
      if (str && (Math.abs(y - last.y) > em / 2 || Math.abs(gap) > em * 3)) next();
      else if (str && gap > em * 0.2 && !/\s/.test(line.text.at(-1) ?? "") && !/^\s/.test(str) && !(NO_SPACES.test(line.text.at(-1)!) && NO_SPACES.test(str[0]!))) line.text += " ";
    }
    line.text += str;
    if (str.trim()) {
      last = { y, end: x + width, size };
      line.size = Math.max(line.size, size);
    }
    if (hasEOL) next();
  }
  next();
  return lines;
}

/** Text and author of a PDF. */
export async function readPdf(pdfjs: PdfJs, data: Uint8Array, options: Record<string, unknown> = {}): Promise<ResumeText> {
  const task = pdfjs.getDocument({ data, verbosity: 0, cMapPacked: true, ...options });
  try {
    const file = await task.promise, pages: string[] = [], links: string[] = [];
    for (let n = 1; n <= Math.min(file.numPages, MAX_PAGES); n++) {
      const page = await file.getPage(n), { items } = await page.getTextContent();
      const lines = pageLines(items.slice(0, MAX_ITEMS).filter((i): i is TextItem => typeof (i as TextItem).str === "string"));
      // The name is the largest text on a resume, but a file can start with a sidebar or a date
      const top = lines.reduce((best, l) => (l.size > best.size && /\p{L}{2}/u.test(l.text) ? l : best), { text: "", size: 0 });
      if (n === 1 && lines[0] && top.size > lines[0].size * 1.2) lines.splice(0, 0, ...lines.splice(lines.indexOf(top), 1));
      // What someone typed into a form is stored apart from the page
      const extras = (await page.getAnnotations().catch(() => [])).slice(0, MAX_ITEMS);
      for (const { url } of extras) if (typeof url === "string") links.push(url.slice(0, 500));
      const typed = extras.filter((f) => (f.fieldType === "Tx" || f.fieldType === "Ch") && !f.password)
        .flatMap((f) => f.fieldValue).filter((v): v is string => typeof v === "string" && v.trim() !== "");
      pages.push([...lines.map((l) => l.text), ...typed].join("\n"));
    }
    const author = (await file.getMetadata().catch(() => null))?.info?.Author;
    return {
      // Rejoin words that were split at the end of a line
      text: pages.join("\n").replace(/(\p{L})-\n(?=\p{Ll})/gu, "$1")
        // Some fonts store 高 as ⾼, a look-alike that means "the radical 高"
        .replace(/[\u2f00-\u2fdf]/g, (c) => c.normalize("NFKC")),
      author: typeof author === "string" && author.trim() ? author.trim().slice(0, 300) : undefined,
      links,
    };
  } finally {
    await task.destroy();
  }
}
