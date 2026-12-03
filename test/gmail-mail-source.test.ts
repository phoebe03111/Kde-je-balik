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
  new GmailMailSource({
    accessToken: async () => "test-token",
    days: 90,
    filter: "{order zásilka}",
    fetch,
    sleep: async () => {},
  });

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

describe("Gmail sender lookup for the dry run", () => {
  it("asks for the From header only and keeps only each sender's domain", async () => {
    const urls: URL[] = [];
    const fetch = (async (input: string | URL) => {
      const url = new URL(String(input));
      urls.push(url);
      const id = url.pathname.split("/").at(-1)!;
      const from = { m1: "Obchod <Info@Shop.Example.cz>", m2: "news@news.example.com", m3: "no address" }[id];
      return new Response(JSON.stringify({ id, payload: { headers: [{ name: "From", value: from }] } }));
    }) as typeof globalThis.fetch;
    const s = new GmailMailSource({ accessToken: async () => "t", days: 90, fetch });

    expect(await s.senderDomains(["m1", "m2", "m3", "../x"])).toEqual(["shop.example.cz", "news.example.com", null, null]);
    expect(urls).toHaveLength(3);
    for (const url of urls) {
      expect(url.searchParams.get("format")).toBe("metadata");
      expect(url.searchParams.getAll("metadataHeaders")).toEqual(["From"]);
    }
  });

  it("waits and retries when Gmail rate-limits a request", async () => {
    const statuses = [429, 403, 200];
    const waits: number[] = [];
    const fetch = (async () =>
      statuses.length > 1
        ? new Response("rate limited", { status: statuses.shift()! })
        : new Response(JSON.stringify({ messages: [{ id: "a1" }] }))) as typeof globalThis.fetch;
    const s = new GmailMailSource({ accessToken: async () => "t", days: 90, fetch, sleep: async (ms) => void waits.push(ms) });

    expect(await s.listIds()).toEqual(["a1"]);
    expect(waits.filter((ms) => ms >= 1000)).toEqual([1000, 2000]);
  });

  it("waits as long as Retry-After says when Gmail gives it", async () => {
    let calls = 0;
    const waits: number[] = [];
    const fetch = (async () =>
      calls++ === 0
        ? new Response("rate limited", { status: 429, headers: { "Retry-After": "7" } })
        : new Response(JSON.stringify({ messages: [] }))) as typeof globalThis.fetch;
    const s = new GmailMailSource({ accessToken: async () => "t", days: 90, fetch, sleep: async (ms) => void waits.push(ms) });
    await s.listIds();
    expect(waits.filter((ms) => ms >= 1000)).toEqual([7000]);
  });

  it("spaces requests out instead of sending them all at once", async () => {
    const waits: number[] = [];
    const fetch = (async () =>
      new Response(JSON.stringify({ payload: { headers: [{ name: "From", value: "a@shop.example.cz" }] } }))) as typeof globalThis.fetch;
    const s = new GmailMailSource({ accessToken: async () => "t", days: 90, fetch, sleep: async (ms) => void waits.push(ms) });
    await s.senderDomains(["m1", "m2", "m3", "m4", "m5"]);
    // The first request goes at once; the other four each wait for their turn.
    expect(waits.filter((ms) => ms > 0 && ms <= 50 * 5)).toHaveLength(4);
  });

  it("gives up after six retries", async () => {
    const fetch = (async () => new Response("rate limited", { status: 429 })) as typeof globalThis.fetch;
    const s = new GmailMailSource({ accessToken: async () => "t", days: 90, fetch, sleep: async () => {} });
    await expect(s.listIds()).rejects.toThrow("Gmail API request failed with status 429");
  });
});
