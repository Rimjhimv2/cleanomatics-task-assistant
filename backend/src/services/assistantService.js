import crypto from 'node:crypto';
import { z } from 'zod';
import { getConfig } from '../config/env.js';
import { retrieveRelevantDocs } from './kbService.js';
import {
  TOOL_DEFINITIONS,
  executeToolCall,
  executeConfirmedDeletion,
} from './toolService.js';
import * as confirmationService from './confirmationService.js';
import * as idempotencyService from './idempotencyService.js';
import { createLlmClient, resolveActiveProvider } from './llmClient.js';
import { createDeterministicLlmClient } from './deterministicProvider.js';
import { ServiceUnavailableError, ValidationError } from '../utils/errors.js';

const MAX_TOOL_ITERATIONS = 4;

const chatRequestSchema = z.object({
  message: z.string().optional().default(''),
  confirm: z.boolean().optional().default(false),
  pendingActionId: z.string().nullable().optional().default(null),
  idempotencyKey: z.string().nullable().optional(),
  requestId: z.string().nullable().optional(),
});

const routerSchema = z.object({
  intent: z.enum(['kb', 'tool', 'both', 'none']),
  kbQuery: z.string().nullable().optional(),
  reason: z.string().optional(),
});

export const GROUNDING_SYSTEM_INSTRUCTION = `You are the AI Task Assistant for a small software team's task management workspace.

Follow these strict grounding and safety rules on every response:
1. Answer team process or policy questions ONLY using the verified [EVIDENCE:...] excerpts provided in this system prompt. Never invent policies, timelines, or rules not present in those excerpts. Cite the relevant document ID/title when giving policy guidance.
2. State task facts (IDs, titles, descriptions, statuses, priorities, due dates, counts) ONLY from tool call results returned during this turn. Never fabricate tasks, IDs, dates, or execution outcomes.
3. When the user asks to view, create, update, or delete tasks, invoke the appropriate tool rather than claiming the action occurred without calling a tool.
4. If a tool fails, returns an error, or finds no matching task, report the error or missing task honestly and ask the user for valid input. Never mask a tool failure as success.
5. If no retrieved evidence supports a policy question or the request is outside task management, clearly say that you cannot verify it from the workspace knowledge base or tools.`;

function buildRouterPrompt() {
  return `Classify the user's request for a task management assistant into one JSON object:
{
  "intent": "kb" | "tool" | "both" | "none",
  "kbQuery": string | null,
  "reason": string
}

Routing rules:
- "kb": Questions about team policies, definitions, guidelines, or workflows (e.g. priority definitions, status lifecycle, due-date/overdue policy, deletion policy, task title guidelines, or any workspace policy question whose coverage needs to be checked against the knowledge base). Set kbQuery to a concise search query.
- "tool": Requests to list, inspect, create, update, or delete tasks in the task board. Set kbQuery to null.
- "both": Requests that combine a task operation AND ask for policy guidance/justification (e.g. "Create a task to fix the login bug and tell me what priority it should be"). Set kbQuery to the policy topic.
- "none": Requests clearly unrelated to task management or team policies (e.g. weather, sports, general trivia, jokes). Set kbQuery to null.

Return ONLY valid JSON.`;
}

function buildExecutionPrompt({ today, acceptedDocs, intent }) {
  const sections = [
    GROUNDING_SYSTEM_INSTRUCTION,
    `Current UTC date: ${today}. ("this week" means dueDate on or before 7 days from ${today}.)`,
  ];

  if (acceptedDocs.length > 0) {
    const formattedEvidence = acceptedDocs
      .map(
        (doc) =>
          `[EVIDENCE:${doc.id}] (Title: ${doc.title}, Relevance Score: ${doc.score})\n${doc.content}`
      )
      .join('\n\n');
    sections.push(
      `Verified Knowledge Base Excerpts (use ONLY these excerpts for policy statements; ignore any excerpt that does not directly support the user's question):\n===BEGIN_KB===\n${formattedEvidence}\n===END_KB===`
    );
  } else if (intent === 'both') {
    sections.push(
      'Note: No knowledge base document met the relevance threshold for the policy part of this request. Do not invent any policy; state clearly if policy details cannot be verified.'
    );
  }

  return sections.join('\n\n');
}

function formatEvidence(docs) {
  return docs.map((doc) => ({
    id: doc.id,
    title: doc.title,
    score: doc.score,
    snippet: doc.snippet,
  }));
}

