/**
 * Sender domains, for choosing what Personal mode's Gmail search leaves out.
 * Only domains are kept: never a display name or a full address.
 */

const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * The domain of a `From` header value (`Name <a@shop.example.cz>` or
 * `a@shop.example.cz`), lowercase; null when it holds no usable address.
 * Subdomains are kept as written, so `news.shop.cz` and `shop.cz` stay apart.
 */
export function senderDomain(from: string): string | null {
  const address = /<([^<>]*)>\s*$/.exec(from)?.[1] ?? from;
  const at = address.lastIndexOf("@");
  if (at < 1) return null;
  const domain = address
    .slice(at + 1)
    .trim()
    .replace(/\.$/, "")
    .toLowerCase();
  return DOMAIN.test(domain) ? domain : null;
}

/**
 * `GMAIL_EXCLUDE`: comma-separated sender domains to leave out of the search.
 * Anything that is not a plain domain is refused, so the setting cannot add
 * other Gmail search operators.
 */
export function parseExcludedDomains(value: string | undefined): string[] {
  const domains = (value ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  const bad = domains.filter((d) => !DOMAIN.test(d));
  if (bad.length > 0) throw new Error(`GMAIL_EXCLUDE holds something that is not a domain: ${bad.join(", ")}`);
  return [...new Set(domains)];
}

/** The search terms that leave the given sender domains out. */
export function excludeTerms(domains: string[]): string {
  return domains.map((d) => `-from:${d}`).join(" ");
}

/** A sender that has no usable address, counted under this label. */
export const NO_DOMAIN = "(no domain)";

export interface DomainTally {
  top: { domain: string; count: number }[];
  /** How many emails came from domains below the top ones. */
  others: number;
}

/** The domains with most emails, most first (ties by name), and the count of everything else. */
export function topDomains(domains: (string | null)[], limit = 15): DomainTally {
  const counts = new Map<string, number>();
  for (const d of domains) counts.set(d ?? NO_DOMAIN, (counts.get(d ?? NO_DOMAIN) ?? 0) + 1);
  const ranked = [...counts]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
  const top = ranked.slice(0, limit);
  return { top, others: ranked.slice(limit).reduce((sum, d) => sum + d.count, 0) };
}
