# 0004 · Count Demo mode's Q&A limits in Postgres, per hashed visitor per day

Date: 2026-12-03 · Status: accepted · Ticket: 11

## Context

Demo mode is public, and every question costs real money (measured at about $0.07 for a lookup on Sonnet 5.5). The site needs a per-visitor limit and a monthly spend cap. It runs on Vercel, where each request can land on a different serverless instance, so a counter in memory would count per instance and let a visitor through again and again.

## Decision

- **Counted in the Demo database.** A `qa_usage` table (second migration) gets one row per question. Before a question reaches the model, one `insert … select … where` statement checks both limits and records the question with a reserved cost of $0.10. When it finishes, answered or failed, the row is charged the actual cost from the tokens the agent used.
- **One Q&A agent per question.** `askDemo` builds a core with a fresh `AnthropicQaAgent` for each question, so the agent's token counts are that question's alone, even when visitors ask at the same time. The core does not change.
- **A visitor is an HMAC of the day and their IP**, keyed by `VISITOR_HASH_SECRET`. No IP, question or answer is stored, and the same visitor gets a new id every day, so rows cannot be linked across days.
- **Limits:** 10 questions per visitor per Prague day, $5 per Prague month, both set by environment variables. The Anthropic workspace's own spend limit ($10) is the backstop.
- **When a limit is reached**, the search bar is switched off with a message saying which limit and when it comes back. The rest of the page still works.

## Consequences

- The limits hold across instances and restarts, at the cost of one more query before each question.
- Under READ COMMITTED, two questions arriving at the same moment can both pass the check. The reserve keeps the overshoot to about one question; the workspace limit bounds the rest.
- A visitor who changes IP gets a new allowance. That is acceptable for a demo; the monthly cap bounds the total.
- The cap counts standard API rates from a price table in the code (`src/adapters/anthropic-prices.ts`). An unknown model is charged the highest known rate.