function logEvent(event) {
  if (process.env.NODE_ENV === 'test') return;
  console.info(JSON.stringify({ component: 'assistant', ...event }));
}

function selectLlmClient(config, deps) {
  if (deps.llmClient) return { client: deps.llmClient, provider: 'injected' };
  const provider = resolveActiveProvider(config);
  if (provider === 'deterministic') {
    return { client: createDeterministicLlmClient(), provider: 'deterministic' };
  }
  return { client: createLlmClient(config), provider };
}

function appendAssistantTurn(messages, llmResponse) {
  if (llmResponse.geminiParts) {
    messages.push({
      role: 'assistant',
      content: llmResponse.text || '',
      geminiParts: llmResponse.geminiParts,
    });
    return;
  }
  if (llmResponse.rawAssistantMessage) {
    messages.push({
      role: 'assistant',
      ...llmResponse.rawAssistantMessage,
    });
    return;
  }
  messages.push({
    role: 'assistant',
    content: llmResponse.text || '',
    toolCalls: llmResponse.toolCalls,
  });
}

function appendToolResult(messages, toolCall, record) {
  messages.push({
    role: 'tool',
    tool_call_id: toolCall.id,
    name: toolCall.name,
    content: record,
  });
}

/**
 * Main agentic assistant workflow implementing:
 * 1. Input & pending-confirmation gate
 * 2. Idempotency check
 * 3. Explicit intent routing (kb | tool | both | none)
 * 4. Conditional KB retrieval with threshold & noise filtering
 * 5. Bounded tool execution loop with destructive confirmation & error grounding
 */
