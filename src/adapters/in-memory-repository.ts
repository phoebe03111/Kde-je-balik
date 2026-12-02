import type { CollectedMark, Fact, IgnoreEntry, Repository, ReviewDecision } from "../core/types";

export class InMemoryRepository implements Repository {
  private facts = new Map<string, Fact>();
  private collected = new Map<string, string>();
  private decisions = new Map<string, ReviewDecision>();
  private ignored = new Map<string, IgnoreEntry>();

  async saveFact(fact: Fact): Promise<void> {
    this.facts.set(fact.source.messageId, structuredClone(fact));
  }

  async listFacts(): Promise<Fact[]> {
    return structuredClone([...this.facts.values()]);
  }

  async setCollected({ merchantOrderNumber, at }: CollectedMark): Promise<void> {
    if (at === null) this.collected.delete(merchantOrderNumber);
    else this.collected.set(merchantOrderNumber, at);
  }

  async listCollected(): Promise<CollectedMark[]> {
    return [...this.collected].map(([merchantOrderNumber, at]) => ({ merchantOrderNumber, at }));
  }

  async saveDecision(decision: ReviewDecision): Promise<void> {
    this.decisions.set(decision.itemId, structuredClone(decision));
  }

  async listDecisions(): Promise<ReviewDecision[]> {
    return structuredClone([...this.decisions.values()]);
  }

  async addIgnored(entry: IgnoreEntry): Promise<void> {
    this.ignored.set(`${entry.kind}|${entry.value}`, { ...entry });
  }

  async listIgnored(): Promise<IgnoreEntry[]> {
    return [...this.ignored.values()].map((e) => ({ ...e }));
  }
}
