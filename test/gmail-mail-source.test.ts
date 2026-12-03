import { describe, expect, it } from "vitest";
import { GmailMailSource } from "../src/adapters/gmail-mail-source";

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64url");

function gmailMessage(id: string, labelIds: string[] = ["INBOX"]) {
  return {
    id,
    labelIds,
    internalDate: String(Date.parse("2026-11-20T10:00:00Z")),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "shop@obchod.example" },
        { name: "Subject", value: `Objednávka ${id}` },
      ],
      body: { data: b64(`Synthetic body ${id}`) },
    },
  };
}

/** A fake Gmail API: two pages of ids, newest first, and one message per id. */
function fakeGmail(messages: Record<string, ReturnType<typeof gmailMessage>>) {
  const requests: { url: URL; auth: string | null }[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, auth: new Headers(init?.headers).get("authorization") });
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.pathname.endsWith("/messages")) {
      return url.searchParams.get("pageToken") === "p2"
        ? json({ messages: [{ id: "a1" }] })
        : json({ messages: [{ id: "c3" }, { id: "b2" }], nextPageToken: "p2" });
    }
    const id = url.pathname.split("/").at(-1)!;
    return messages[id] ? json(messages[id]) : json({ error: { code: 404 } }, 404);
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

const source = (fetch: typeof globalThis.fetch) =>
  new GmailMailSource({ accessToken: async () => "test-token", days: 90, filter: "{order zásilka}", fetch });

describe("Gmail mail source", () => {
  it("lists every page of matching ids, oldest first, with the filter, the window and no Spam or Trash", async () => {
    const gmail = fakeGmail({});
    expect(await source(gmail.fetch).listIds()).toEqual(["a1", "b2", "c3"]);
    const q = gmail.requests[0]!.url.searchParams.get("q");
    expect(q).toBe("{order zásilka} newer_than:90d -in:spam -in:trash");
    expect(gmail.requests.every((r) => r.auth === "Bearer test-token")).toBe(true);
  });

  it("only ever calls the read-only Gmail endpoints", async () => {
    const gmail = fakeGmail({ a1: gmailMessage("a1") });
    const s = source(gmail.fetch);
    await s.listIds();
    await s.get("a1");
    expect(gmail.requests.every((r) => r.url.origin === "https://gmail.googleapis.com")).toBe(true);
    expect(gmail.requests.every((r) => /^\/gmail\/v1\/users\/me\/messages(\/a1)?$/.test(r.url.pathname))).toBe(true);
  });

  it("returns one email as a MailMessage", async () => {
    const gmail = fakeGmail({ a1: gmailMessage("a1") });
    expect(await source(gmail.fetch).get("a1")).toEqual({
      id: "a1",
      from: "shop@obchod.example",
      subject: "Objednávka a1",
      receivedAt: "2026-11-20T10:00:00.000Z",
      body: "Synthetic body a1",
    });
  });

  it("never returns an email that is in Spam or Trash, or no longer exists", async () => {
    const gmail = fakeGmail({ s1: gmailMessage("s1", ["SPAM"]), t1: gmailMessage("t1", ["TRASH"]) });
    const s = source(gmail.fetch);
    expect(await s.get("s1")).toBeNull();
    expect(await s.get("t1")).toBeNull();
    expect(await s.get("gone")).toBeNull();
  });

  it("does not put an id that is not a Gmail id into a request path", async () => {
    const gmail = fakeGmail({});
    expect(await source(gmail.fetch).get("../../drafts")).toBeNull();
    expect(gmail.requests).toEqual([]);
  });

  it("fails on an API error without echoing the response body", async () => {
    const fetch = (async () => new Response("quota exceeded for test-token", { status: 429 })) as typeof globalThis.fetch;
    await expect(source(fetch).listIds()).rejects.toThrow("Gmail API request failed with status 429");
    await expect(source(fetch).listIds()).rejects.not.toThrow(/test-token/);
  });
});
