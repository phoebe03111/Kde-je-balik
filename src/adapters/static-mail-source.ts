import type { MailMessage, MailSource } from "../core/types.js";

/** A fixed list of messages: synthetic fixtures in tests, the Demo-mode corpus later. */
export class StaticMailSource implements MailSource {
  constructor(private readonly messages: MailMessage[]) {}

  async list(): Promise<MailMessage[]> {
    return [...this.messages];
  }
}
