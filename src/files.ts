import { readdirSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { Row } from "./input.js";
import { fillResumes, openZips, readDocument, readResumes, TimeoutError, type PdfReader, type ResumeText, type Source, type Unread } from "./resume.js";
import type { Applicant } from "./types.js";

const TIMEOUT_MS = 20_000;

/** PDFs are read in a separate thread, so a hostile one can be stopped. */
async function withPdfReader<T>(work: (read: PdfReader) => Promise<T>): Promise<T> {
  let worker: Worker | undefined;
  let crashed: (reason: unknown) => void = () => {};
  const start = () => {
    const w = new Worker(new URL("./pdf-worker.js", import.meta.url), {
      // pdf.js prints warnings about drawing, which isn't used
      stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 1024 },
    });
    // A thread can also stop between two files. The next one starts a new thread.
    const gone = (reason: unknown) => {
      if (worker !== w) return;
      worker = undefined;
      crashed(reason);
    };
    return w.on("error", gone).on("exit", gone);
  };
  const stop = async () => { const old = worker; worker = undefined; await old?.terminate(); };
  const read: PdfReader = (data) => new Promise((done, fail) => {
    const w = (worker ??= start());
    const finish = () => { clearTimeout(timer); w.off("message", answer); crashed = () => {}; };
    const answer = (m: ResumeText | { failed: true }) => { finish(); if ("failed" in m) fail(new Error("unreadable")); else done(m); };
    crashed = (reason) => { finish(); fail(reason instanceof Error ? reason : new Error("stopped")); };
    const timer = setTimeout(() => { finish(); void stop().then(() => fail(new TimeoutError("took too long to read"))); }, TIMEOUT_MS);
    w.on("message", answer);
    w.postMessage(data);
  });
  try {
    return await work(read);
  } finally {
    await stop();
  }
}

const source = (path: string, file: string): Source => ({ file, size: statSync(path).size, bytes: async () => new Uint8Array(await readFile(path)) });

/** Text and author of a PDF, Word or text file. Rejects with a reason when it can't be read. */
export const readResumeFile = (path: string): Promise<ResumeText> => withPdfReader((read) => readDocument(source(resolve(path), path), read));

/** One applicant per resume in a folder and the folders and .zip files inside it, or in one .zip file. */
export async function readFolder(folder: string, progress?: (done: number, of: number) => void): Promise<{ people: Applicant[]; unread: Unread[] }> {
  if (statSync(folder).isFile()) return readAll([source(folder, basename(folder))], progress);
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && !/^[.~]/.test(f.name))
    .map((f) => relative(folder, join(f.parentPath, f.name)))
    .filter((f) => !f.split(/[\\/]/).some((part) => part.startsWith(".")))
    .sort();
  const found = await readAll(files.map((f) => source(join(folder, f), f)), progress);
  // A link can point anywhere, so it isn't followed
  const links = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isSymbolicLink() && !f.name.startsWith("."));
  found.unread.push(...links.map((f) => ({ file: relative(folder, join(f.parentPath, f.name)), reason: "links to other places are not followed" })));
  return found;
}

async function readAll(files: Source[], progress?: (done: number, of: number) => void) {
  const { sources, unread } = await openZips(files);
  const found = await withPdfReader((read) => readResumes(sources, read, (done) => progress?.(done, sources.length)));
  found.unread.push(...unread);
  return found;
}

/** Fill in resumes that a spreadsheet refers to by file name. */
export async function attachResumes(people: Row[], spreadsheet: string): Promise<Unread[]> {
  const folder = realpathSync(dirname(resolve(spreadsheet)));
  const find = (file: string): Source => {
    let path: string;
    try {
      path = realpathSync(resolve(folder, file));
    } catch {
      throw new Error("not found");
    }
    const inside = relative(folder, path);
    // The names come from a file someone may have sent you
    if (inside.startsWith("..") || isAbsolute(inside)) throw new Error("outside the spreadsheet's folder");
    return source(path, file);
  };
  return withPdfReader((read) => fillResumes(people, find, read));
}
