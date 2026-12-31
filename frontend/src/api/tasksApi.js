import { requestJson } from './httpClient.js';

export function fetchTasks(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      searchParams.set(key, String(value));
    }
  });
  const query = searchParams.toString();
  return requestJson(`/api/tasks${query ? `?${query}` : ''}`);
}

export function fetchTaskById(id) {
  return requestJson(`/api/tasks/${encodeURIComponent(id)}`);
}

export function createTask(payload) {
  return requestJson('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTask(id, payload) {
  return requestJson(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteTask(id) {
  return requestJson(`/api/tasks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