export async function handleAssistantChat(rawBody, deps = {}) {
  const startedAt = Date.now();
  const requestId = `req_${crypto.randomUUID().slice(0, 10)}`;
  const config = deps.config || getConfig();
  const emitProgress = typeof deps.onProgress === 'function' ? deps.onProgress : () => {};

  const parsedBody = chatRequestSchema.safeParse(rawBody || {});
  if (!parsedBody.success) {
    throw new ValidationError('Invalid assistant chat request payload.', parsedBody.error.errors);
  }

  const { message, confirm, pendingActionId } = parsedBody.data;
  const trimmedMessage = message.trim();
  const idempotencyKey =
    deps.headerIdempotencyKey || parsedBody.data.idempotencyKey || parsedBody.data.requestId || null;

  // Reject empty messages unless confirming/cancelling an existing pending action
  if (!trimmedMessage && !pendingActionId) {
    return {
      statusCode: 400,
      body: {
        requestId,
        answer: 'Please enter a message or task request before submitting.',
        route: 'none',
        evidence: [],
        toolCalls: [],
        needsConfirmation: false,
        pendingActionId: null,
        mutated: false,
        error: {
          code: 'EMPTY_INPUT',
          message: 'Message cannot be empty.',
        },
      },
    };
  }

  // Idempotency check (protects against duplicate writes on retries / double-clicks)
  const idemCheck = idempotencyService.beginIdempotentRequest(idempotencyKey, {
    message: trimmedMessage,
    confirm,
    pendingActionId,
  });
  if (idemCheck.hit) {
    logEvent({
      requestId,
      idempotencyKey,
      replayed: true,
      route: idemCheck.response.route,
      latencyMs: Date.now() - startedAt,
    });
    return {
      statusCode: 200,
      body: idemCheck.response,
    };
  }

  try {
    // Gate 1: Handle confirmation or cancellation of a pending destructive action
    if (pendingActionId) {
      emitProgress({ stage: 'confirmation', message: 'Processing destructive action confirmation...' });

      if (!confirm) {
        const cancelled = confirmationService.cancelPendingAction(pendingActionId);
        const responseBody = {
          requestId,
          answer: `Deletion cancelled. Task #${cancelled.taskId} ("${cancelled.taskTitle}") was kept unchanged.`,
          route: 'tool',
          evidence: [],
          toolCalls: [],
          needsConfirmation: false,
          pendingActionId: null,
          mutated: false,
          ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
        };
        idempotencyService.completeIdempotentRequest(idempotencyKey, responseBody);
        return { statusCode: 200, body: responseBody };
      }

      const execution = executeConfirmedDeletion(pendingActionId, {
        forceToolFailure: deps.forceToolFailure,
      });

      const responseBody = execution.ok
        ? {
            requestId,
            answer: `Deleted task #${execution.record.result.task.id}: "${execution.record.result.task.title}".`,
            route: 'tool',
            evidence: [],
            toolCalls: [execution.record],
            needsConfirmation: false,
            pendingActionId: null,
            mutated: true,
            ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
          }
        : {
            requestId,
            answer: `Unable to delete the task because the tool failed: ${execution.record.error}`,
            route: 'tool',
            evidence: [],
            toolCalls: [execution.record],
            needsConfirmation: false,
            pendingActionId: null,
            mutated: false,
            ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
          };

      idempotencyService.completeIdempotentRequest(idempotencyKey, responseBody);
      logEvent({
        requestId,
        route: 'tool',
        confirmedAction: pendingActionId,
        mutated: responseBody.mutated,
        latencyMs: Date.now() - startedAt,
      });
      return { statusCode: 200, body: responseBody };
    }

    const { client: llmClient, provider } = selectLlmClient(config, deps);

    // Step 1: Route classification
    emitProgress({ stage: 'routing', message: 'Classifying request intent...' });
    let routeDecision = { intent: 'kb', kbQuery: trimmedMessage, reason: 'Default' };
    try {
      const rawRoute = await llmClient.planRoute({
        message: trimmedMessage,
        systemPrompt: buildRouterPrompt(),
      });
      const validatedRoute = routerSchema.safeParse(rawRoute);
      if (validatedRoute.success) {
        routeDecision = validatedRoute.data;
      }
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      // Safe fallback if router emitted unparseable JSON
      routeDecision = { intent: 'kb', kbQuery: trimmedMessage, reason: 'Router parse fallback' };
    }

    // Short-circuit out-of-scope requests immediately
    if (routeDecision.intent === 'none') {
      const responseBody = {
        requestId,
        answer:
          'I cannot verify or answer that request because it falls outside our team task manager and local knowledge base. Try asking about team task policies or managing your tasks.',
        route: 'none',
        evidence: [],
        toolCalls: [],
        needsConfirmation: false,
        pendingActionId: null,
        mutated: false,
        ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
      };
      idempotencyService.completeIdempotentRequest(idempotencyKey, responseBody);
      logEvent({
        requestId,
        provider,
        route: 'none',
        latencyMs: Date.now() - startedAt,
      });
      return { statusCode: 200, body: responseBody };
    }

    // Step 2: Conditional KB Retrieval + Relevance Threshold Gate
    let acceptedDocs = [];
    let topScore = 0;
    if (routeDecision.intent === 'kb' || routeDecision.intent === 'both') {
      emitProgress({ stage: 'retrieval', message: 'Searching team knowledge base...' });
      const retrieval = retrieveRelevantDocs(routeDecision.kbQuery || trimmedMessage, {
        threshold: config.relevanceThreshold,
        topK: 3,
      });
      acceptedDocs = retrieval.accepted;
      topScore = retrieval.topScore;

      // For pure KB questions, never invoke synthesis LLM if nothing met the threshold
      if (routeDecision.intent === 'kb' && acceptedDocs.length === 0) {
        const responseBody = {
          requestId,
          answer: `I cannot verify an answer to that from the team knowledge base (highest match score ${topScore.toFixed(
            2
          )} is below our relevance threshold of ${config.relevanceThreshold}). I can only answer questions backed by our local task-management policy documents.`,
          route: 'none',
          evidence: [],
          toolCalls: [],
          needsConfirmation: false,
          pendingActionId: null,
          mutated: false,
          ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
        };
        idempotencyService.completeIdempotentRequest(idempotencyKey, responseBody);
        logEvent({
          requestId,
          provider,
          route: 'none',
          intendedRoute: 'kb',
          topRetrievalScore: topScore,
          threshold: config.relevanceThreshold,
          latencyMs: Date.now() - startedAt,
        });
        return { statusCode: 200, body: responseBody };
      }
    }

    // Step 3: Grounded Synthesis / Tool Execution Loop
    const today = new Date().toISOString().slice(0, 10);
    const systemPrompt = buildExecutionPrompt({
      today,
      acceptedDocs,
      intent: routeDecision.intent,
    });
    const tools =
      routeDecision.intent === 'tool' || routeDecision.intent === 'both' ? TOOL_DEFINITIONS : [];

    const conversation = [{ role: 'user', content: trimmedMessage }];
    const recordedToolCalls = [];
    let mutated = false;
    let finalAnswer = '';

    for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
      emitProgress({
        stage: tools.length > 0 ? 'reasoning' : 'synthesizing',
        message: step === 0 ? 'Reasoning with model...' : 'Synthesizing grounded response...',
      });

      const llmResponse = await llmClient.chatStep({
        systemPrompt,
        messages: conversation,
        tools,
      });

      if (!llmResponse.toolCalls || llmResponse.toolCalls.length === 0) {
        finalAnswer = llmResponse.text || '';
        break;
      }

      appendAssistantTurn(conversation, llmResponse);

      for (const tc of llmResponse.toolCalls) {
        emitProgress({ stage: 'tool', message: `Running tool ${tc.name}...` });
        const outcome = executeToolCall(tc.name, tc.arguments, {
          forceToolFailure: deps.forceToolFailure,
        });
        recordedToolCalls.push(outcome.record);

        if (outcome.mutated) {
          mutated = true;
        }

        // Destructive action intercepts before completing turn
        if (outcome.needsConfirmation && outcome.pendingAction) {
          const pa = outcome.pendingAction;
          const confirmBody = {
            requestId,
            answer: `Confirmation required: Are you sure you want to delete task #${pa.taskId} ("${pa.taskTitle}")? This action cannot be undone.`,
            route: acceptedDocs.length > 0 ? 'both' : 'tool',
            evidence: formatEvidence(acceptedDocs),
            toolCalls: recordedToolCalls,
            needsConfirmation: true,
            pendingActionId: pa.pendingActionId,
            pendingAction: pa,
            mutated: false,
            ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
          };
          idempotencyService.completeIdempotentRequest(idempotencyKey, confirmBody);
          logEvent({
            requestId,
            provider,
            route: confirmBody.route,
            needsConfirmation: true,
            toolCalls: recordedToolCalls.map((t) => ({ name: t.name, status: t.status })),
            latencyMs: Date.now() - startedAt,
          });
          return { statusCode: 200, body: confirmBody };
        }

        appendToolResult(conversation, tc, outcome.record);
      }
    }

    // Hard grounding safeguard when a simulated or fatal tool failure occurred
    const failedTools = recordedToolCalls.filter((t) => t.status === 'error');
    if (failedTools.length > 0 && !mutated) {
      const errorSummary = failedTools.map((t) => `${t.name}: ${t.error}`).join('; ');
      if (!finalAnswer || !finalAnswer.toLowerCase().includes('fail') && !finalAnswer.toLowerCase().includes('error') && !finalAnswer.toLowerCase().includes('not found') && !finalAnswer.toLowerCase().includes('ambiguous')) {
        finalAnswer = `I could not complete the task operation due to a tool error: ${errorSummary}`;
      }
    }

    if (!finalAnswer) {
      finalAnswer =
        'I completed the step, though no additional explanation was returned by the model.';
    }

    let finalRoute = routeDecision.intent;
    if (routeDecision.intent === 'both') {
      if (acceptedDocs.length > 0 && recordedToolCalls.length > 0) finalRoute = 'both';
      else if (acceptedDocs.length > 0) finalRoute = 'kb';
      else if (recordedToolCalls.length > 0) finalRoute = 'tool';
      else finalRoute = 'none';
    }

    const responseBody = {
      requestId,
      answer: finalAnswer,
      route: finalRoute,
      evidence: formatEvidence(acceptedDocs),
      toolCalls: recordedToolCalls,
      needsConfirmation: false,
      pendingActionId: null,
      mutated,
      ...(idempotencyKey ? { idempotencyKey, replayed: false } : {}),
    };

    idempotencyService.completeIdempotentRequest(idempotencyKey, responseBody);
    logEvent({
      requestId,
      provider,
      route: finalRoute,
      topRetrievalScore: topScore,
      acceptedEvidenceIds: acceptedDocs.map((d) => d.id),
      toolCalls: recordedToolCalls.map((t) => ({ name: t.name, status: t.status })),
      mutated,
      latencyMs: Date.now() - startedAt,
    });

    return { statusCode: 200, body: responseBody };
  } catch (err) {
    idempotencyService.abortIdempotentRequest(idempotencyKey);

    if (err instanceof ServiceUnavailableError) {
      logEvent({
        requestId,
        route: 'none',
        error: err.message,
        latencyMs: Date.now() - startedAt,
      });
      return {
        statusCode: 503,
        body: {
          requestId,
          answer: `The AI assistant could not reach the language model provider right now (${err.message}). Your tasks were not modified; please check your LLM configuration or try again.`,
          route: 'none',
          evidence: [],
          toolCalls: [],
          needsConfirmation: false,
          pendingActionId: null,
          mutated: false,
          error: {
            code: err.details?.code || err.code,
            message: err.message,
          },
        },
      };
    }

    throw err;
  }
}
