# Part C: Workflow Debugging and System Design Note

This design note analyzes the flaws in the initial v1 assistant workflow and documents the v2 architecture implemented in `backend/src/services/assistantService.js`, `kbService.js`, `toolService.js`, `idempotencyService.js`, `confirmationService.js`, and `llmClient.js`.

---

## 1. Technical Problems in the v1 Workflow

Given v1 flow:
`User → LLM → Search knowledge base → LLM → Task API (if needed) → LLM → Response`

1. **Unconditional 3-hop serial pipeline (high latency and wasted token cost):** Every message runs a knowledge-base search and up to three sequential LLM calls even when only one (or neither) is needed—such as `"Show my high priority tasks"` (pure tool read) or `"What is the weather in Delhi?"` (out of scope).
2. **No retrieval relevance threshold or distraction filtering:** Searching the KB unconditionally passes top-k documents into the second LLM prompt regardless of similarity score. Weak or unrelated hits (for example, matching the generic word `"policy"` on `"What is our refund policy?"`) cause the LLM to synthesize confident-sounding hallucinations from irrelevant documents.
3. **Non-idempotent write execution:** There is no request-level idempotency key or state lock. If a user double-clicks Submit, a client retries after a slow response, or an upstream step retries after a partial timeout, `Task API` executes `POST` twice and creates duplicate tasks.
4. **Unsafe mutations without destructive confirmation or ambiguity checks:** Destructive operations (`delete_task`) and ambiguous references (`"delete the login task"` matching multiple records) are routed straight to `Task API` without resolving exact task IDs or requiring explicit two-step user confirmation.
5. **No timeouts, bounded retries, or failure isolation:** When the LLM or an external API stalls for 8–10 seconds or returns 5xx errors, requests block until socket timeout or crash with unhandled exceptions. Furthermore, blindly retrying a pipeline that contains a write tool risks repeating mutations.
6. **Lack of grounding and observability:** The v1 flow returns plain prose without structured `route`, `evidence` (document IDs + scores), or `toolCalls` telemetry, making it impossible to audit whether answers came from real KB documents/tool results or model hallucination.

---

## 2. Redesigned Agentic Workflow (v2)

In v2, the system validates input, checks pending confirmations and idempotency state first, explicitly classifies intent into `kb | tool | both | none`, runs conditional KB retrieval gated by `RELEVANCE_THRESHOLD`, and executes a bounded tool loop over the shared Part A `taskService` layer.

```mermaid
flowchart TD
    A["POST /api/assistant/chat"] --> B{"Empty input?"}
    B -- Yes --> B1["400 Validation Reply (route: none)"]
    B -- No --> C{"Idempotency-Key present?"}
    C -- "Hit: completed" --> C1["Return cached JSON (replayed: true)"]
    C -- "Hit: in_progress or payload mismatch" --> C2["409 Conflict"]
    C -- Miss --> D{"pendingActionId set?"}
    D -- "confirm=true" --> D1["Consume pendingAction -> delete_task via taskService"]
    D -- "confirm=false" --> D2["Cancel pendingAction -> safe reply"]
    D -- Null --> E["Step 1: Intent Router (kb / tool / both / none)"]
    E -- "none" --> E1["Return honest out-of-scope refusal (route: none)"]
    E -- "kb or both" --> F["Step 2: Section TF-IDF Retrieval + Threshold (0.25) + Margin Filter"]
    F -- "intent=kb and 0 accepted" --> F1["Short-circuit: Cannot verify (route: none)"]
    F -- "accepted > 0 or intent=both" --> G{"Needs tools?"}
    E -- "tool" --> G
    G -- No --> H["Single grounded synthesis LLM call"]
    G -- Yes --> I["Bounded Tool Loop (max 4 steps) via toolService"]
    I -- "delete_task" --> I1["Stage pendingActionId -> return needsConfirmation: true"]
    I -- "read/write tools" --> J["Finalize grounded answer + structured evidence & toolCalls"]
    H --> K["Commit idempotency entry + emit structured telemetry"]
    J --> K
    I1 --> K
```

