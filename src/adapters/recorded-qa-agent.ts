import { AnswerDraftSchema, type QaAgent, type QaRequest, type QaResult, type QaToolCall } from "../core/index.js";

/** What a live Q&A run did for one question: the tools it called and the answer it gave. */
export interface QaRecording {
  question: string;
  toolCalls: QaToolCall[];
  answer: unknown;
}

/**
 * Replays recorded Q&A runs keyed by question, so tests are fast, free and
 * deterministic. The recorded tool calls are run against the tools the core
 * offers now, so a renamed tool or a changed input schema fails the test.
 */
export class RecordedQaAgent implements QaAgent {
  private readonly byQuestion: Map<string, QaRecording>;

  constructor(recordings: QaRecording[]) {
    this.byQuestion = new Map(recordings.map((r) => [r.question, r]));
  }

  async answer({ question, tools }: QaRequest): Promise<QaResult> {
    const recording = this.byQuestion.get(question);
    if (!recording) throw new Error(`No recorded Q&A run for question "${question}"`);
    for (const call of recording.toolCalls) {
      const tool = tools.find((t) => t.name === call.name);
      if (!tool) throw new Error(`Recorded call to a tool the core does not offer: ${call.name}`);
      await tool.run(call.input);
    }
    return { draft: AnswerDraftSchema.parse(recording.answer), toolCalls: recording.toolCalls };
  }
}
