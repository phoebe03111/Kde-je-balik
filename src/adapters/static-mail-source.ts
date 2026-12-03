import type { MailMessage, MailSource } from "../core/types";

/** A fixed list of messages: synthetic fixtures in tests and in Demo mode. */
export class StaticMailSource implements MailSource {
  constructor(private readonly messages: MailMessage[]) {}

  async listIds(): Promise<string[]> {
    return this.messages.map((m) => m.id);
  }

  async get(id: string): Promise<MailMessage | null> {
    return this.messages.find((m) => m.id === id) ?? null;
  }
}
