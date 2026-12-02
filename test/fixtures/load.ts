import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function readJson(folder: string, id: string): unknown {
  return JSON.parse(readFileSync(join(here, folder, `${id}.json`), "utf8"));
}

/** Synthetic emails, one JSON file per message. */
export function loadEmails(ids: string[]) {
  return ids.map((id) => readJson("emails", id) as {
    id: string;
    from: string;
    subject: string;
    receivedAt: string;
    body: string;
  });
}

/** Recorded LLM extractions, keyed by message id. */
export function loadRecordings(ids: string[]): Map<string, unknown> {
  return new Map(ids.map((id) => [id, readJson("recorded", id)]));
}
