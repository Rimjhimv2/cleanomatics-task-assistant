import crypto from 'node:crypto';
import { NotFoundError, ValidationError } from '../utils/errors.js';

const PENDING_ACTION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const pendingActions = new Map();

function pruneExpired() {
  const now = Date.now();
  for (const [id, action] of pendingActions.entries()) {
    if (now > action.expiresAt) {
      pendingActions.delete(id);
    }
  }
}

export function resetConfirmationStore() {
  pendingActions.clear();
}

export function createPendingAction({ type, taskId, taskTitle, summary }) {
  pruneExpired();
  const id = `pa_${crypto.randomUUID().slice(0, 12)}`;
  const now = Date.now();
  const action = {
    id,
    type,
    taskId: String(taskId),
    taskTitle,
    summary,
    status: 'pending',
    createdAt: now,
    expiresAt: now + PENDING_ACTION_TTL_MS,
  };
  pendingActions.set(id, action);
  return { ...action };
}

export function consumePendingAction(pendingActionId) {
  pruneExpired();
  const key = String(pendingActionId ?? '').trim();
  if (!key) {
    throw new ValidationError('pendingActionId is required to confirm this action.');
  }

  const action = pendingActions.get(key);
  if (!action) {
    throw new NotFoundError(
      `Pending action "${key}" was not found or has expired. Please request the action again.`
    );
  }
  if (action.status !== 'pending') {
    throw new ValidationError(
      `Pending action "${key}" was already ${action.status}.`
    );
  }

  action.status = 'confirmed';
  pendingActions.set(key, action);
  return { ...action };
}

export function cancelPendingAction(pendingActionId) {
  pruneExpired();
  const key = String(pendingActionId ?? '').trim();
  if (!key) {
    throw new ValidationError('pendingActionId is required to cancel a pending action.');
  }

  const action = pendingActions.get(key);
  if (!action) {
    throw new NotFoundError(
      `Pending action "${key}" was not found or has already expired.`
    );
  }
  if (action.status !== 'pending') {
    throw new ValidationError(
      `Pending action "${key}" was already ${action.status}.`
    );
  }

  action.status = 'cancelled';
  pendingActions.set(key, action);
  return { ...action };
}
