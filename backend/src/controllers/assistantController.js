import { handleAssistantChat } from '../services/assistantService.js';

export async function chat(req, res, next) {
  try {
    const headerIdempotencyKey = req.get('idempotency-key') || null;
    const result = await handleAssistantChat(req.body, { headerIdempotencyKey });
    res.status(result.statusCode).json(result.body);
  } catch (err) {
    next(err);
  }
}

/**
 * Bonus SSE streaming endpoint for the assistant panel: emits live stage events
 * followed by chunked answer tokens and the complete structured final payload.
 */
export async function chatStream(req, res, next) {
  try {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event, data) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const headerIdempotencyKey = req.get('idempotency-key') || null;
    const result = await handleAssistantChat(req.body, {
      headerIdempotencyKey,
      onProgress: (progress) => sendEvent('status', progress),
    });

    // Stream answer text incrementally so UI renders smoothly
    const answerText = result.body.answer || '';
    const words = answerText.split(/(\s+)/);
    for (let i = 0; i < words.length; i += 4) {
      const chunk = words.slice(i, i + 4).join('');
      if (chunk) {
        sendEvent('token', { chunk });
      }
    }

    sendEvent('done', {
      statusCode: result.statusCode,
      payload: result.body,
    });
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      next(err);
      return;
    }
    res.write(
      `event: error\ndata: ${JSON.stringify({ message: err.message || 'Assistant stream failed.' })}\n\n`
    );
    res.end();
  }
}
