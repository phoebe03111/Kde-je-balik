/** USD per million tokens (input, output), standard API rates. */
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** The most expensive known rate, for a model missing from the table: overestimating is the safe side. */
const FALLBACK_PRICE: [number, number] = [4, 20];

/**
 * What some tokens cost in USD. When several models served the requests (a
 * fallback can switch model), the dearest of them is charged for all tokens.
 */
export function costUsd(models: Iterable<string>, inputTokens: number, outputTokens: number): number {
  let price: [number, number] | null = null;
  for (const model of models) {
    const p = PRICES[model] ?? FALLBACK_PRICE;
    if (!price || p[0] > price[0]) price = p;
  }
  const [input, output] = price ?? FALLBACK_PRICE;
  return (inputTokens * input + outputTokens * output) / 1e6;
}
