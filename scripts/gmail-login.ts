/**
 * Personal mode, one-time: let Kde je balík? read your Gmail, read-only.
 *
 *   pnpm gmail:login
 *
 * Opens Google's consent page in the browser, catches the redirect on a
 * loopback address, and saves the refresh token outside the repo (see
 * docs/personal-mode.md). The token is never printed.
 */
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  consentUrl,
  exchangeCode,
  oauthClientFromEnv,
  saveRefreshToken,
  tokenFilePath,
} from "../src/adapters/google-oauth";

const client = oauthClientFromEnv();
const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");
const state = randomBytes(16).toString("base64url");

const server = createServer();
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const url = consentUrl(client, redirectUri, challenge, state);

const code = await new Promise<string>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("No answer from Google within 5 minutes")), 5 * 60_000);
  server.on("request", (req, res) => {
    const params = new URL(req.url ?? "/", redirectUri).searchParams;
    if (!params.has("code") && !params.has("error")) {
      res.writeHead(404).end();
      return;
    }
    const ok = params.get("state") === state && params.has("code");
    res.writeHead(ok ? 200 : 400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(ok ? "Done. You can close this tab and go back to the terminal." : "Login failed. Check the terminal.");
    clearTimeout(timer);
    if (ok) resolve(params.get("code")!);
    else reject(new Error(params.get("error") ? `Google said: ${params.get("error")}` : "The redirect did not match this login"));
  });
  console.log("Opening Google's consent page. If no browser opens, visit:\n\n" + url + "\n");
  execFile("open", [url], () => {});
}).finally(() => server.close());

saveRefreshToken(await exchangeCode(client, code, verifier, redirectUri));
console.log(`Logged in. Read-only Gmail access saved to ${tokenFilePath()}`);
