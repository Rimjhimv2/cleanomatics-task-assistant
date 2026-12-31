import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { resetTaskStore, listTasks } from '../src/services/taskService.js';
import { resetIdempotencyStore } from '../src/services/idempotencyService.js';
import { resetConfirmationStore } from '../src/services/confirmationService.js';
import { retrieveRelevantDocs } from '../src/services/kbService.js';
import { handleAssistantChat } from '../src/services/assistantService.js';

async function startTestServer() {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function resetAllStores() {
  resetTaskStore();
  resetIdempotencyStore();
  resetConfirmationStore();
}

test('KB retrieval threshold cleanly accepts team policy queries and rejects out-of-scope queries', () => {
  const validPriority = retrieveRelevantDocs('What is the difference between medium and high priority?', {
    threshold: 0.25,
  });
  assert.ok(validPriority.accepted.length >= 1);
  assert.equal(validPriority.accepted[0].id, 'kb-01-priority-definitions');
  assert.ok(validPriority.accepted[0].score >= 0.25);

  const validMedium = retrieveRelevantDocs('What does medium priority mean here?', {
    threshold: 0.25,
  });
  assert.ok(validMedium.accepted.length >= 1);
  assert.equal(validMedium.accepted[0].id, 'kb-01-priority-definitions');

  const refundQuery = retrieveRelevantDocs('What is our refund policy?', { threshold: 0.25 });
  assert.equal(refundQuery.accepted.length, 0);
  assert.ok(refundQuery.topScore < 0.25);

  const weatherQuery = retrieveRelevantDocs('What is the weather in Delhi?', { threshold: 0.25 });
  assert.equal(weatherQuery.accepted.length, 0);
  assert.equal(weatherQuery.topScore, 0);
});

test('Part B all 8 required test cases + edge cases over POST /api/assistant/chat', async (t) => {
  const prevProvider = process.env.LLM_PROVIDER;
  process.env.LLM_PROVIDER = 'deterministic';
  resetAllStores();

  const srv = await startTestServer();
  t.after(async () => {
    await srv.close();
    if (prevProvider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = prevProvider;
    delete process.env.FORCE_TOOL_FAILURE;
    delete process.env.SIMULATE_LLM_TIMEOUT;
  });

  const postChat = (body, headers = {}) =>
    fetch(`${srv.baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  // 1. Knowledge-base question
  {
    const res = await postChat({
      message: 'What is the difference between medium and high priority?',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.route, 'kb');
    assert.ok(data.evidence.length >= 1);
    assert.equal(data.evidence[0].id, 'kb-01-priority-definitions');
    assert.equal(data.toolCalls.length, 0);
    assert.match(data.answer.toLowerCase(), /high priority/);
    assert.match(data.answer.toLowerCase(), /medium priority/);
    assert.doesNotMatch(data.answer.toLowerCase(), /cannot verify/);
  }

  // 2. Tool question
  {
    const res = await postChat({
      message: 'Show my high priority tasks',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.route, 'tool');
    assert.equal(data.toolCalls[0].name, 'list_tasks');
    assert.equal(data.toolCalls[0].status, 'ok');
    assert.ok(data.toolCalls[0].result.tasks.every((task) => task.priority === 'high'));
  }

  // 3. Policy plus action
  {
    const res = await postChat({
      message: 'Create a task to fix the login bug and tell me what priority it should be',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.route, 'both');
    assert.equal(data.mutated, true);
    assert.ok(data.evidence.some((e) => e.id === 'kb-01-priority-definitions'));
    assert.equal(data.toolCalls[0].name, 'create_task');
    assert.equal(data.toolCalls[0].result.task.priority, 'high');
    assert.equal(data.toolCalls[0].result.task.createdBy, 'assistant');
  }

  // 4. Outside the knowledge base (weather + refund policy)
  {
    const weatherRes = await postChat({
      message: 'What is the weather in Delhi?',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(weatherRes.status, 200);
    const weatherData = await weatherRes.json();
    assert.equal(weatherData.route, 'none');
    assert.match(weatherData.answer.toLowerCase(), /cannot verify/);

    const refundRes = await postChat({
      message: 'What is our refund policy?',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(refundRes.status, 200);
    const refundData = await refundRes.json();
    assert.equal(refundData.route, 'none');
    assert.equal(refundData.evidence.length, 0);
    assert.match(refundData.answer.toLowerCase(), /cannot verify/);
  }

  // 5. Invalid or missing id (and ambiguous reference)
  {
    const missingIdRes = await postChat({
      message: 'Delete task 9999',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(missingIdRes.status, 200);
    const missingData = await missingIdRes.json();
    assert.equal(missingData.needsConfirmation, false);
    assert.equal(missingData.toolCalls[0].status, 'error');
    assert.match(missingData.answer.toLowerCase(), /not found|valid/);

    const updateNoIdRes = await postChat({
      message: 'Update the task',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(updateNoIdRes.status, 200);
    const updateNoIdData = await updateNoIdRes.json();
    assert.match(updateNoIdData.answer.toLowerCase(), /valid task id|specify/);

    const ambiguousRes = await postChat({
      message: 'Delete the login task',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(ambiguousRes.status, 200);
    const ambiguousData = await ambiguousRes.json();
    assert.equal(ambiguousData.needsConfirmation, false);
    assert.equal(ambiguousData.toolCalls[0].status, 'error');
    assert.match(ambiguousData.answer.toLowerCase(), /ambiguous|multiple/);
  }

  // 6. Simulated tool failure (FORCE_TOOL_FAILURE=true)
  {
    process.env.FORCE_TOOL_FAILURE = 'true';
    const failRes = await postChat({
      message: 'Show my high priority tasks',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(failRes.status, 200);
    const failData = await failRes.json();
    assert.equal(failData.toolCalls[0].status, 'error');
    assert.match(failData.toolCalls[0].error, /Simulated tool failure/i);
    assert.match(failData.answer.toLowerCase(), /error|failed|could not/);
    delete process.env.FORCE_TOOL_FAILURE;
  }

  // 7. Destructive action (asks for confirmation first, runs only after confirm)
  {
    const req1 = await postChat({
      message: 'Delete task 3',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(req1.status, 200);
    const data1 = await req1.json();
    assert.equal(data1.needsConfirmation, true);
    assert.ok(data1.pendingActionId);
    assert.equal(data1.mutated, false);

    // Task 3 must still exist before confirmation
    const checkBefore = await fetch(`${srv.baseUrl}/api/tasks/3`);
    assert.equal(checkBefore.status, 200);

    // Confirm deletion
    const req2 = await postChat({
      message: 'Confirm delete',
      confirm: true,
      pendingActionId: data1.pendingActionId,
    });
    assert.equal(req2.status, 200);
    const data2 = await req2.json();
    assert.equal(data2.needsConfirmation, false);
    assert.equal(data2.mutated, true);
    assert.equal(data2.toolCalls[0].name, 'delete_task');
    assert.equal(data2.toolCalls[0].status, 'ok');

    // Task 3 is now deleted
    const checkAfter = await fetch(`${srv.baseUrl}/api/tasks/3`);
    assert.equal(checkAfter.status, 404);
  }

  // 8. Duplicate request protection with one idempotencyKey
  {
    const beforeCount = listTasks({ limit: 100 }).meta.total;
    const body = {
      message: 'Create a task to write API rate limit tests',
      confirm: false,
      pendingActionId: null,
      idempotencyKey: 'idem-test-create-001',
    };

    const first = await postChat(body);
    assert.equal(first.status, 200);
    const firstJson = await first.json();
    assert.equal(firstJson.mutated, true);
    assert.equal(firstJson.replayed, false);

    const second = await postChat(body);
    assert.equal(second.status, 200);
    const secondJson = await second.json();
    assert.equal(secondJson.replayed, true);
    assert.equal(
      secondJson.toolCalls[0].result.task.id,
      firstJson.toolCalls[0].result.task.id
    );

    const afterCount = listTasks({ limit: 100 }).meta.total;
    assert.equal(afterCount, beforeCount + 1);
  }

  // 9. Edge case: Empty input & LLM timeout
  {
    const emptyRes = await postChat({ message: '   ', confirm: false, pendingActionId: null });
    assert.equal(emptyRes.status, 400);
    const emptyJson = await emptyRes.json();
    assert.equal(emptyJson.route, 'none');
    assert.equal(emptyJson.error.code, 'EMPTY_INPUT');

    const timeoutOutcome = await handleAssistantChat(
      { message: 'Show my tasks', confirm: false, pendingActionId: null },
      {
        config: {
          llmProvider: 'openai',
          openaiApiKey: 'test-key',
          openaiBaseUrl: 'https://api.openai.com/v1',
          openaiModel: 'gpt-4o-mini',
          llmTimeoutMs: 50,
          llmMaxRetries: 0,
          relevanceThreshold: 0.25,
          forceToolFailure: false,
          simulateLlmTimeout: true,
        },
      }
    );
    assert.equal(timeoutOutcome.statusCode, 503);
    assert.equal(timeoutOutcome.body.route, 'none');
    assert.equal(timeoutOutcome.body.error.code, 'LLM_TIMEOUT');
  }
});
