import type { CollectedMark, Fact, Repository } from "../core/types";

export class InMemoryRepository implements Repository {
  private facts = new Map<string, Fact>();
  private collected = new Map<string, string>();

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
}
