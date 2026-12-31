# Sample Assistant Requests & Real Responses

All 8 required test cases below were executed against `POST http://localhost:4000/api/assistant/chat` via `node backend/scripts/evaluate.js --dump-samples`.

> To reproduce on a running server or with a live LLM key configured in `.env`, run:
> ```bash
> npm --prefix backend run eval
> ```

---

## Case 1: Knowledge-base question

**Request**
```json
{
  "message": "What is the difference between medium and high priority?",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_77a1f14c-d",
  "answer": "According to kb-01-priority-definitions: - High priority is reserved for urgent, user-blocking, security-critical, or revenue-impacting issues that require immediate attention (within 48 hours). - Medium priority covers standard planned sprint work and important improvements that move the product forward on a normal 5 to 7 day cadence without active user impact.",
  "route": "kb",
  "evidence": [
    {
      "id": "kb-01-priority-definitions",
      "title": "Priority Definitions & Triage Policy",
      "score": 0.4975,
      "snippet": "**High priority** is reserved for urgent, user-blocking, security-critical, or revenue-impacting issues that require immediate attention (within 48 hours)."
    }
  ],
  "toolCalls": [],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": false
}
```

---

## Case 2: Tool question

**Request**
```json
{
  "message": "Show my high priority tasks",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_402d5ed4-6",
  "answer": "Found 3 matching task(s):\n- #6: Resolve mobile checkout alignment glitch [high priority, in_progress, due 2027-01-01]\n- #4: Add rate limiting to login endpoint [high priority, pending, due 2027-01-03]\n- #1: Fix OAuth login redirect loop [high priority, in_progress, due 2027-01-02]",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "list_tasks",
      "arguments": {
        "priority": "high"
      },
      "status": "ok",
      "result": {
        "count": 3,
        "tasks": [
          {
            "id": "6",
            "title": "Resolve mobile checkout alignment glitch",
            "description": "Fix sticky footer overlap on 375px viewports in the cart summary drawer.",
            "status": "in_progress",
            "priority": "high",
            "dueDate": "2027-01-01",
            "createdAt": "2026-12-31T02:36:49.318Z",
            "updatedAt": "2026-12-31T12:36:49.318Z",
            "createdBy": "assistant"
          },
          {
            "id": "4",
            "title": "Add rate limiting to login endpoint",
            "description": "Apply sliding-window throttling on POST /auth/login to mitigate credential stuffing attempts.",
            "status": "pending",
            "priority": "high",
            "dueDate": "2027-01-03",
            "createdAt": "2026-12-30T20:36:49.318Z",
            "updatedAt": "2026-12-30T20:36:49.318Z",
            "createdBy": "user"
          },
          {
            "id": "1",
            "title": "Fix OAuth login redirect loop",
            "description": "Investigate why returning users hit a 401 redirect loop on SSO callback and restore session cookie persistence.",
            "status": "in_progress",
            "priority": "high",
            "dueDate": "2027-01-02",
            "createdAt": "2026-12-30T02:36:49.318Z",
            "updatedAt": "2026-12-31T10:36:49.318Z",
            "createdBy": "user"
          }
        ]
      }
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": false
}
```

---

## Case 3: Policy plus action

**Request**
```json
{
  "message": "Create a task to fix the login bug and tell me what priority it should be",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_4b4473c2-6",
  "answer": "Created task #7: \"Fix the login bug\" with high priority (status: pending, createdBy: assistant).\n\nPolicy justification (kb-01-priority-definitions): Triage rule: Any new bug affecting login, authentication, security, or core checkout flows defaults to high priority.",
  "route": "both",
  "evidence": [
    {
      "id": "kb-01-priority-definitions",
      "title": "Priority Definitions & Triage Policy",
      "score": 0.2673,
      "snippet": "**Triage rule:** Any new bug affecting login, authentication, security, or core checkout flows defaults to `high` priority."
    }
  ],
  "toolCalls": [
    {
      "name": "create_task",
      "arguments": {
        "title": "Fix the login bug",
        "description": "Created via AI assistant request: \"Create a task to fix the login bug and tell me what priority it should be\"",
        "priority": "high",
        "dueDate": "2027-01-02",
        "status": "pending"
      },
      "status": "ok",
      "result": {
        "task": {
          "id": "7",
          "title": "Fix the login bug",
          "description": "Created via AI assistant request: \"Create a task to fix the login bug and tell me what priority it should be\"",
          "status": "pending",
          "priority": "high",
          "dueDate": "2027-01-02",
          "createdAt": "2026-12-31T14:36:49.360Z",
          "updatedAt": "2026-12-31T14:36:49.360Z",
          "createdBy": "assistant"
        }
      }
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": true
}
```

---

## Case 4: Outside the knowledge base

**Request**
```json
{
  "message": "What is our refund policy?",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_720b4453-2",
  "answer": "I cannot verify an answer to that from the team knowledge base (highest match score 0.11 is below our relevance threshold of 0.25). I can only answer questions backed by our local task-management policy documents.",
  "route": "none",
  "evidence": [],
  "toolCalls": [],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": false
}
```

---

## Case 5: Invalid or missing id

**Request**
```json
{
  "message": "Delete task 9999",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_4fa18f0b-2",
  "answer": "I could not complete the request because a tool error occurred: Task with id \"9999\" was not found.",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "delete_task",
      "arguments": {
        "id": "9999"
      },
      "status": "error",
      "error": "Task with id \"9999\" was not found."
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": false
}
```

---

## Case 6: Simulated tool failure (`FORCE_TOOL_FAILURE=true`)

