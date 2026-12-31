import { getConfig } from '../config/env.js';
import { ServiceUnavailableError } from '../utils/errors.js';

const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

function isPlaceholderKey(key) {
  return !key || key.startsWith('your_') || key === 'changeme';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractJsonObject(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // fall through
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Executes an HTTP call to an LLM provider with strict timeout and bounded
 * exponential-backoff retries (for read/inference calls only).
 */
async function fetchWithTimeoutAndRetry(url, init, { timeoutMs, maxRetries, simulateTimeout }) {
  if (simulateTimeout) {
    throw new ServiceUnavailableError(
      `LLM request timed out after ${timeoutMs}ms (simulated via SIMULATE_LLM_TIMEOUT=true).`,
      { code: 'LLM_TIMEOUT' }
    );
  }

  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('LLM_TIMEOUT')), timeoutMs);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (response.ok) {
        return await response.json();
      }

      const errorText = await response.text().catch(() => '');
      if (RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
        const backoffMs = 250 * 2 ** attempt + Math.floor(Math.random() * 100);
        await sleep(backoffMs);
        continue;
      }

      throw new ServiceUnavailableError(
        `LLM provider responded with HTTP ${response.status}: ${errorText.slice(0, 240) || response.statusText}`,
        { status: response.status }
      );
    } catch (err) {
      clearTimeout(timer);
      const isTimeout =
        err?.name === 'AbortError' ||
        err?.name === 'TimeoutError' ||
        String(err?.message).includes('LLM_TIMEOUT');

      lastError = isTimeout
        ? new ServiceUnavailableError(`LLM request timed out after ${timeoutMs}ms.`, {
            code: 'LLM_TIMEOUT',
          })
        : err instanceof ServiceUnavailableError
          ? err
          : new ServiceUnavailableError(`Unable to reach LLM provider: ${err.message}`);

      if (attempt < maxRetries && (isTimeout || !(err instanceof ServiceUnavailableError))) {
        const backoffMs = 250 * 2 ** attempt + Math.floor(Math.random() * 100);
        await sleep(backoffMs);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new ServiceUnavailableError('LLM request failed.');
}

export function resolveActiveProvider(config = getConfig()) {
  if (config.llmProvider === 'deterministic') return 'deterministic';
  if (config.llmProvider === 'gemini') return 'gemini';
  if (config.llmProvider === 'openai') return 'openai';
  if (config.llmProvider === 'ollama') return 'ollama';

  if (!isPlaceholderKey(config.geminiApiKey)) return 'gemini';
  if (!isPlaceholderKey(config.openaiApiKey)) return 'openai';
  return 'ollama';
}

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== 'object') return undefined;
  const copy = {};
  if (schema.type) {
    copy.type = Array.isArray(schema.type)
      ? schema.type[0].toUpperCase()
      : String(schema.type).toUpperCase();
  }
  if (schema.description) copy.description = schema.description;
  if (schema.enum) copy.enum = schema.enum;
  if (schema.required) copy.required = schema.required;
  if (schema.properties) {
    copy.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([k, v]) => [k, toGeminiSchema(v)])
    );
  }
  return copy;
}

async function callOpenAI({ messages, tools, jsonMode, config }) {
  if (isPlaceholderKey(config.openaiApiKey)) {
    throw new ServiceUnavailableError(
      'OPENAI_API_KEY is missing in .env. Set OPENAI_API_KEY or switch LLM_PROVIDER to gemini/ollama.'
    );
  }

  const body = {
    model: config.openaiModel,
    temperature: 0.1,
    messages,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    ...(tools?.length
      ? {
          tools: tools.map((t) => ({
            type: 'function',
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
          tool_choice: 'auto',
        }
      : {}),
  };

  const data = await fetchWithTimeoutAndRetry(
    `${config.openaiBaseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`,
      },
      body: JSON.stringify(body),
    },
    {
      timeoutMs: config.llmTimeoutMs,
      maxRetries: config.llmMaxRetries,
      simulateTimeout: config.simulateLlmTimeout,
    }
  );

  const msg = data?.choices?.[0]?.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => ({
    id: tc.id,
    name: tc.function?.name,
    arguments: extractJsonObject(tc.function?.arguments) || {},
  }));

  return {
    text: typeof msg.content === 'string' ? msg.content.trim() : '',
    toolCalls,
    rawAssistantMessage: msg,
  };
}

