import crypto from 'node:crypto';
import { ConflictError } from '../utils/errors.js';

const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour
const store = new Map();

function pruneExpired() {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (now - entry.createdAt > DEFAULT_TTL_MS) {
      store.delete(key);
    }
  }
}

function hashPayload(payload) {
  const normalized = JSON.stringify({
    message: typeof payload.message === 'string' ? payload.message.trim() : '',
    confirm: Boolean(payload.confirm),
    pendingActionId: payload.pendingActionId ?? null,
  });
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function resetIdempotencyStore() {
  store.clear();
}

/**
 * Checks or registers an idempotency key for an assistant request.
 * Returns { hit: true, response } if a matching completed request already ran.
 */
export function beginIdempotentRequest(idempotencyKey, payload) {
  if (!idempotencyKey) {
    return { hit: false };
  }
  pruneExpired();
  const key = String(idempotencyKey).trim();
  if (!key) {
    return { hit: false };
  }

  const fingerprint = hashPayload(payload);
  const existing = store.get(key);

  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new ConflictError(
        'Idempotency key was already used with a different request payload.'
      );
    }
    if (existing.status === 'in_progress') {
      throw new ConflictError(
        'An identical request with this idempotency key is currently in progress.'
      );
    }
    return {
      hit: true,
      response: {
        ...existing.response,
        replayed: true,
        idempotencyKey: key,
      },
    };
  }

  store.set(key, {
    fingerprint,
    status: 'in_progress',
    response: null,
    createdAt: Date.now(),
  });

  return { hit: false, key };
}

export function completeIdempotentRequest(idempotencyKey, response) {
  if (!idempotencyKey) return;
  const key = String(idempotencyKey).trim();
  const existing = store.get(key);
  if (!existing) return;

  store.set(key, {
    ...existing,
    status: 'completed',
    response,
  });
}

export function abortIdempotentRequest(idempotencyKey) {
  if (!idempotencyKey) return;
  store.delete(String(idempotencyKey).trim());
}
