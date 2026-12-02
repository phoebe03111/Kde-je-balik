import type { Fact, Repository } from "../core/types.js";

export class InMemoryRepository implements Repository {
  private facts = new Map<string, Fact>();

  async saveFact(fact: Fact): Promise<void> {
    this.facts.set(fact.source.messageId, structuredClone(fact));
  }

  async listFacts(): Promise<Fact[]> {
    return structuredClone([...this.facts.values()]);
  }
}
