import { peopleIn } from "../src/explain.js";
import { renderBody, renderHtml, trace } from "../src/html.js";
import { readTableFile } from "../src/input.js";
import { clean } from "../src/normalize.js";
import { readPdf, type PdfJs } from "../src/pdf.js";
import { fillResumes, matchResumes, openZips, readResumes, stillUnread, TimeoutError, unreadSummary, type PdfReader, type Source } from "../src/resume.js";
import { redact, renderCsv } from "../src/share.js";
import { demoPopulation } from "../src/synthetic.js";
import type { Applicant, Result } from "../src/types.js";
import type { Answer } from "./compare.js";
import { reveal, type Showing } from "./reveal.js";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const TIMEOUT_MS = 20_000;

type Library = PdfJs & { PDFWorker: new (options: { port: Worker }) => { destroy(): void } };
let library: Promise<Library> | undefined, thread: { port: Worker; worker: { destroy(): void } } | undefined;

/** PDFs are read in a separate thread, so a hostile one can be stopped. */
const pdfReader: PdfReader = async (data) => {
  const pdfjs = await (library ??= import(new URL("vendor/pdf.min.mjs", document.baseURI).href) as Promise<Library>);
  if (!thread) {
    const port = new Worker(new URL("vendor/pdf.worker.min.mjs", document.baseURI), { type: "module" });
    thread = { port, worker: new pdfjs.PDFWorker({ port }) };
  }
  const { port, worker } = thread;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => { port.terminate(); thread = undefined; fail(new TimeoutError("took too long to read")); }, TIMEOUT_MS);
  });
  try {
    return await Promise.race([readPdf(pdfjs, data, { worker, cMapUrl: new URL("vendor/cmaps/", document.baseURI).href }), late]);
  } finally {
    clearTimeout(timer);
  }
};

let people: Applicant[] = [], note: string | undefined;

function say(text: string, error = false): void {
  $("status").textContent = text;
  $("status").classList.toggle("error", error);
}

const compare = (ignore: string[]) => new Promise<Result>((done, fail) => {
  const worker = new Worker(new URL("compare.js", document.baseURI), { type: "module" });
  worker.onmessage = ({ data }: MessageEvent<Answer>) => { worker.terminate(); if ("result" in data) done(data.result); else fail(new Error(data.error)); };
  worker.onerror = () => { worker.terminate(); fail(new Error("The comparison stopped. The list may be too large for this browser. The terminal version can use more memory.")); };
  worker.postMessage({ people, ignore });
});

let result: Result;
async function report(): Promise<void> {
  result = await compare($<HTMLTextAreaElement>("ignore").value.split("\n").map((v) => v.trim()).filter(Boolean));
  $("report").innerHTML = renderBody(result, note ?? "").replaceAll("add its details with --ignore", "add its details at the end of this page");
  trace($("report"));
}
async function show(notes: string[]): Promise<void> {
  say(`Comparing ${people.length} applicants…`);
  await report();
  $("notes").replaceChildren(...notes.map((text) => Object.assign(document.createElement("div"), { textContent: text })));
  intro?.stop();
  $("start").hidden = true;
  $("result").hidden = false;
  say("");
  scrollTo(0, 0);
  // The button that was pressed is gone, so a keyboard or screen reader needs a new place to start
  const heading = $("report").querySelector("h1")!;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  const strong = result.groups.filter((g) => g.strength === "strong"), shown = strong.length ? strong : result.groups;
  reveal($("report"), peopleIn(result), { connected: new Set(shown.flatMap((g) => g.members.map((m) => m.person))).size })?.begin();
}

