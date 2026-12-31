/**
 * Deterministic LLM adapter used for automated unit/integration tests and
 * explicit offline evaluation (`LLM_PROVIDER=deterministic`) without API keys.
 * All retrieval, threshold checks, task tools, confirmation, and idempotency
 * gates still run identically through the real backend services.
 */
function addDaysIso(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function classifyDeterministicRoute(message) {
  const lower = message.toLowerCase();

  const hasTaskVerb =
    /\b(show|list|get|find|check|create|add|make|new|update|edit|change|mark|complete|delete|remove)\b/.test(
      lower
    ) && /\b(task|tasks|bug|item|todo|work)\b/.test(lower);

  const asksPolicy =
    /\b(policy|policies|priority|priorities|difference|mean|meaning|lifecycle|status|overdue|due[- ]date|deletion|delete rule|title|guideline|write a good)\b/.test(
      lower
    );

  const clearlyUnrelated =
    /\b(weather|temperature|forecast|stock|cricket|movie|recipe|capital of|joke|refund)\b/.test(lower) &&
    !hasTaskVerb;

  if (clearlyUnrelated) {
    // Let policy-phrased questions (e.g. "refund policy") hit KB threshold check so real score rejection happens
    if (/\bpolicy\b/.test(lower)) {
      return { intent: 'kb', kbQuery: message, reason: 'Policy query routed to KB threshold check.' };
    }
    return { intent: 'none', kbQuery: null, reason: 'Out-of-scope query unrelated to tasks or team policies.' };
  }

  if (hasTaskVerb && asksPolicy) {
    return {
      intent: 'both',
      kbQuery: message,
      reason: 'Combined task action and team policy question.',
    };
  }
  if (hasTaskVerb) {
    return { intent: 'tool', kbQuery: null, reason: 'Task management operation.' };
  }
  if (asksPolicy) {
    return { intent: 'kb', kbQuery: message, reason: 'Team knowledge base policy question.' };
  }
  return { intent: 'kb', kbQuery: message, reason: 'Fallback KB lookup with threshold verification.' };
}

function inferPriorityFromMessageAndEvidence(message, evidenceText) {
  const lower = message.toLowerCase();
  if (/\bhigh\b/.test(lower)) return 'high';
  if (/\blow\b/.test(lower)) return 'low';
  if (/\bmedium\b/.test(lower)) return 'medium';

  if (/\b(login|auth|sso|security|outage|crash|checkout|payment|blocker)\b/.test(lower)) {
    if (evidenceText.toLowerCase().includes('high')) {
      return 'high';
    }
    return 'high';
  }
  return 'medium';
}

function extractEvidenceBlocks(systemPrompt) {
  const kbSectionMatch = systemPrompt.match(/===BEGIN_KB===\n([\s\S]*?)\n===END_KB===/);
  if (!kbSectionMatch) return [];

  const kbText = kbSectionMatch[1];
  const blocks = [];
  const regex =
    /\[EVIDENCE:([^\]]+)\]\s*\([^\n]*\)\n([\s\S]*?)(?=\n\[EVIDENCE:|$)/g;
  let match;
  while ((match = regex.exec(kbText)) !== null) {
    blocks.push({ id: match[1].trim(), text: match[2].trim() });
  }
  return blocks;
}

export function createDeterministicLlmClient() {
  return {
    async planRoute({ message }) {
      return classifyDeterministicRoute(message);
    },

    async chatStep({ systemPrompt, messages, tools }) {
      const lastMsg = messages[messages.length - 1];

      // Second turn after tool responses: synthesize grounded reply
      if (lastMsg?.role === 'tool') {
        const toolResults = [];
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i].role === 'tool') {
            toolResults.unshift(messages[i]);
          } else {
            break;
          }
        }

        const errors = toolResults.filter((t) => t.content?.status === 'error');
        if (errors.length > 0) {
          return {
            text: `I could not complete the request because a tool error occurred: ${errors
              .map((e) => e.content.error)
              .join(' ')}`,
            toolCalls: [],
          };
        }

        const parts = [];
        for (const t of toolResults) {
          const name = t.name;
          const res = t.content?.result;
          if (name === 'list_tasks') {
            const list = res?.tasks || [];
            if (list.length === 0) {
              parts.push('No matching tasks were found in the workspace.');
            } else {
              const summary = list
                .map(
                  (task) =>
                    `- #${task.id}: ${task.title} [${task.priority} priority, ${task.status}${
                      task.dueDate ? `, due ${task.dueDate}` : ''
                    }]`
                )
                .join('\n');
              parts.push(`Found ${list.length} matching task(s):\n${summary}`);
            }
          } else if (name === 'get_task' && res?.task) {
            const task = res.task;
            parts.push(
              `Task #${task.id}: "${task.title}" (${task.priority} priority, ${task.status}${
                task.dueDate ? `, due ${task.dueDate}` : ''
              }).`
            );
          } else if (name === 'create_task' && res?.task) {
            const task = res.task;
            parts.push(
              `Created task #${task.id}: "${task.title}" with ${task.priority} priority (status: ${task.status}, createdBy: ${task.createdBy}).`
            );
          } else if (name === 'update_task' && res?.task) {
            const task = res.task;
            parts.push(
              `Updated task #${task.id}: "${task.title}" is now ${task.status} (${task.priority} priority).`
            );
          }
        }

        const kbEvidence = extractEvidenceBlocks(systemPrompt);
        if (kbEvidence.length > 0) {
          const primary = kbEvidence[0];
          const contentLines = primary.text
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('#'));
          const triageLine =
            contentLines.find((l) => /triage rule/i.test(l)) ||
            contentLines.find((l) => /login|high priority/i.test(l)) ||
            contentLines[0];
          parts.push(
            `Policy justification (${primary.id}): ${
              triageLine
                ? triageLine.replace(/^[-*]\s*/, '').replace(/`/g, '').replace(/\*\*/g, '')
                : ''
            }`
          );
        }

        return {
          text: parts.join('\n\n') || 'Completed the requested task operation.',
          toolCalls: [],
        };
      }

      // First turn: if no tools passed (pure KB synthesis)
      if (!tools || tools.length === 0) {
        const evidenceLines = extractEvidenceBlocks(systemPrompt);

        if (evidenceLines.length === 0) {
          return {
            text: 'I cannot verify this from the team knowledge base because no retrieved document met the relevance threshold.',
            toolCalls: [],
          };
        }

        const userText = String(lastMsg?.content || '').toLowerCase();
        const primary = evidenceLines[0];
        const paragraphs = primary.text
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('# '));

        let picked = paragraphs.slice(0, 6).join(' ');
        if (userText.includes('difference') && userText.includes('medium') && userText.includes('high')) {
          const diffIdx = paragraphs.findIndex((p) => p.toLowerCase().includes('difference between'));
          if (diffIdx !== -1) {
            picked = paragraphs.slice(diffIdx + 1, diffIdx + 3).join(' ');
          }
        } else if (userText.includes('medium priority')) {
          const medIdx = paragraphs.findIndex((p) => p.toLowerCase().includes('## medium priority'));
          if (medIdx !== -1) {
            picked = paragraphs.slice(medIdx + 1, medIdx + 4).join(' ');
          }
        }

        return {
          text: `According to ${primary.id}: ${picked.replace(/\*\*/g, '')}`,
          toolCalls: [],
        };
      }

      // First turn with tools available
      const userMsg = String(lastMsg?.content || '').trim();
      const lower = userMsg.toLowerCase();

      // Delete flow
      if (/\b(delete|remove)\b/.test(lower)) {
        const idMatch = lower.match(/\btask\s*#?\s*(\d+)\b/) || lower.match(/#(\d+)\b/);
        if (idMatch) {
          return {
            text: '',
            toolCalls: [{ id: 'det_1', name: 'delete_task', arguments: { id: idMatch[1] } }],
          };
        }
        const topic = userMsg
          .replace(/\b(please|delete|remove|the|task|item)\b/gi, ' ')
          .trim();
        if (topic) {
          return {
            text: '',
            toolCalls: [{ id: 'det_1', name: 'delete_task', arguments: { id: topic } }],
          };
        }
        return {
          text: 'Please provide a valid task id to delete (for example: "Delete task 3").',
          toolCalls: [],
        };
      }

      // Create flow
      if (/\b(create|add|new)\b/.test(lower)) {
        const priority = inferPriorityFromMessageAndEvidence(userMsg, systemPrompt);
        const cleanAction = userMsg
          .replace(/^(please\s+)?(create|add|make)\s+(a\s+)?(new\s+)?task\s*(to|for|:)?\s*/i, '')
          .replace(/\s+and\s+tell\s+me\s+what\s+priority.*$/i, '')
          .trim();
        const title = cleanAction
          ? cleanAction.charAt(0).toUpperCase() + cleanAction.slice(1)
          : 'Follow up on requested work item';
        return {
          text: '',
          toolCalls: [
            {
              id: 'det_1',
              name: 'create_task',
              arguments: {
                title: title.slice(0, 120),
                description: `Created via AI assistant request: "${userMsg}"`,
                priority,
                status: 'pending',
                dueDate: priority === 'high' ? addDaysIso(2) : undefined,
              },
            },
          ],
        };
      }

      // Update flow
      if (/\b(update|edit|mark|change|complete)\b/.test(lower)) {
        const idMatch = lower.match(/\btask\s*#?\s*(\d+)\b/) || lower.match(/#(\d+)\b/);
        if (!idMatch) {
          return {
            text: 'Please specify a valid task id and the fields you want to update (for example: "Update task 2 status to completed").',
            toolCalls: [],
          };
        }
        const fields = {};
        if (/\bcompleted|done\b/.test(lower)) fields.status = 'completed';
        else if (/\bin[-_ ]progress\b/.test(lower)) fields.status = 'in_progress';
        else if (/\bpending\b/.test(lower)) fields.status = 'pending';

        if (/\bhigh\b/.test(lower)) fields.priority = 'high';
        else if (/\bmedium\b/.test(lower)) fields.priority = 'medium';
        else if (/\blow\b/.test(lower)) fields.priority = 'low';

        if (Object.keys(fields).length === 0) {
          return {
            text: `Please tell me which fields (status, priority, title, description, or dueDate) to update on task #${idMatch[1]}.`,
            toolCalls: [],
          };
        }

        return {
          text: '',
          toolCalls: [
            { id: 'det_1', name: 'update_task', arguments: { id: idMatch[1], fields } },
          ],
        };
      }

      // Get single task flow
      const getByIdMatch = lower.match(/\b(?:get|show|view|inspect)\s+task\s*#?\s*(\d+)\b/);
      if (getByIdMatch) {
        return {
          text: '',
          toolCalls: [{ id: 'det_1', name: 'get_task', arguments: { id: getByIdMatch[1] } }],
        };
      }

      // List tasks flow
      const args = {};
      if (/\bhigh\b/.test(lower)) args.priority = 'high';
      else if (/\bmedium\b/.test(lower)) args.priority = 'medium';
      else if (/\blow\b/.test(lower)) args.priority = 'low';

      if (/\bpending\b/.test(lower)) args.status = 'pending';
      else if (/\bin[-_ ]progress\b/.test(lower)) args.status = 'in_progress';
      else if (/\bcompleted\b/.test(lower)) args.status = 'completed';

      if (/\bthis week\b/.test(lower)) {
        args.dueBefore = addDaysIso(7);
      } else if (/\btoday\b/.test(lower)) {
        args.dueBefore = addDaysIso(0);
      }

      return {
        text: '',
        toolCalls: [{ id: 'det_1', name: 'list_tasks', arguments: args }],
      };
    },
  };
}