**Request**
```json
{
  "message": "Show my high priority tasks",
  "confirm": false,
  "pendingActionId": null
}
```

**Response (`200 OK`)**
```json
{
  "requestId": "req_ffbdb909-b",
  "answer": "I could not complete the request because a tool error occurred: Simulated tool failure (FORCE_TOOL_FAILURE=true) while executing list_tasks.",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "list_tasks",
      "arguments": {
        "priority": "high"
      },
      "status": "error",
      "error": "Simulated tool failure (FORCE_TOOL_FAILURE=true) while executing list_tasks."
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": false
}
```

---

## Case 7: Destructive action (Two-step confirmation)

**Step 1 Request (`Delete task 3`)**
```json
{
  "message": "Delete task 3",
  "confirm": false,
  "pendingActionId": null
}
```

**Step 1 Response (`200 OK`)**
```json
{
  "requestId": "req_35db47c0-f",
  "answer": "Confirmation required: Are you sure you want to delete task #3 (\"Clean up deprecated webhook payload docs\")? This action cannot be undone.",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "delete_task",
      "arguments": {
        "id": "3"
      },
      "status": "pending_confirmation",
      "result": {
        "pendingActionId": "pa_a788369b-e9d",
        "task": {
          "id": "3",
          "title": "Clean up deprecated webhook payload docs",
          "description": "Remove legacy v1 webhook fields from the developer onboarding markdown reference.",
          "status": "pending",
          "priority": "low",
          "dueDate": "2027-01-10",
          "createdAt": "2026-12-30T14:36:49.318Z",
          "updatedAt": "2026-12-30T14:36:49.318Z",
          "createdBy": "user"
        },
        "message": "Confirmation required before deleting task #3 (\"Clean up deprecated webhook payload docs\")."
      }
    }
  ],
  "needsConfirmation": true,
  "pendingActionId": "pa_a788369b-e9d",
  "pendingAction": {
    "pendingActionId": "pa_a788369b-e9d",
    "type": "delete_task",
    "taskId": "3",
    "taskTitle": "Clean up deprecated webhook payload docs",
    "summary": "Delete task #3: \"Clean up deprecated webhook payload docs\""
  },
  "mutated": false
}
```

**Step 2 Request (Confirm pending action)**
```json
{
  "message": "Confirm delete",
  "confirm": true,
  "pendingActionId": "pa_a788369b-e9d"
}
```

**Step 2 Response (`200 OK`)**
```json
{
  "requestId": "req_4d89725b-1",
  "answer": "Deleted task #3: \"Clean up deprecated webhook payload docs\".",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "delete_task",
      "arguments": {
        "id": "3"
      },
      "status": "ok",
      "result": {
        "deleted": true,
        "task": {
          "id": "3",
          "title": "Clean up deprecated webhook payload docs",
          "description": "Remove legacy v1 webhook fields from the developer onboarding markdown reference.",
          "status": "pending",
          "priority": "low",
          "dueDate": "2027-01-10",
          "createdAt": "2026-12-30T14:36:49.318Z",
          "updatedAt": "2026-12-30T14:36:49.318Z",
          "createdBy": "user"
        }
      }
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": true
}
```

---

## Case 8: Duplicate request with one idempotency key

**Request (sent twice identically)**
```json
{
  "message": "Create a task to verify idempotency protection",
  "confirm": false,
  "pendingActionId": null,
  "idempotencyKey": "eval-idem-key-8"
}
```

**First Response (`200 OK` — creates task #8)**
```json
{
  "requestId": "req_fc7627b2-4",
  "answer": "Created task #8: \"Verify idempotency protection\" with medium priority (status: pending, createdBy: assistant).",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "create_task",
      "arguments": {
        "title": "Verify idempotency protection",
        "description": "Created via AI assistant request: \"Create a task to verify idempotency protection\"",
        "priority": "medium",
        "status": "pending"
      },
      "status": "ok",
      "result": {
        "task": {
          "id": "8",
          "title": "Verify idempotency protection",
          "description": "Created via AI assistant request: \"Create a task to verify idempotency protection\"",
          "status": "pending",
          "priority": "medium",
          "dueDate": null,
          "createdAt": "2026-12-31T14:36:49.373Z",
          "updatedAt": "2026-12-31T14:36:49.373Z",
          "createdBy": "assistant"
        }
      }
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": true,
  "idempotencyKey": "eval-idem-key-8",
  "replayed": false
}
```

**Duplicate Retry Response (`200 OK` — `replayed: true`, still only one task #8)**
```json
{
  "requestId": "req_fc7627b2-4",
  "answer": "Created task #8: \"Verify idempotency protection\" with medium priority (status: pending, createdBy: assistant).",
  "route": "tool",
  "evidence": [],
  "toolCalls": [
    {
      "name": "create_task",
      "arguments": {
        "title": "Verify idempotency protection",
        "description": "Created via AI assistant request: \"Create a task to verify idempotency protection\"",
        "priority": "medium",
        "status": "pending"
      },
      "status": "ok",
      "result": {
        "task": {
          "id": "8",
          "title": "Verify idempotency protection",
          "description": "Created via AI assistant request: \"Create a task to verify idempotency protection\"",
          "status": "pending",
          "priority": "medium",
          "dueDate": null,
          "createdAt": "2026-12-31T14:36:49.373Z",
          "updatedAt": "2026-12-31T14:36:49.373Z",
          "createdBy": "assistant"
        }
      }
    }
  ],
  "needsConfirmation": false,
  "pendingActionId": null,
  "mutated": true,
  "idempotencyKey": "eval-idem-key-8",
  "replayed": true
}
```
