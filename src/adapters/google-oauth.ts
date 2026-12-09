import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** The only scope Personal mode ever asks for. */
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface OAuthClient {
  clientId: string;
  /** A desktop client's secret: Google issues one, though it cannot be kept secret on a desktop. */
  clientSecret: string;
}

/**
 * The file system, fetched at run time. The token file lives outside the
 * project, chosen at run time; a static `node:fs` import here would make the
 * Next.js build trace the whole project into the Demo deployment.
 */
const fs = () => process.getBuiltinModule("node:fs");

/** Where the refresh token lives: outside the repo, readable by the person only. */
export function tokenFilePath(env: Record<string, string | undefined> = process.env): string {
  return env.GMAIL_TOKEN_FILE ?? join(homedir(), ".config", "kde-je-balik", "gmail-token.json");
}

export function oauthClientFromEnv(env: Record<string, string | undefined> = process.env): OAuthClient {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Personal mode needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see docs/personal-mode.md)");
  }
  return { clientId, clientSecret };
}

/** The consent URL for the installed-app flow: loopback redirect and PKCE, read-only Gmail only. */
export function consentUrl(client: OAuthClient, redirectUri: string, codeChallenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GMAIL_READONLY_SCOPE,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    // A refresh token, so a check can run without a new login each time.
    access_type: "offline",
    prompt: "consent",
  });
  return `${AUTH_URL}?${params}`;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

/** Fails unless Google granted exactly the read-only Gmail scope. */
export function assertReadOnly(scope: string | undefined): void {
  const granted = (scope ?? "").split(" ").filter(Boolean);
  if (granted.length !== 1 || granted[0] !== GMAIL_READONLY_SCOPE) {
    throw new Error(`Expected only the read-only Gmail scope, got: ${granted.join(", ") || "none"}`);
  }
}

async function postToken(params: Record<string, string>, doFetch: typeof fetch): Promise<TokenResponse> {
  const response = await doFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!response.ok) {
    // Google's error code only ("invalid_grant" means: log in again); never the request.
    const error = ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "unknown";
    throw new Error(`Google token request failed (${response.status}, ${error})`);
  }
  return (await response.json()) as TokenResponse;
}

/** Trades the code from the consent redirect for tokens; returns the refresh token. */
export async function exchangeCode(
  client: OAuthClient,
  code: string,
  codeVerifier: string,
  redirectUri: string,
  doFetch: typeof fetch = fetch,
): Promise<string> {
  const tokens = await postToken(
    {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    },
    doFetch,
  );
  assertReadOnly(tokens.scope);
  if (!tokens.refresh_token) throw new Error("Google returned no refresh token; run the login again");
  return tokens.refresh_token;
}

export function saveRefreshToken(refreshToken: string, file: string = tokenFilePath()): void {
  const { chmodSync, mkdirSync, writeFileSync } = fs();
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify({ refresh_token: refreshToken, scope: GMAIL_READONLY_SCOPE }) + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
}

export function loadRefreshToken(file: string = tokenFilePath()): string | null {
  const { existsSync, readFileSync } = fs();
  if (!existsSync(file)) return null;
  const saved = JSON.parse(readFileSync(file, "utf8")) as { refresh_token?: string };
  return saved.refresh_token ?? null;
}

/**
 * Access tokens for the Gmail API, refreshed from the saved refresh token and
 * reused until a minute before they expire.
 */
export class GoogleAccessTokens {
  private cached: { token: string; expiresAt: number } | null = null;

  constructor(
    private readonly client: OAuthClient,
    private readonly refreshToken: string,
    private readonly doFetch: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<string> {
    if (this.cached && this.now() < this.cached.expiresAt) return this.cached.token;
    const tokens = await postToken(
      {
        client_id: this.client.clientId,
        client_secret: this.client.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: "refresh_token",
      },
      this.doFetch,
    );
    assertReadOnly(tokens.scope);
    this.cached = { token: tokens.access_token, expiresAt: this.now() + (tokens.expires_in - 60) * 1000 };
    return tokens.access_token;
  }
}
