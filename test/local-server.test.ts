import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  scripts: Record<string, string>;
};

const serverScripts = Object.entries(scripts).filter(([, command]) => /\bnext (dev|start)\b/.test(command));

// `next dev` and `next start` listen on every network interface by default, so
// anyone on the same Wi-Fi could open Personal mode's page (ticket 29).
describe("the local app server", () => {
  it.each(serverScripts)("pnpm %s listens on this computer only", (_name, command) => {
    expect(command).toMatch(/ -H 127\.0\.0\.1(\s|$)/);
  });

  it("dev:demo and dev:personal pick their mode whatever .env.local says", () => {
    expect(scripts["dev:demo"]).toMatch(/^APP_MODE=demo /);
    expect(scripts["dev:personal"]).toMatch(/^APP_MODE=personal /);
  });
});
