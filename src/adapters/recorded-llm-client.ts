import { ExtractionSchema, type Extraction } from "../core/extraction.js";
import type { LlmClient, MailMessage } from "../core/types.js";

/**
 * Replays recorded extractions keyed by message id, so tests are fast,
 * free and deterministic. Each recording is checked against the same schema
 * the live client uses.
 */
export class RecordedLlmClient implements LlmClient {
  constructor(private readonly recordings: Map<string, unknown>) {}

  async extract(message: MailMessage): Promise<Extraction> {
    const recording = this.recordings.get(message.id);
    if (recording === undefined) {
      throw new Error(`No recorded extraction for message "${message.id}"`);
    }
    return ExtractionSchema.parse(recording);
  }
}
