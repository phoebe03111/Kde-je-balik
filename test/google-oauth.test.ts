import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertReadOnly,
  consentUrl,
  exchangeCode,
  GMAIL_READONLY_SCOPE,
  GoogleAccessTokens,
  loadRefreshToken,
  saveRefreshToken,
} from "../src/adapters/google-oauth";

const client = { clientId: "test-client.apps.googleusercontent.com", clientSecret: "test-secret" };

function tokenEndpoint(body: Record<string, unknown>, status = 200) {
  const calls: URLSearchParams[] = [];
  const fetch = (async (_url: string | URL, init?: RequestInit) => {
    calls.push(new URLSearchParams(String(init?.body)));
    return new Response(JSON.stringify(body), { status });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("Google OAuth for Personal mode", () => {
  it("asks only for read-only Gmail, with PKCE, a loopback redirect and a refresh token", () => {
    const url = new URL(consentUrl(client, "http://127.0.0.1:53682", "challenge", "state-1"));
    expect(url.searchParams.get("scope")).toBe(GMAIL_READONLY_SCOPE);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:53682");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("state")).toBe("state-1");
  });

  it("refuses a grant with any scope beyond read-only Gmail", () => {
    expect(() => assertReadOnly(GMAIL_READONLY_SCOPE)).not.toThrow();
    expect(() => assertReadOnly(`${GMAIL_READONLY_SCOPE} https://www.googleapis.com/auth/gmail.modify`)).toThrow();
    expect(() => assertReadOnly("https://mail.google.com/")).toThrow();
    expect(() => assertReadOnly(undefined)).toThrow();
  });

  it("exchanges the code with its PKCE verifier and keeps the refresh token", async () => {
    const google = tokenEndpoint({ access_token: "a", expires_in: 3600, refresh_token: "r", scope: GMAIL_READONLY_SCOPE });
    expect(await exchangeCode(client, "code-1", "verifier-1", "http://127.0.0.1:1", google.fetch)).toBe("r");
    expect(google.calls[0]!.get("code_verifier")).toBe("verifier-1");
    expect(google.calls[0]!.get("grant_type")).toBe("authorization_code");
  });

  it("reuses an access token until a minute before it expires", async () => {
    const google = tokenEndpoint({ access_token: "a1", expires_in: 3600, scope: GMAIL_READONLY_SCOPE });
    let now = 0;
    const tokens = new GoogleAccessTokens(client, "r", google.fetch, () => now);
    expect(await tokens.get()).toBe("a1");
    now = 3_500_000;
    await tokens.get();
    expect(google.calls).toHaveLength(1);
    now = 3_560_000;
    await tokens.get();
    expect(google.calls).toHaveLength(2);
    expect(google.calls[0]!.get("grant_type")).toBe("refresh_token");
  });

  it("reports a revoked refresh token by Google's error code only", async () => {
    const google = tokenEndpoint({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400);
    await expect(new GoogleAccessTokens(client, "r", google.fetch).get()).rejects.toThrow(
      "Google token request failed (400, invalid_grant)",
    );
  });

  it("saves the refresh token readable by its owner only", () => {
    const file = join(mkdtempSync(join(tmpdir(), "kjb-")), "nested", "gmail-token.json");
    saveRefreshToken("r-123", file);
    expect(loadRefreshToken(file)).toBe("r-123");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(loadRefreshToken(file + ".missing")).toBeNull();
  });
});
