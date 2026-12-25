import { findGroups } from "../src/detect.js";
import type { Applicant, Result } from "../src/types.js";

export type Answer = { result: Result } | { error: string };

/** Comparing thousands of people takes seconds, so it happens outside the page. */
addEventListener("message", ({ data }: MessageEvent<{ people: Applicant[]; ignore: string[] }>) => {
  let answer: Answer;
  try {
    answer = { result: findGroups(data.people, { ignore: data.ignore }) };
  } catch (error) {
    answer = { error: (error as Error).message };
  }
  (postMessage as (message: Answer) => void)(answer);
});
