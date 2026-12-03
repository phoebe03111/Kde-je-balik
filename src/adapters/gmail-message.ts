import type { MailMessage } from "../core/types";

/** The parts of a Gmail API message resource (`format=full`) this adapter reads. */
export interface GmailMessage {
  id: string;
  internalDate: string;
  payload: GmailPart;
}

export interface GmailPart {
  mimeType: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number };
  parts?: GmailPart[];
}

/**
 * Longest body sent on to extraction. Order and shipping facts sit near the
 * top; a long marketing tail only costs tokens.
 */
export const MAX_BODY_CHARS = 20_000;

/**
 * A Gmail message as the core's text-only `MailMessage`. Prefers the
 * `text/plain` part; with none, converts `text/html` to text. Pure string
 * work: nothing in the email (images, tracking pixels, links) is ever fetched.
 * Attachments are ignored.
 */
export function toMailMessage(message: GmailMessage): MailMessage {
  const header = (name: string) =>
    message.payload.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
  const plain = findPart(message.payload, "text/plain");
  const html = plain ? null : findPart(message.payload, "text/html");
  const text = plain ? decodePart(plain) : html ? htmlToText(decodePart(html)) : "";
  const body = tidy(text);
  return {
    id: message.id,
    from: header("From"),
    subject: header("Subject"),
    receivedAt: new Date(Number(message.internalDate)).toISOString(),
    body: body.length > MAX_BODY_CHARS ? `${body.slice(0, MAX_BODY_CHARS)}\n[…zkráceno]` : body,
  };
}

/** The first inline part of this type, depth first, skipping attachments. */
function findPart(part: GmailPart, mimeType: string): GmailPart | null {
  const disposition = part.headers?.find((h) => h.name.toLowerCase() === "content-disposition")?.value ?? "";
  if (/^\s*attachment/i.test(disposition)) return null;
  if (part.mimeType.toLowerCase() === mimeType && part.body?.data) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return null;
}

/** Gmail gives a part's bytes base64url-encoded, in the charset its Content-Type names. */
function decodePart(part: GmailPart): string {
  const bytes = Buffer.from(part.body!.data!, "base64url");
  const contentType = part.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value ?? "";
  const charset = /charset="?([\w-]+)"?/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

const BLOCK_END = /<\/(p|div|tr|li|h[1-6]|table|section|header|footer|blockquote)\s*>/gi;

/**
 * HTML to plain text. Keeps image alt text (as `[obrázek: …]`, which the
 * extraction prompt treats as written text) and link text; drops link targets,
 * styles, scripts and every other tag.
 */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<img\b[^>]*>/gi, (tag) => {
        const alt = /\balt\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
        const text = (alt?.[2] ?? alt?.[3] ?? "").trim();
        return text ? ` [obrázek: ${text}] ` : "";
      })
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(BLOCK_END, "\n")
      .replace(/<\/t[dh]\s*>/gi, " ")
      .replace(/<[^>]+>/g, ""),
  );
}

/** Named entities seen in Czech, Slovak and English shop mail; others are left as written. */
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "",
  ndash: "–", mdash: "—", hellip: "…", bull: "•", middot: "·", times: "×", deg: "°", euro: "€",
  copy: "©", reg: "®", trade: "™", laquo: "«", raquo: "»",
  bdquo: "„", ldquo: "“", rdquo: "”", sbquo: "‚", lsquo: "‘", rsquo: "’",
  ...accented("acute", "aeiouyAEIOUYlrLRcnszCNSZ", "áéíóúýÁÉÍÓÚÝĺŕĹŔćńśźĆŃŚŹ"),
  ...accented("caron", "cdenrstzlCDENRSTZL", "čďěňřšťžľČĎĚŇŘŠŤŽĽ"),
  ...accented("uml", "aeouAEOU", "äëöüÄËÖÜ"),
  ...accented("circ", "aeiouAEIOU", "âêîôûÂÊÎÔÛ"),
  ...accented("ring", "uUaA", "ůŮåÅ"),
};

function accented(suffix: string, letters: string, chars: string): Record<string, string> {
  return Object.fromEntries([...letters].map((l, i) => [l + suffix, [...chars][i]!]));
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code] ?? NAMED[code.toLowerCase()] ?? whole;
  });
}

/** Trailing spaces off, runs of blank lines down to one. */
function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
