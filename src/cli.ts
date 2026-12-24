#!/usr/bin/env node
/** An old Node can start the tool and then call good PDFs damaged, so this checks first. Keep it free of imports. */
const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`cantfool: this needs Node.js 22.13 or newer, and you have ${process.versions.node}. Get the current version at https://nodejs.org`);
  process.exitCode = 1;
} else await import("./main.js");
export {};
