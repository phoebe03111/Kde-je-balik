import { describe, expect, it } from "vitest";
import { htmlToText, MAX_BODY_CHARS, toMailMessage, type GmailMessage, type GmailPart } from "../src/adapters/gmail-message";

const b64 = (text: string, encoding: BufferEncoding = "utf8") => Buffer.from(text, encoding).toString("base64url");

function message(payload: GmailPart): GmailMessage {
  return {
    id: "18c0ffee",
    internalDate: String(Date.parse("2026-11-20T10:15:00Z")),
    payload: {
      ...payload,
      headers: [
        { name: "From", value: "Obchod Synthetic <info@obchod.example>" },
        { name: "Subject", value: "Potvrzení objednávky SY-1001" },
        ...(payload.headers ?? []),
      ],
    },
  };
}

describe("Gmail message to MailMessage", () => {
  it("reads sender, subject, received time and the text/plain part", () => {
    const m = toMailMessage(
      message({
        mimeType: "multipart/alternative",
        parts: [
          { mimeType: "text/plain", body: { data: b64("Děkujeme za objednávku SY-1001.") } },
          { mimeType: "text/html", body: { data: b64("<p>HTML version</p>") } },
        ],
      }),
    );
    expect(m).toEqual({
      id: "18c0ffee",
      from: "Obchod Synthetic <info@obchod.example>",
      subject: "Potvrzení objednávky SY-1001",
      receivedAt: "2026-11-20T10:15:00.000Z",
      body: "Děkujeme za objednávku SY-1001.",
    });
  });

  it("converts HTML when there is no text/plain part, inside nested multiparts", () => {
    const html = `<html><head><style>p{color:red}</style></head><body>
      <p>Zásilka <b>Z 482 193 7605</b> je na cestě.</p>
      <img src="https://tracker.example/pixel.gif">
      <img alt="Sledovací číslo: 13965500311001" src="https://cdn.example/n.png">
      <a href="https://login.example/?token=secret">Sledovat zásilku</a>
      <table><tr><td>Doručení</td><td>25.&nbsp;11.</td></tr></table>
    </body></html>`;
    const m = toMailMessage(
      message({
        mimeType: "multipart/mixed",
        parts: [{ mimeType: "multipart/related", parts: [{ mimeType: "text/html", body: { data: b64(html) } }] }],
      }),
    );
    expect(m.body).toContain("Zásilka Z 482 193 7605 je na cestě.");
    expect(m.body).toContain("[obrázek: Sledovací číslo: 13965500311001]");
    expect(m.body).toContain("Sledovat zásilku");
    expect(m.body).toContain("Doručení 25. 11.");
    // Link targets, styles and images without alt text are gone.
    expect(m.body).not.toContain("token=secret");
    expect(m.body).not.toContain("pixel.gif");
    expect(m.body).not.toContain("color:red");
  });

  it("decodes a part in the charset its Content-Type names", () => {
    const latin2 = Buffer.from([0x5a, 0xe1, 0x73, 0x69, 0x6c, 0x6b, 0x61]); // "Zásilka" in ISO-8859-2
    const m = toMailMessage(
      message({
        mimeType: "text/plain",
        headers: [{ name: "Content-Type", value: 'text/plain; charset="iso-8859-2"' }],
        body: { data: latin2.toString("base64url") },
      }),
    );
    expect(m.body).toBe("Zásilka");
  });

  it("ignores attachments, even text ones", () => {
    const m = toMailMessage(
      message({
        mimeType: "multipart/mixed",
        parts: [
          {
            mimeType: "text/plain",
            headers: [{ name: "Content-Disposition", value: 'attachment; filename="faktura.txt"' }],
            body: { data: b64("Faktura") },
          },
          { mimeType: "text/html", body: { data: b64("<p>Objednávka přijata</p>") } },
        ],
      }),
    );
    expect(m.body).toBe("Objednávka přijata");
  });

  it("cuts a very long body", () => {
    const m = toMailMessage(message({ mimeType: "text/plain", body: { data: b64("a".repeat(MAX_BODY_CHARS + 500)) } }));
    expect(m.body.length).toBeLessThan(MAX_BODY_CHARS + 20);
    expect(m.body.endsWith("[…zkráceno]")).toBe(true);
  });

  it("decodes numeric and named entities", () => {
    expect(htmlToText("Ko&#353;&iacute;k &amp; &#x10D;aj")).toBe("Košík & čaj");
    expect(htmlToText("&Scaron;ampon &ndash; z&aacute;silka &bdquo;ok&ldquo; &uring;")).toBe("Šampon – zásilka „ok“ ů");
    expect(htmlToText("&unknownentity;")).toBe("&unknownentity;");
  });
});
