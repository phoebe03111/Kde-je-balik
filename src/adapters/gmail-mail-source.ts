import type { MailMessage, MailSource } from "../core/types";
import { toMailMessage, type GmailMessage } from "./gmail-message";
import { excludeTerms, senderDomain } from "./gmail-senders";

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

/**
 * Which mail is worth reading: shopping and shipping words in Czech, Slovak
 * and English, and carrier senders. Everything else (newsletters, chats,
 * receipts for services) is never fetched, so it costs nothing to extract.
 * Gmail matches whole words, so common word forms are listed. Gmail's
 * Promotions, Social and Forums tabs are left out: the broad words (order,
 * delivery, tracking) otherwise match most marketing mail. A setting
 * (`GMAIL_QUERY`) replaces it when an order email is missed.
 */
export const DEFAULT_GMAIL_FILTER = [
  "{",
  // Czech and Slovak
  "objednávka objednávku objednávky objednávce objednavka objednávková",
  "zásilka zásilku zásilky zásielka zásielku zasilka balík balíček balíku balíka",
  "doručení doručeno doručena doručenie doručená doručujeme vyzvednutí vyzvednout vyzdvihnutie vyzdvihnúť",
  "odesláno odeslána odeslali expedována expedovaná expedice odoslaná",
  '"výdejní místo" "výdejního místa" "výdajné miesto" "sledovací číslo" "číslo zásilky"',
  // English
  "order shipped shipment shipping dispatched delivery delivered tracking parcel package",
  '"out for delivery" "ready for pickup" "order confirmation"',
  // Carriers
  "from:zasilkovna.cz from:packeta.com from:ppl.cz from:dpd.cz from:dpd.com from:balikovna.cz from:cpost.cz",
  "from:gls-czech.com from:gls-group.eu from:posta.sk from:dhl.com from:dhl.cz from:ups.com from:wedo.cz",
  "}",
  "-category:promotions -category:social -category:forums",
].join(" ");

export interface GmailMailSourceOptions {
  /** A current OAuth access token with the `gmail.readonly` scope. */
  accessToken: () => Promise<string>;
  /** How many days back to read: the backfill window. */
  days: number;
  /** Gmail search terms that pick the mail worth reading. */
  filter?: string;
  /** Sender domains left out of the search (`GMAIL_EXCLUDE`), already checked to be plain domains. */
  exclude?: string[];
  fetch?: typeof fetch;
  /** Waits between retries; injected so tests do not sleep. */
  sleep?: (ms: number) => Promise<void>;
}

/** Parallel requests when looking up senders. */
const SENDER_CONCURRENCY = 4;
/**
 * At least this long between the starts of two requests: at most 20 a second,
 * 100 quota units for message reads, well under Gmail's 250 a second per user.
 * Eight unpaced parallel requests hit `rateLimitExceeded` on a real mailbox.
 */
const MIN_REQUEST_INTERVAL_MS = 50;
/** Retries of a request Gmail turned away for rate limits: Retry-After when given, else 1, 2, 4 … 32 s. */
const MAX_RETRIES = 6;

/**
 * The person's Gmail, read-only, in Personal mode. Lists only mail matching
 * the filter inside the window; Spam and Trash are never read, either when
 * listing or when a Source is opened later.
 */
export class GmailMailSource implements MailSource {
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private nextRequestAt = 0;
  constructor(private readonly options: GmailMailSourceOptions) {
    this.fetch = options.fetch ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** The Gmail search this source runs. */
  query(): string {
    const filter = this.options.filter ?? DEFAULT_GMAIL_FILTER;
    const excluded = excludeTerms(this.options.exclude ?? []);
    return [filter, `newer_than:${this.options.days}d -in:spam -in:trash`, excluded].filter(Boolean).join(" ");
  }

  /** The same source over another window, e.g. only the days since the last mailbox check. */
  withDays(days: number): GmailMailSource {
    return new GmailMailSource({ ...this.options, days });
  }

  /** The same source with other sender domains left out, e.g. none, to compare counts. */
  withExclude(exclude: string[]): GmailMailSource {
    return new GmailMailSource({ ...this.options, exclude });
  }

  /**
   * The sender domain of each email, in order (null where there is no usable
   * address). Fetches only the From header, and keeps only its domain.
   */
  async senderDomains(ids: string[]): Promise<(string | null)[]> {
    const domains: (string | null)[] = new Array(ids.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const i = next++;
        const id = ids[i]!;
        if (!/^[0-9a-zA-Z]+$/.test(id)) continue;
        const message = (await this.request(`/messages/${id}?format=metadata&metadataHeaders=From`, {
          allowNotFound: true,
        })) as { payload?: { headers?: { name: string; value: string }[] } } | null;
        const from = message?.payload?.headers?.find((h) => h.name.toLowerCase() === "from")?.value;
        domains[i] = from ? senderDomain(from) : null;
      }
    };
    await Promise.all(Array.from({ length: Math.min(SENDER_CONCURRENCY, ids.length) }, worker));
    return domains;
  }

  async listIds(): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({ q: this.query(), maxResults: "500" });
      if (pageToken) params.set("pageToken", pageToken);
      const page = (await this.request(`/messages?${params}`)) as {
        messages?: { id: string }[];
        nextPageToken?: string;
      };
      ids.push(...(page.messages ?? []).map((m) => m.id));
      pageToken = page.nextPageToken;
    } while (pageToken);
    // Gmail lists newest first; ingest reads oldest first, as mail arrived.
    return ids.reverse();
  }

  async get(id: string): Promise<MailMessage | null> {
    if (!/^[0-9a-zA-Z]+$/.test(id)) return null;
    const message = (await this.request(`/messages/${id}?format=full`, { allowNotFound: true })) as
      | (GmailMessage & { labelIds?: string[] })
      | null;
    if (!message || message.labelIds?.some((l) => l === "SPAM" || l === "TRASH")) return null;
    return toMailMessage(message);
  }

  /** Waits for this request's turn, so requests start at most every MIN_REQUEST_INTERVAL_MS. */
  private async pace(): Promise<void> {
    const now = Date.now();
    const start = Math.max(now, this.nextRequestAt);
    this.nextRequestAt = start + MIN_REQUEST_INTERVAL_MS;
    if (start > now) await this.sleep(start - now);
  }

  private async request(path: string, { allowNotFound = false } = {}): Promise<unknown> {
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      await this.pace();
      response = await this.fetch(`${API}${path}`, {
        headers: { Authorization: `Bearer ${await this.options.accessToken()}` },
      });
      // 429, or 403 for a per-user rate limit: wait and try again.
      if ((response.status !== 429 && response.status !== 403) || attempt >= MAX_RETRIES) break;
      await response.body?.cancel();
      const retryAfter = Number(response.headers.get("retry-after"));
      await this.sleep(retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt);
    }
    if (allowNotFound && response.status === 404) return null;
    if (!response.ok) {
      // The status only: a Gmail error body can quote the request.
      throw new Error(`Gmail API request failed with status ${response.status}`);
    }
    return response.json();
  }
}

/** Opens the original email in Gmail's web app. */
export function gmailUrl(messageId: string): string {
  return `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(messageId)}`;
}