type Dropped = { file: File; path: string };
async function check(files: Dropped[]): Promise<void> {
  files = files.filter(({ path }) => !path.split("/").some((part) => /^[.~]/.test(part))).sort((a, b) => (a.path < b.path ? -1 : 1));
  if (!files.length) return say("There are no files in there.", true);
  const given: Source[] = files.map(({ file, path }) => ({ file: path, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) }));
  say("Reading…");
  const { sources, unread: zips } = await openZips(given);
  // Next to resumes, a JSON file is probably something else from the hiring system
  const isResume = (s: Source) => /\.(pdf|docx|odt|txt|md)$/i.test(s.file);
  const tables = sources.filter((s) => (sources.some(isResume) ? /\.([ct]sv|xlsx)$/i : /\.(csv|tsv|xlsx|jsonl?)$/i).test(s.file));
  if (tables.length > 1) return say("Choose one spreadsheet at a time.", true);
  note = undefined;
  try {
    const notes: string[] = [];
    if (tables[0]) {
      const table = await readTableFile(await tables[0].bytes());
      const named = new Set<Source>();
      const folder = tables[0].file.replace(/[^/]*$/, "");
      let unread = await fillResumes(table.people, (name) => {
        const path = name.replace(/\\/g, "/").replace(/^\.\//, "");
        const found = sources.find((s) => s.file === folder + path) ?? sources.find((s) => s.file === path);
        if (!found) throw new Error("not dropped together with the spreadsheet");
        named.add(found);
        return found;
      }, pdfReader);
      people = table.people;
      const left = sources.filter((s) => isResume(s) && !named.has(s));
      if (left.length) {
        const matched = await matchResumes(people, left, pdfReader, (done) => say(`Reading ${done + 1} of ${left.length}…`));
        unread = [...stillUnread(unread, people), ...matched.unread];
        notes.push(`Found the resumes of ${people.filter((p) => p.resume).length} of ${people.length} applicants, by file name, email or phone.`);
      }
      if (table.others.length) notes.push(`Only the first sheet was read. Not checked: ${table.others.slice(0, 10).map(clean).join(", ")}`);
      if (table.unused.length) notes.push(`Columns not used: ${table.unused.slice(0, 20).map(clean).join(", ")}`);
      unread.push(...zips);
      if (unread.length) notes.push(unreadSummary(unread));
    } else {
      const read = await readResumes(sources, pdfReader, (done) => say(`Reading ${done + 1} of ${sources.length}…`));
      people = read.people;
      read.unread.push(...zips);
      if (read.unread.length) notes.push(unreadSummary(read.unread));
      if (!people.length) return say(notes.join("\n") || "No applicants found.", true);
    }
    if (people.length < 2) return say(`Only ${people.length} applicant could be read. It needs at least two to compare. ${notes.join(" ")}`, true);
    await show(notes);
  } catch (error) {
    say(clean((error as Error).message), true);
  }
}

/** Every file in what was dropped, folders included. */
async function dropped(items: DataTransferItemList): Promise<Dropped[]> {
  const found: Dropped[] = [];
  const walk = async (entry: FileSystemEntry | null): Promise<void> => {
    if (entry?.isFile) found.push({ file: await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)), path: entry.fullPath.slice(1) });
    else if (entry) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // A folder is handed over a hundred files at a time
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
        if (!batch.length) break;
        for (const e of batch) await walk(e);
      }
    }
  };
  // The list empties itself after the event, so take all of it first
  const entries = [...items].map((i) => i.webkitGetAsEntry());
  for (const e of entries) await walk(e);
  return found;
}

for (const id of ["files", "folder"]) {
  $<HTMLInputElement>(id).addEventListener("change", ({ target }) => {
    const input = target as HTMLInputElement;
    const files = [...input.files!].map((file) => ({ file, path: file.webkitRelativePath || file.name }));
    input.value = "";
    void check(files);
  });
}
addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("over"); });
addEventListener("dragleave", () => $("drop").classList.remove("over"));
addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  if ($("start").hidden) return;
  dropped(e.dataTransfer!.items).then(check).catch(() => say("Those files could not be read.", true));
});
$("demo").addEventListener("click", () => {
  people = demoPopulation().map(({ ring: _ring, scenario: _scenario, ...applicant }) => applicant);
  note = "Every person on this page is invented.";
  show([]).catch((error: Error) => say(clean(error.message), true));
});
$("recheck").addEventListener("click", async () => {
  const button = $<HTMLButtonElement>("recheck");
  button.disabled = true;
  try {
    await report();
    scrollTo(0, 0);
  } catch (error) {
    say(clean((error as Error).message), true);
  } finally {
    button.disabled = false;
  }
});
$("again").addEventListener("click", () => location.reload());
function save(text: string, type: string, download: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$("save").addEventListener("click", () => save(renderHtml(result, note), "text/html", "cantfool-report.html"));
$("save-csv").addEventListener("click", () => save(renderCsv(result), "text/csv", "cantfool-groups.csv"));
$("save-redacted").addEventListener("click", () => save(renderHtml(redact(result), "Names, contact details and resume text were left out."), "text/html", "cantfool-report-without-names.html"));
trace($("start"));

/** The example on the first screen, once it can be seen. */
const figure = $("start").querySelector("figure")!;
let intro: Showing | null = null;
function play(again = false): void {
  $("replay").hidden = true;
  intro = reveal(figure, Number(figure.dataset.people), { over: figure, done: () => {
    $("replay").hidden = false;
    // The button was gone for a moment, and a keyboard would have lost its place
    if (again) $("replay").focus({ preventScroll: true });
  } });
}
play();
if (intro) {
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    intro?.begin();
  }, { threshold: 0.5 });
  seen.observe(figure);
}
$("replay").addEventListener("click", () => { play(true); intro?.begin(); });
