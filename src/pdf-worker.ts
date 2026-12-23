import { fileURLToPath } from "node:url";
import { parentPort } from "node:worker_threads";
import { readPdf, type PdfJs } from "./pdf.js";

// pdf.js expects these for drawing, which isn't used
const g = globalThis as Record<string, unknown>;
for (const name of ["DOMMatrix", "ImageData", "Path2D"]) g[name] ??= class {};
const vendor = new URL("../vendor/", import.meta.url);
const pdfjs = (import(new URL("pdf.min.mjs", vendor).href) as Promise<PdfJs & { GlobalWorkerOptions: { workerSrc: string } }>).then((library) => {
  library.GlobalWorkerOptions.workerSrc = new URL("pdf.worker.min.mjs", vendor).href;
  return library;
});
// pdf.js wants a slash at the end, also on Windows
const cMapUrl = fileURLToPath(new URL("cmaps/", vendor)).replaceAll("\\", "/");

// A damaged file can still fail after its answer was sent. That must not hurt the next one.
process.on("unhandledRejection", () => {});
process.on("uncaughtException", () => {});

parentPort!.on("message", async (data: Uint8Array) => {
  try {
    parentPort!.postMessage(await readPdf(await pdfjs, data, { cMapUrl }));
  } catch {
    parentPort!.postMessage({ failed: true });
  }
});
