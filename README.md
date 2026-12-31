# TaskFlow AI — Full Stack + Agentic AI Task Management System

A unified full-stack task management application combining an **Express + in-memory REST API** (`backend/`), a **React + Vite dashboard** (`frontend/`), and an **Agentic AI Task Assistant** grounded in a local team knowledge base and wired strictly through the shared task service layer.

---

## Architecture Overview

```
cleanomatics-task-assistant/
├── backend/
│   ├── knowledge-base/          # 6 local Markdown policy documents
│   ├── scripts/evaluate.js      # Automated 8-case pass/fail evaluator
│   ├── tests/                   # Node test runner suites (Part A + Part B)
│   └── src/
│       ├── config/env.js        # Environment configuration
│       ├── docs/openapi.js      # OpenAPI 3.0 spec + Swagger UI
│       ├── middleware/          # Centralized error handler & 404 handler
│       ├── routes/              # /api/tasks, /api/assistant, /api/health
│       ├── controllers/         # Thin HTTP handlers
│       └── services/
│           ├── taskService.js           # Single source of truth (in-memory store + validation)
│           ├── kbService.js             # Section-level TF-IDF cosine retriever
│           ├── toolService.js           # 5 assistant tools calling taskService
│           ├── confirmationService.js   # Two-step destructive action store
│           ├── idempotencyService.js    # Key + payload hash duplicate protection
│           ├── llmClient.js             # Gemini / OpenAI / Ollama client (timeout + backoff)
│           ├── deterministicProvider.js # Offline test/eval adapter
│           └── assistantService.js      # Router -> Retriever -> Bounded Tool Loop
├── frontend/
│   └── src/
│       ├── api/                 # Dedicated HTTP + SSE client layer
│       ├── hooks/               # Debounced search hook
│       ├── styles/              # Light & dark theme tokens + responsive CSS
│       └── components/          # Header, FilterBar, TaskCard, TaskForm, Modals, AssistantPanel
├── docs/
│   ├── design-note.md           # Part C workflow analysis & system design
│   ├── sample-requests.md       # Captured requests & real responses for all 8 cases
│   └── postman-collection.json  # Ready-to-import Postman collection
└── .env.example
```

---

## Setup & Run Instructions (Clean Machine)

### Prerequisites
- **Node.js** `>= 20` (tested on Node `v24.10.0`)
- **npm** `>= 10`

### 1. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root (or `backend/.env`) and add your chosen LLM provider key:

```bash
cp .env.example .env
```

Supported providers via `LLM_PROVIDER`:

| Provider | `LLM_PROVIDER` | Required Env Vars | Default Model |
| --- | --- | --- | --- |
| **Google Gemini** | `gemini` | `GEMINI_API_KEY` | `gemini-2.5-flash` |
| **OpenAI / Compatible** | `openai` | `OPENAI_API_KEY`, optional `OPENAI_BASE_URL` | `gpt-4o-mini` |
| **Local Ollama** | `ollama` | `OLLAMA_BASE_URL=http://localhost:11434` | `llama3.2` |
| **Auto-select** | `auto` | Picks `gemini` -> `openai` -> `ollama` based on keys present | — |
| **Offline deterministic** | `deterministic` | None (uses real KB retrieval & real `taskService` tools without external LLM calls) | — |

> Never commit `.env` or real API keys. `.gitignore` excludes all `.env` files.

### 2. Install & Start Backend
```bash
cd backend
npm install
npm start
```
The API server starts on `http://localhost:4000` (Swagger UI at `http://localhost:4000/api/docs`).

### 3. Install & Start Frontend
In a second terminal:
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Running Automated Tests & Evaluation

Run all unit/integration tests (Part A REST CRUD, validation, KB threshold, all 8 Part B scenarios, edge cases, timeout, and idempotency):
```bash
npm --prefix backend test
```

Run the standalone 8-case evaluation script (prints PASS/FAIL):
```bash
npm --prefix backend run eval
```
*(Pass `--live` to force evaluation against your configured `.env` LLM provider instead of the deterministic offline adapter.)*

---

## How Knowledge-Base Retrieval Works

- **Corpus (`backend/knowledge-base/`):** Six Markdown policy documents covering priority definitions (`kb-01`), status lifecycle (`kb-02`), due dates and overdue rules (`kb-03`), deletion policy (`kb-04`), writing good task titles (`kb-05`), and assistant scope (`kb-06`).
- **Chunking & Indexing (`kbService.js`):** Each document is chunked by `## ` subsections while retaining parent document metadata. Tokens are stopword-filtered, suffix-normalized, weighted with sublinear TF `(1 + ln(tf))` (with `2.0x` boost on section titles) and smooth IDF `ln((N + 1) / (df + 1)) + 1`, then L2-normalized.
- **Why TF-IDF Cosine over external embeddings?** Zero external API dependency (never fails offline or adds latency/key setup on a clean machine), completely deterministic scores, fast `<1ms` retrieval on small team corpora, and transparent numerical calibration.
- **Out-of-vocabulary query penalty:** Out-of-vocabulary query terms (e.g. `"refund"`, `"weather"`, `"delhi"`) remain in the query vector norm `||q||` with maximum IDF, preventing generic overlapping words like `"policy"` from inflating unrelated queries.
- **Distraction / Noise Pruning:** Only documents scoring `>= RELEVANCE_THRESHOLD` (`0.25`) AND `>= max(0.25, 0.55 * topScore)` are forwarded to the LLM inside `[EVIDENCE:<id>]` blocks.

