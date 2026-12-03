import { describe, expect, it } from "vitest";
import { DEFAULT_GMAIL_FILTER, GmailMailSource } from "../src/adapters/gmail-mail-source";
import { NO_DOMAIN, parseExcludedDomains, senderDomain, topDomains } from "../src/adapters/gmail-senders";
import { personalDeps } from "../lib/personal-deps";

const noFetch = (async () => {
  throw new Error("no network in tests");
}) as typeof fetch;
const source = (options: { filter?: string; exclude?: string[] }) =>
  new GmailMailSource({ accessToken: async () => "t", days: 90, fetch: noFetch, ...options });

describe("Gmail search query", () => {
  it("leaves out Promotions, Social and Forums in the built-in filter, with Spam and Trash", () => {
    const q = source({}).query();
    expect(q.startsWith(DEFAULT_GMAIL_FILTER)).toBe(true);
    expect(q).toContain("-category:promotions -category:social -category:forums");
    expect(q).toContain("newer_than:90d -in:spam -in:trash");
    expect(q).not.toContain("-from:");
  });

  it("appends one -from: per excluded domain to the built-in filter", () => {
    const q = source({ exclude: ["newsletter.example.cz", "shop.example.com"] }).query();
    expect(q.endsWith("-in:spam -in:trash -from:newsletter.example.cz -from:shop.example.com")).toBe(true);
  });

  it("appends the exclusions to a custom GMAIL_QUERY too, which replaces the built-in filter", () => {
    expect(source({ filter: "{objednávka zásilka}", exclude: ["news.example.cz"] }).query()).toBe(
      "{objednávka zásilka} newer_than:90d -in:spam -in:trash -from:news.example.cz",
    );
    expect(source({ filter: "{objednávka}" }).query()).toBe("{objednávka} newer_than:90d -in:spam -in:trash");
  });

  it("can drop the exclusions to compare counts", () => {
    const s = source({ exclude: ["news.example.cz"] });
    expect(s.withExclude([]).query()).toBe(source({}).query());
  });
});

describe("GMAIL_EXCLUDE", () => {
  it("reads comma-separated domains, trimmed, lowercase, without duplicates or a leading @", () => {
    expect(parseExcludedDomains(" Newsletter.Example.cz, @shop.example.com,,shop.example.com ")).toEqual([
      "newsletter.example.cz",
      "shop.example.com",
    ]);
    expect(parseExcludedDomains(undefined)).toEqual([]);
    expect(parseExcludedDomains("")).toEqual([]);
  });

  it("refuses anything that is not a plain domain, so it cannot add search operators", () => {
    expect(() => parseExcludedDomains("shop.example.com OR from:bank.cz")).toThrow(/not a domain/);
    expect(() => parseExcludedDomains("a@shop.example.com")).toThrow(/not a domain/);
    expect(() => parseExcludedDomains("{x}")).toThrow(/not a domain/);
  });

  it("is checked when Personal mode is set up", () => {
    expect(() =>
      personalDeps({
        PERSONAL_DATABASE_URL: "postgres://personal",
        GMAIL_TOKEN_FILE: "/nonexistent",
        GMAIL_EXCLUDE: "bad domain",
      }),
    ).toThrow(/GMAIL_EXCLUDE holds something that is not a domain: bad domain/);
  });
});

describe("sender domain", () => {
  it("takes the domain from a display-name address or a bare one, lowercase", () => {
    expect(senderDomain("Obchod Synthetic <Info@Obchod.Example.CZ>")).toBe("obchod.example.cz");
    expect(senderDomain("info@obchod.example.cz")).toBe("obchod.example.cz");
    expect(senderDomain('"Doe, Jane" <jane@mail.example.com>')).toBe("mail.example.com");
  });

  it("keeps subdomains apart from their parent", () => {
    expect(senderDomain("news@news.shop.example.cz")).toBe("news.shop.example.cz");
    expect(senderDomain("orders@shop.example.cz")).toBe("shop.example.cz");
  });

  it("returns null for malformed input", () => {
    for (const bad of ["", "Obchod Synthetic", "@example.cz", "a@", "a@localhost", "a@exa mple.cz", "<>", "a@-bad-.cz"]) {
      expect(senderDomain(bad)).toBeNull();
    }
  });
});

describe("top sender domains", () => {
  it("ranks by count, then name, and counts the rest as others", () => {
    const domains = [
      ...Array(20).fill("a.example"),
      ...Array.from({ length: 16 }, (_, i) => Array(16 - i).fill(`d${String(i).padStart(2, "0")}.example`)).flat(),
      null,
    ];
    const { top, others } = topDomains(domains);
    expect(top).toHaveLength(15);
    expect(top[0]).toEqual({ domain: "a.example", count: 20 });
    expect(top[1]).toEqual({ domain: "d00.example", count: 16 });
    expect(top[14]).toEqual({ domain: "d13.example", count: 3 });
    // Left: d14 (2), d15 (1) and one sender with no domain.
    expect(others).toBe(4);
    expect(top.reduce((s, d) => s + d.count, 0) + others).toBe(domains.length);
  });

  it("lists senders without a usable address under one label", () => {
    expect(topDomains([null, null, "a.example"]).top).toEqual([
      { domain: NO_DOMAIN, count: 2 },
      { domain: "a.example", count: 1 },
    ]);
  });

  it("has no others when there are 15 domains or fewer", () => {
    expect(topDomains(["a.example", "b.example"])).toEqual({
      top: [
        { domain: "a.example", count: 1 },
        { domain: "b.example", count: 1 },
      ],
      others: 0,
    });
  });
});
