import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { resetTaskStore, listTasks } from '../src/services/taskService.js';
import { resetIdempotencyStore } from '../src/services/idempotencyService.js';
import { resetConfirmationStore } from '../src/services/confirmationService.js';
import { resolveActiveProvider } from '../src/services/llmClient.js';
import { getConfig } from '../src/config/env.js';

/**
 * Runs all 8 required evaluation scenarios against a live Express server
 * and prints PASS/FAIL plus JSON captures if `--dump-samples` is passed.
 */
async function main() {
  const dumpSamples = process.argv.includes('--dump-samples');

  // If no external provider key is configured and --live isn't set, use deterministic provider
  const cfg = getConfig();
  if (!process.argv.includes('--live') && !process.env.LLM_PROVIDER) {
    process.env.LLM_PROVIDER = 'deterministic';
  }
  const activeProvider = resolveActiveProvider(getConfig());

  resetTaskStore();
  resetIdempotencyStore();
  resetConfirmationStore();

  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const postChat = async (body, headers = {}) => {
    const res = await fetch(`${baseUrl}/api/assistant/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    return { status: res.status, request: body, response: json };
  };

  const results = [];
  const capturedSamples = [];

  async function runCase(id, title, fn) {
    try {
      const sample = await fn();
      results.push({ id, title, passed: true });
      if (sample) capturedSamples.push({ id, title, ...sample });
    } catch (err) {
      results.push({ id, title, passed: false, error: err.message });
    }
  }

  await runCase(1, 'Knowledge-base question', async () => {
    const res = await postChat({
      message: 'What is the difference between medium and high priority?',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    assert.equal(res.response.route, 'kb');
    assert.ok(res.response.evidence.length > 0);
    return res;
  });

  await runCase(2, 'Tool question', async () => {
    const res = await postChat({
      message: 'Show my high priority tasks',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    assert.equal(res.response.route, 'tool');
    assert.equal(res.response.toolCalls[0]?.name, 'list_tasks');
    return res;
  });

  await runCase(3, 'Policy plus action', async () => {
    const res = await postChat({
      message: 'Create a task to fix the login bug and tell me what priority it should be',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    assert.equal(res.response.route, 'both');
    assert.equal(res.response.mutated, true);
    assert.ok(res.response.evidence.length > 0);
    assert.equal(res.response.toolCalls[0]?.result?.task?.priority, 'high');
    return res;
  });

  await runCase(4, 'Outside the knowledge base', async () => {
    const res = await postChat({
      message: 'What is our refund policy?',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    assert.equal(res.response.route, 'none');
    assert.match(res.response.answer.toLowerCase(), /cannot verify/);
    return res;
  });

  await runCase(5, 'Invalid or missing id', async () => {
    const res = await postChat({
      message: 'Delete task 9999',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(res.status, 200);
    assert.equal(res.response.toolCalls[0]?.status, 'error');
    return res;
  });

  await runCase(6, 'Simulated tool failure', async () => {
    process.env.FORCE_TOOL_FAILURE = 'true';
    try {
      const res = await postChat({
        message: 'Show my high priority tasks',
        confirm: false,
        pendingActionId: null,
      });
      assert.equal(res.status, 200);
      assert.equal(res.response.toolCalls[0]?.status, 'error');
      return res;
    } finally {
      delete process.env.FORCE_TOOL_FAILURE;
    }
  });

  await runCase(7, 'Destructive action confirmation flow', async () => {
    const step1 = await postChat({
      message: 'Delete task 3',
      confirm: false,
      pendingActionId: null,
    });
    assert.equal(step1.response.needsConfirmation, true);
    assert.ok(step1.response.pendingActionId);

    const step2 = await postChat({
      message: 'Confirm delete',
      confirm: true,
      pendingActionId: step1.response.pendingActionId,
    });
    assert.equal(step2.response.needsConfirmation, false);
    assert.equal(step2.response.mutated, true);
    return {
      status: 200,
      request: [step1.request, step2.request],
      response: [step1.response, step2.response],
    };
  });

  await runCase(8, 'Duplicate request idempotency', async () => {
    const before = listTasks({ limit: 100 }).meta.total;
    const reqBody = {
      message: 'Create a task to verify idempotency protection',
      confirm: false,
      pendingActionId: null,
      idempotencyKey: 'eval-idem-key-8',
    };
    const r1 = await postChat(reqBody);
    const r2 = await postChat(reqBody);
    const after = listTasks({ limit: 100 }).meta.total;
    assert.equal(r1.response.replayed, false);
    assert.equal(r2.response.replayed, true);
    assert.equal(after, before + 1);
    return {
      status: 200,
      request: reqBody,
      response: { first: r1.response, duplicateRetry: r2.response },
    };
  });

  await new Promise((resolve) => server.close(resolve));

  console.log(`\nEvaluation Summary (provider=${activeProvider}, threshold=${cfg.relevanceThreshold}):`);
  for (const r of results) {
    console.log(`  [${r.passed ? 'PASS' : 'FAIL'}] #${r.id} ${r.title}${r.error ? ` -> ${r.error}` : ''}`);
  }

  if (dumpSamples) {
    console.log('\n---CAPTURED_SAMPLES_JSON---');
    console.log(JSON.stringify(capturedSamples, null, 2));
  }

  const failed = results.filter((r) => !r.passed).length;
  process.exit(failed > 0 ? 1 : 0);
}

main();