### Numbered Execution Sequence
1. **Input & Confirmation Gate:** Reject empty inputs (`400`). If `pendingActionId` is present, either atomically consume it and run `delete_task` (`confirm: true`) or cancel it (`confirm: false`) without unnecessary LLM calls.
2. **Idempotency Gate:** Hash `{ message, confirm, pendingActionId }` and check `idempotencyService`. Return the cached JSON immediately on completed replays; return `409 Conflict` if still in flight or reused with different parameters.
3. **Intent Routing (`planRoute`):** A lightweight structured-JSON call classifies the request into `kb`, `tool`, `both`, or `none`. Out-of-scope queries (`none`) exit immediately.
4. **Conditional KB Retrieval:** For `kb` or `both`, retrieve section-level TF-IDF cosine scores, reject any document below `RELEVANCE_THRESHOLD` (`0.25`), and apply relative-margin filtering. Pure `kb` queries with zero accepted documents short-circuit directly to `"cannot verify"` (`route: "none"`).
5. **Bounded Tool Loop & Grounded Synthesis:** For `tool` or `both`, run up to `4` iterations with declared tools (`list_tasks`, `get_task`, `create_task`, `update_task`, `delete_task`) backed by `taskService`. Ambiguous task names return candidate IDs; `delete_task` stages a `pendingActionId` and pauses for explicit confirmation.
6. **Commit & Telemetry:** Persist the final response in the idempotency store and log structured metrics (`requestId`, `route`, `topRetrievalScore`, `toolCalls`, `latencyMs`).

---

## 3. Preventing Duplicate Task Creation via Idempotency Keys & State

When a create-task request is accidentally triggered twice (client double-click, network retry, or proxy replay):

1. **Client key generation:** On user submission, the frontend generates one unique `idempotencyKey` (`idem_<uuid>`) and keeps that same key attached to retries of that submission while disabling the Send button during `isLoading`.
2. **Server state machine (`idempotencyService.js`):**
   - **Absent:** Record `{ fingerprint: sha256(message, confirm, pendingActionId), status: 'in_progress', createdAt }`.
   - **Completed hit:** If the same key arrives again with a matching payload fingerprint, immediately return the stored JSON response with `replayed: true`—zero LLM calls and zero `taskService.createTask` writes execute.
   - **In-flight hit:** If a second concurrent request arrives while the first is still `in_progress`, return `409 Conflict` instead of racing a second write.
   - **Payload mismatch:** Reusing the same key with a different message or confirmation target raises `409 Conflict` to prevent silent corruption.
   - **Transient failure rollback:** If the LLM provider times out (`503`) before completing the turn, the `in_progress` lock is cleared (`abortIdempotentRequest`) so a subsequent safe retry can succeed.

---

## 4. Mitigating Irrelevant Retrieved Documents (1 Relevant Out of 3)

Implemented in `backend/src/services/kbService.js` and `backend/src/services/assistantService.js`:

1. **Absolute relevance threshold (`score >= 0.25`):** Candidates below `0.25` are discarded before prompt assembly. Because out-of-vocabulary query terms remain in the query L2 norm `||q||`, off-topic queries sharing generic words (like `"policy"` in `"refund policy"`) score `<= 0.11` and are dropped completely.
2. **Relative-margin pruning (`score >= max(threshold, topScore * 0.55)`):** Even if a secondary document barely clears `0.25`, it is pruned when a clearly dominant document scores much higher (for example, `0.65` vs `0.26`).
3. **Strict `[EVIDENCE:<id>]` framing:** Accepted excerpts are wrapped with explicit document IDs, titles, and scores, accompanied by the instruction to ignore any excerpt that does not directly answer the question and to cite only used IDs.