async function callGemini({ systemPrompt, messages, tools, jsonMode, config }) {
  if (isPlaceholderKey(config.geminiApiKey)) {
    throw new ServiceUnavailableError(
      'GEMINI_API_KEY is missing in .env. Set GEMINI_API_KEY or switch LLM_PROVIDER to openai/ollama.'
    );
  }

  const contents = messages.map((msg) => {
    if (msg.role === 'tool') {
      return {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: msg.name,
              response: { result: msg.content },
            },
          },
        ],
      };
    }
    if (msg.role === 'assistant' && msg.geminiParts) {
      return { role: 'model', parts: msg.geminiParts };
    }
    return {
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(msg.content || '') }],
    };
  });

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.1,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
    ...(tools?.length
      ? {
          tools: [
            {
              functionDeclarations: tools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: toGeminiSchema(t.parameters),
              })),
            },
          ],
        }
      : {}),
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const data = await fetchWithTimeoutAndRetry(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    {
      timeoutMs: config.llmTimeoutMs,
      maxRetries: config.llmMaxRetries,
      simulateTimeout: config.simulateLlmTimeout,
    }
  );

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const toolCalls = [];
  const textParts = [];

  for (const part of parts) {
    if (part.functionCall) {
      toolCalls.push({
        id: `gemini_${toolCalls.length + 1}`,
        name: part.functionCall.name,
        arguments: part.functionCall.args || {},
      });
    } else if (part.text) {
      textParts.push(part.text);
    }
  }

  return {
    text: textParts.join('\n').trim(),
    toolCalls,
    geminiParts: parts,
  };
}

async function callOllama({ systemPrompt, messages, tools, jsonMode, config }) {
  const ollamaMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.map((m) => {
      if (m.role === 'tool') {
        return { role: 'tool', content: JSON.stringify(m.content) };
      }
      if (m.role === 'assistant' && m.tool_calls) {
        return { role: 'assistant', content: m.content || '', tool_calls: m.tool_calls };
      }
      return { role: m.role, content: String(m.content || '') };
    }),
  ];

  const body = {
    model: config.ollamaModel,
    stream: false,
    options: { temperature: 0.1 },
    messages: ollamaMessages,
    ...(jsonMode ? { format: 'json' } : {}),
    ...(tools?.length
      ? {
          tools: tools.map((t) => ({
            type: 'function',
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
        }
      : {}),
  };

  const data = await fetchWithTimeoutAndRetry(
    `${config.ollamaBaseUrl}/api/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    {
      timeoutMs: config.llmTimeoutMs,
      maxRetries: config.llmMaxRetries,
      simulateTimeout: config.simulateLlmTimeout,
    }
  );

  const msg = data?.message || {};
  let toolCalls = (msg.tool_calls || []).map((tc, idx) => ({
    id: `ollama_${idx + 1}`,
    name: tc.function?.name,
    arguments:
      typeof tc.function?.arguments === 'string'
        ? extractJsonObject(tc.function.arguments) || {}
        : tc.function?.arguments || {},
  }));

  // Small local models occasionally emit a tool JSON block inside content text
  let text = typeof msg.content === 'string' ? msg.content.trim() : '';
  if (toolCalls.length === 0 && tools?.length && text) {
    const maybeJson = extractJsonObject(text);
    if (maybeJson && typeof maybeJson.name === 'string' && tools.some((t) => t.name === maybeJson.name)) {
      toolCalls = [
        {
          id: 'ollama_parsed_1',
          name: maybeJson.name,
          arguments: maybeJson.arguments || maybeJson.parameters || {},
        },
      ];
      text = '';
    }
  }

  return {
    text,
    toolCalls,
    rawAssistantMessage: msg,
  };
}

export function createLlmClient(customConfig = null) {
  return {
    async planRoute({ message, systemPrompt }) {
      const config = customConfig || getConfig();
      const provider = resolveActiveProvider(config);
      const messages = [{ role: 'user', content: message }];

      if (provider === 'openai') {
        const res = await callOpenAI({
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
          jsonMode: true,
          config,
        });
        return extractJsonObject(res.text);
      }
      if (provider === 'gemini') {
        const res = await callGemini({ systemPrompt, messages, jsonMode: true, config });
        return extractJsonObject(res.text);
      }
      if (provider === 'ollama') {
        const res = await callOllama({ systemPrompt, messages, jsonMode: true, config });
        return extractJsonObject(res.text);
      }

      throw new ServiceUnavailableError(`Unsupported LLM provider "${provider}".`);
    },

    async chatStep({ systemPrompt, messages, tools }) {
      const config = customConfig || getConfig();
      const provider = resolveActiveProvider(config);

      if (provider === 'openai') {
        return callOpenAI({
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
          tools,
          config,
        });
      }
      if (provider === 'gemini') {
        return callGemini({ systemPrompt, messages, tools, config });
      }
      if (provider === 'ollama') {
        return callOllama({ systemPrompt, messages, tools, config });
      }

      throw new ServiceUnavailableError(`Unsupported LLM provider "${provider}".`);
    },
  };
}
