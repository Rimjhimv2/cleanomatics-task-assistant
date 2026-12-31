import { ApiError, getApiBaseUrl, requestJson } from './httpClient.js';

export function sendAssistantMessage({ message, confirm = false, pendingActionId = null, idempotencyKey }) {
  return requestJson('/api/assistant/chat', {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
    body: JSON.stringify({
      message,
      confirm,
      pendingActionId,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    }),
  });
}

/**
 * Streams assistant status stages and response chunks via Server-Sent Events.
 */
export async function streamAssistantMessage(
  { message, confirm = false, pendingActionId = null, idempotencyKey },
  handlers = {}
) {
  const url = `${getApiBaseUrl()}/api/assistant/chat/stream`;
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify({
        message,
        confirm,
        pendingActionId,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }),
    });
  } catch {
    throw new ApiError('Unable to reach the assistant API stream.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => null);
    throw new ApiError(errData?.error?.message || `Assistant failed with HTTP ${response.status}`, {
      status: response.status,
      code: errData?.error?.code || 'HTTP_ERROR',
      data: errData,
    });
  }

  const reader = response.body?.getReader();
  if (!reader) {
    return sendAssistantMessage({ message, confirm, pendingActionId, idempotencyKey });
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';

    for (const frame of frames) {
      const lines = frame.split('\n');
      let eventName = 'message';
      let dataLine = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      const parsed = JSON.parse(dataLine);

      if (eventName === 'status') {
        handlers.onStatus?.(parsed);
      } else if (eventName === 'token') {
        handlers.onToken?.(parsed.chunk);
      } else if (eventName === 'done') {
        if (parsed.statusCode >= 400) {
          throw new ApiError(parsed.payload?.error?.message || parsed.payload?.answer || 'Assistant error', {
            status: parsed.statusCode,
            code: parsed.payload?.error?.code || 'ASSISTANT_ERROR',
            data: parsed.payload,
          });
        }
        finalResult = parsed.payload;
      } else if (eventName === 'error') {
        throw new ApiError(parsed.message || 'Assistant streaming error.');
      }
    }
  }

  return finalResult;
}
