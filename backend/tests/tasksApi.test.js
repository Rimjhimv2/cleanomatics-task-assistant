import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { resetTaskStore } from '../src/services/taskService.js';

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

test('Part A REST API: CRUD, filtering, validation, and 404 handling', async (t) => {
  resetTaskStore();
  const srv = await startTestServer();
  t.after(() => srv.close());

  // List seeded tasks
  const listRes = await fetch(`${srv.baseUrl}/api/tasks?priority=high`);
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.ok(listJson.tasks.length >= 2);
  assert.ok(listJson.tasks.every((task) => task.priority === 'high'));

  // Search query `q`
  const searchRes = await fetch(`${srv.baseUrl}/api/tasks?q=login`);
  assert.equal(searchRes.status, 200);
  const searchJson = await searchRes.json();
  assert.equal(searchJson.tasks.length, 2);

  // Create task (201)
  const createRes = await fetch(`${srv.baseUrl}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Audit webhook signature validation',
      description: 'Verify HMAC-SHA256 timestamp check on incoming webhook events.',
      priority: 'high',
      status: 'pending',
      dueDate: '2026-11-15',
    }),
  });
  assert.equal(createRes.status, 201);
  const { task: created } = await createRes.json();
  assert.equal(created.id, '7');
  assert.equal(created.createdBy, 'user');

  // Validation error on empty title (400)
  const badCreate = await fetch(`${srv.baseUrl}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '   ', description: 'Missing title' }),
  });
  assert.equal(badCreate.status, 400);

  // Get single task (200) & missing task (404)
  const getRes = await fetch(`${srv.baseUrl}/api/tasks/${created.id}`);
  assert.equal(getRes.status, 200);
  const notFoundRes = await fetch(`${srv.baseUrl}/api/tasks/9999`);
  assert.equal(notFoundRes.status, 404);

  // Update task (200) & reject unknown fields (400)
  const putRes = await fetch(`${srv.baseUrl}/api/tasks/${created.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'completed' }),
  });
  assert.equal(putRes.status, 200);
  const { task: updated } = await putRes.json();
  assert.equal(updated.status, 'completed');

  const badPutRes = await fetch(`${srv.baseUrl}/api/tasks/${created.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unknownField: 'bad' }),
  });
  assert.equal(badPutRes.status, 400);

  // Delete task (200) then 404
  const delRes = await fetch(`${srv.baseUrl}/api/tasks/${created.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const delAgain = await fetch(`${srv.baseUrl}/api/tasks/${created.id}`, { method: 'DELETE' });
  assert.equal(delAgain.status, 404);
});