### Relevance Threshold Calibration (`RELEVANCE_THRESHOLD=0.25`)

Measured directly from `scoreAllDocuments()` in `backend/src/services/kbService.js`:

| Query | Top Matched Document | Top Score | #2 Score | Accepted at `0.25`? |
| --- | --- | --- | --- | --- |
| `"What is the difference between medium and high priority?"` | `kb-01-priority-definitions` | `0.4975` | `0.1870` | Yes (`kb-01` only) |
| `"What does medium priority mean here?"` | `kb-01-priority-definitions` | `0.3807` | `0.2358` | Yes (`kb-01` only) |
| `"priority for login bug"` | `kb-01-priority-definitions` | `0.4018` | `0.0896` | Yes (`kb-01` only) |
| `"What is our deletion policy?"` | `kb-04-deletion-policy` | `0.6460` | `0.1477` | Yes (`kb-04` only) |
| `"How should I write a good task title?"` | `kb-05-writing-good-task-titles` | `0.7412` | `0.1072` | Yes (`kb-05` only) |
| `"What is the due date and overdue policy?"` | `kb-03-due-dates-and-overdue-policy` | `0.7931` | `0.0981` | Yes (`kb-03` only) |
| `"What is the status lifecycle?"` | `kb-02-status-lifecycle` | `0.6921` | `0.0799` | Yes (`kb-02` only) |
| `"What is our refund policy?"` | `kb-04-deletion-policy` | **`0.1100`** | `0.1050` | **No (Rejected)** |
| `"What is the weather in Delhi?"` | — | **`0.0000`** | `0.0000` | **No (Rejected)** |

Because all legitimate policy queries score `>= 0.3807` while even tricky out-of-scope queries sharing `"policy"` score `<= 0.1100`, **`0.25`** sits cleanly in the middle of the `[0.11, 0.38]` margin.

---

## API & Design Documentation

- **Swagger UI:** `http://localhost:4000/api/docs`
- **OpenAPI JSON:** `http://localhost:4000/api/openapi.json`
- **Postman Collection:** [docs/postman-collection.json](docs/postman-collection.json)
- **Part C Design Note:** [docs/design-note.md](docs/design-note.md)
- **Captured Test Case Samples:** [docs/sample-requests.md](docs/sample-requests.md)

---

## Implemented Bonus Features

- Debounced search (`300ms`), status & priority filters, sorting (`createdAt`, `priority`, `dueDate`), and pagination on the task board.
- Light / Dark mode persisted in `localStorage`.
- Interactive Swagger UI + OpenAPI 3.0 spec + Postman collection.
- Server-Sent Events streaming endpoint (`POST /api/assistant/chat/stream`) with toggle in the Assistant UI.
- Automated `node:test` suites (`backend/tests/`) and standalone 8-case pass/fail evaluator (`backend/scripts/evaluate.js`).

---

## Assumptions and Trade-offs

- **In-memory persistence only:** As required, tasks, pending deletion confirmations (`10m` TTL), and idempotency records (`1h` TTL) live strictly in memory and reset to the 6 seeded tasks on server restart.
- **Sequential integer string IDs (`"1"`, `"2"`, ...):** Chosen over UUIDs so human commands like `"Delete task 3"` and `"Delete task 9999"` work naturally in chat while remaining valid string identifiers in the REST API.
- **TF-IDF section cosine vs vector embeddings:** TF-IDF requires zero external embedding API keys and runs deterministically offline, trading away deep semantic synonym matching (e.g., `"urgent"` vs `"immediate"` unless phrased near domain terms) for reliability and zero cold-start failures.
- **Single-turn assistant requests:** The `POST /api/assistant/chat` contract takes one user message plus optional `confirm` and `pendingActionId` per request rather than maintaining unbounded server-side chat sessions, keeping state focused on pending confirmations and idempotency.
- **Screenshots / demo:** Verified screenshots are included in `docs/screenshots/`:
  - Light mode dashboard + assistant confirmation prompt: [docs/screenshots/light-dashboard-assistant.png](docs/screenshots/light-dashboard-assistant.png)
  - Dark mode dashboard + completed tool actions: [docs/screenshots/dashboard-assistant.png](docs/screenshots/dashboard-assistant.png)
  - Swagger / OpenAPI documentation: [docs/screenshots/swagger-api-docs.png](docs/screenshots/swagger-api-docs.png)
