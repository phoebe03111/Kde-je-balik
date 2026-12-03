import type { MailMessage, MailSource } from "../core/types";
import { toMailMessage, type GmailMessage } from "./gmail-message";

const API = "https://gmail.googleapis.com/gmail/v1/users/me";

/**
 * Which mail is worth reading: shopping and shipping words in Czech, Slovak
 * and English, and carrier senders. Everything else (newsletters, chats,
 * receipts for services) is never fetched, so it costs nothing to extract.
 * Gmail matches whole words, so common word forms are listed. A setting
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
].join(" ");

export interface GmailMailSourceOptions {
  /** A current OAuth access token with the `gmail.readonly` scope. */
  accessToken: () => Promise<string>;
  /** How many days back to read: the backfill window. */
  days: number;
  /** Gmail search terms that pick the mail worth reading. */
  filter?: string;
  fetch?: typeof fetch;
}

/**
 * The person's Gmail, read-only, in Personal mode. Lists only mail matching
 * the filter inside the window; Spam and Trash are never read, either when
 * listing or when a Source is opened later.
 */
export class GmailMailSource implements MailSource {
  private readonly fetch: typeof fetch;
  constructor(private readonly options: GmailMailSourceOptions) {
    this.fetch = options.fetch ?? fetch;
  }

  /** The Gmail search this source runs. */
  query(): string {
    return `${this.options.filter ?? DEFAULT_GMAIL_FILTER} newer_than:${this.options.days}d -in:spam -in:trash`;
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

  private async request(path: string, { allowNotFound = false } = {}): Promise<unknown> {
    const response = await this.fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${await this.options.accessToken()}` },
    });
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