---

## 5. Timeouts, Retries, Backoff, Fallbacks, and Write Safety

Implemented in `backend/src/services/llmClient.js`:

- **Hard per-attempt timeouts:** Every `fetch` call to Gemini, OpenAI, or Ollama uses an `AbortController` timer (`LLM_TIMEOUT_MS=8000` by default) so stalled upstream providers never wedge Express worker threads.
- **Bounded retries with exponential backoff & jitter:** Transient failures (`429`, `500`, `502`, `503`, `504`, network errors, or timeouts) are retried up to `LLM_MAX_RETRIES=2` times using `250ms * 2^attempt + random(0..100ms)` backoff.
- **Why retries MUST NOT repeat a write:** Retrying an entire agent turn after a `create_task` or `update_task` succeeded—for example, if the post-tool synthesis LLM call timed out—would re-run the write tool and create duplicate tasks or double-apply mutations. Therefore, `llmClient` retries **only** single stateless inference HTTP calls, while tool executions run deterministically once per model tool call inside `assistantService.js` and request retries are protected by `idempotencyKey`.
- **Degraded fallback:** When retries are exhausted, the backend returns HTTP `503` with a safe JSON payload (`route: "none"`, clear error message, `mutated: false`) so the UI shows an error banner with a safe **Retry** button without crashing. Simulated or real tool errors (`FORCE_TOOL_FAILURE=true`) are passed honestly back to the user with a server-side guardrail preventing fabricated success messages.

---

## 6. Production Logging & Monitoring

To detect hallucinations, poor retrieval, tool failures, and slow requests in production:

| Risk Area | Structured Logs (`assistantService`) | Production Alerts / Dashboards |
| --- | --- | --- |
| **Hallucinations** | `route`, `acceptedEvidenceIds`, `toolCalls`, `answer` length | Alert if `route === "kb"` has empty `evidence`, or if `toolCalls` contain errors while answer omits error keywords; sample 5% of turns for automated faithfulness scoring against cited `[EVIDENCE]` and `toolCalls`. |
| **Poor retrieval** | `topRetrievalScore`, `threshold`, `intendedRoute` vs final `route` | Track p50/p95 `topRetrievalScore` and `"cannot verify"` rate; spikes indicate missing KB coverage or threshold drift. |
| **Tool failures** | `toolCalls[].name`, `toolCalls[].status`, `toolCalls[].error` | Alert on tool error rate > 2% grouped by tool (`create_task`, `delete_task`, etc.) and validation vs runtime failures. |
| **Slow requests** | End-to-end `latencyMs`, `provider`, retry counts | Track p50/p95/p99 latency split by router vs retrieval vs tool execution vs synthesis; alert when p95 > 5s or LLM timeout rate > 1%. |

---

## 7. Production Grounding System Instruction

Used verbatim as `GROUNDING_SYSTEM_INSTRUCTION` in `backend/src/services/assistantService.js`:

> You are the AI Task Assistant for a small software team's task management workspace.
>
> Follow these strict grounding and safety rules on every response:
> 1. Answer team process or policy questions ONLY using the verified `[EVIDENCE:...]` excerpts provided in this system prompt. Never invent policies, timelines, or rules not present in those excerpts. Cite the relevant document ID/title when giving policy guidance.
> 2. State task facts (IDs, titles, descriptions, statuses, priorities, due dates, counts) ONLY from tool call results returned during this turn. Never fabricate tasks, IDs, dates, or execution outcomes.
> 3. When the user asks to view, create, update, or delete tasks, invoke the appropriate tool rather than claiming the action occurred without calling a tool.
> 4. If a tool fails, returns an error, or finds no matching task, report the error or missing task honestly and ask the user for valid input. Never mask a tool failure as success.
> 5. If no retrieved evidence supports a policy question or the request is outside task management, clearly say that you cannot verify it from the workspace knowledge base or tools.
