import { z } from 'zod';
import { getConfig } from '../config/env.js';
import * as taskService from './taskService.js';
import * as confirmationService from './confirmationService.js';
import { ValidationError } from '../utils/errors.js';

export const TOOL_DEFINITIONS = [
  {
    name: 'list_tasks',
    description:
      'List tasks from the task store with optional filtering by status, priority, dueBefore (YYYY-MM-DD), or text search q.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'in_progress', 'completed'],
          description: 'Filter by task status.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Filter by task priority.',
        },
        dueBefore: {
          type: 'string',
          description: 'Optional YYYY-MM-DD inclusive upper bound on task dueDate.',
        },
        q: {
          type: 'string',
          description: 'Case-insensitive keyword search across task title and description.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_task',
    description: 'Fetch a single task by its exact numeric string id.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Exact task id (e.g. "1", "3").',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_task',
    description:
      'Create a new task. Requires title and description; priority, dueDate (YYYY-MM-DD), and status are optional.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Concise action-oriented task title.' },
        description: { type: 'string', description: 'Clear task description.' },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Task priority level.',
        },
        dueDate: {
          type: 'string',
          description: 'Optional due date in YYYY-MM-DD format.',
        },
        status: {
          type: 'string',
          enum: ['pending', 'in_progress', 'completed'],
          description: 'Initial task status (defaults to pending).',
        },
      },
      required: ['title', 'description'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_task',
    description:
      'Update known fields (title, description, status, priority, dueDate) on an existing task identified by id.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Exact task id to update.',
        },
        fields: {
          type: 'object',
          description: 'Fields to update.',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
            dueDate: { type: ['string', 'null'] },
          },
          additionalProperties: false,
        },
      },
      required: ['id', 'fields'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_task',
    description:
      'Request deletion of a specific task by id. Destructive: creates a pending confirmation request first rather than deleting immediately.',
    parameters: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'Exact task id to delete.',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

const listArgsSchema = z
  .object({
    status: z.enum(taskService.TASK_STATUSES).optional(),
    priority: z.enum(taskService.TASK_PRIORITIES).optional(),
    dueBefore: z.string().optional(),
    q: z.string().optional(),
  })
  .strict();

const getArgsSchema = z
  .object({
    id: z.string().trim().min(1, 'Task id is required.'),
  })
  .strict();

const createArgsSchema = z
  .object({
    title: z.string().trim().min(1, 'title is required.'),
    description: z.string().trim().min(1, 'description is required.'),
    priority: z.enum(taskService.TASK_PRIORITIES).optional(),
    dueDate: z.union([z.string(), z.null()]).optional(),
    status: z.enum(taskService.TASK_STATUSES).optional(),
  })
  .strict();

const updateArgsSchema = z
  .object({
    id: z.string().trim().min(1, 'Task id is required.'),
    fields: z.record(z.any()),
  })
  .strict();

const deleteArgsSchema = z
  .object({
    id: z.string().trim().min(1, 'Task id is required.'),
  })
  .strict();

function resolveAmbiguousReferenceIfText(rawId) {
  const trimmed = String(rawId || '').trim();
  // Purely numeric IDs are always resolved directly by exact id
  if (/^\d+$/.test(trimmed)) {
    return { exactId: trimmed };
  }
  // Support "task 3" or "#3" if LLM passed that
  const hashMatch = trimmed.match(/^(?:task\s*#?\s*|#)(\d+)$/i);
  if (hashMatch) {
    return { exactId: hashMatch[1] };
  }

  // Otherwise check text match against existing tasks to detect ambiguity safely
  let search = taskService.listTasks({ q: trimmed });
  if (search.tasks.length === 0) {
    const queryWords = trimmed
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !['the', 'task', 'tasks', 'this', 'that', 'item'].includes(w));
    if (queryWords.length > 0) {
      const all = taskService.listTasks({ limit: 100 }).tasks;
      search = {
        tasks: all.filter((task) => {
          const hay = `${task.title} ${task.description}`.toLowerCase();
          return queryWords.some((word) => hay.includes(word));
        }),
      };
    }
  }
  if (search.tasks.length === 1) {
    return { exactId: search.tasks[0].id };
  }
  if (search.tasks.length > 1) {
    return {
      ambiguous: search.tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority })),
    };
  }
  return { exactId: trimmed };
}

/**
 * Executes an assistant tool call through the Part A task service layer.
 * For destructive `delete_task`, stages a pending confirmation action instead
 * of mutating state directly.
 */
export function executeToolCall(name, rawArgs = {}, options = {}) {
  const cfg = getConfig();
  const forceFailure = options.forceToolFailure ?? cfg.forceToolFailure;
  const safeArgs = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  if (forceFailure) {
    return {
      ok: false,
      mutated: false,
      needsConfirmation: false,
      record: {
        name,
        arguments: safeArgs,
        status: 'error',
        error: `Simulated tool failure (FORCE_TOOL_FAILURE=true) while executing ${name}.`,
      },
    };
  }

  try {
    switch (name) {
      case 'list_tasks': {
        const args = listArgsSchema.parse(safeArgs);
        const result = taskService.listTasks(args);
        return {
          ok: true,
          mutated: false,
          needsConfirmation: false,
          record: {
            name,
            arguments: args,
            status: 'ok',
            result: {
              count: result.tasks.length,
              tasks: result.tasks,
            },
          },
        };
      }

      case 'get_task': {
        const args = getArgsSchema.parse(safeArgs);
        const resolved = resolveAmbiguousReferenceIfText(args.id);
        if (resolved.ambiguous) {
          return {
            ok: false,
            mutated: false,
            needsConfirmation: false,
            record: {
              name,
              arguments: args,
              status: 'error',
              error: `Ambiguous task reference "${args.id}" matched multiple tasks: ${resolved.ambiguous
                .map((t) => `#${t.id} "${t.title}"`)
                .join(', ')}. Please specify a valid task id.`,
              candidates: resolved.ambiguous,
            },
          };
        }
        const task = taskService.getTaskById(resolved.exactId);
        return {
          ok: true,
          mutated: false,
          needsConfirmation: false,
          record: {
            name,
            arguments: { id: resolved.exactId },
            status: 'ok',
            result: { task },
          },
        };
      }

      case 'create_task': {
        const args = createArgsSchema.parse(safeArgs);
        const created = taskService.createTask(args, { createdBy: 'assistant' });
        return {
          ok: true,
          mutated: true,
          needsConfirmation: false,
          record: {
            name,
            arguments: args,
            status: 'ok',
            result: { task: created },
          },
        };
      }

      case 'update_task': {
        const args = updateArgsSchema.parse(safeArgs);
        const resolved = resolveAmbiguousReferenceIfText(args.id);
        if (resolved.ambiguous) {
          return {
            ok: false,
            mutated: false,
            needsConfirmation: false,
            record: {
              name,
              arguments: args,
              status: 'error',
              error: `Ambiguous task reference "${args.id}" matched multiple tasks: ${resolved.ambiguous
                .map((t) => `#${t.id} "${t.title}"`)
                .join(', ')}. Please specify which task id to update.`,
              candidates: resolved.ambiguous,
            },
          };
        }
        const updated = taskService.updateTask(resolved.exactId, args.fields);
        return {
          ok: true,
          mutated: true,
          needsConfirmation: false,
          record: {
            name,
            arguments: { id: resolved.exactId, fields: args.fields },
            status: 'ok',
            result: { task: updated },
          },
        };
      }

      case 'delete_task': {
        const args = deleteArgsSchema.parse(safeArgs);
        const resolved = resolveAmbiguousReferenceIfText(args.id);
        if (resolved.ambiguous) {
          return {
            ok: false,
            mutated: false,
            needsConfirmation: false,
            record: {
              name,
              arguments: args,
              status: 'error',
              error: `Ambiguous task reference "${args.id}" matched ${resolved.ambiguous.length} tasks: ${resolved.ambiguous
                .map((t) => `#${t.id} "${t.title}"`)
                .join(', ')}. Ask the user which specific task id to delete.`,
              candidates: resolved.ambiguous,
            },
          };
        }

        // Verify the task exists before requesting confirmation
        const target = taskService.getTaskById(resolved.exactId);
        const pending = confirmationService.createPendingAction({
          type: 'delete_task',
          taskId: target.id,
          taskTitle: target.title,
          summary: `Delete task #${target.id}: "${target.title}"`,
        });

        return {
          ok: true,
          mutated: false,
          needsConfirmation: true,
          pendingAction: {
            pendingActionId: pending.id,
            type: pending.type,
            taskId: target.id,
            taskTitle: target.title,
            summary: pending.summary,
          },
          record: {
            name,
            arguments: { id: target.id },
            status: 'pending_confirmation',
            result: {
              pendingActionId: pending.id,
              task: target,
              message: `Confirmation required before deleting task #${target.id} ("${target.title}").`,
            },
          },
        };
      }

      default:
        throw new ValidationError(`Unknown tool "${name}".`);
    }
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? `Invalid tool arguments for ${name}: ${err.errors.map((e) => `${e.path.join('.') || 'args'}: ${e.message}`).join('; ')}`
        : err.message || `Tool ${name} failed.`;
    return {
      ok: false,
      mutated: false,
      needsConfirmation: false,
      record: {
        name,
        arguments: safeArgs,
        status: 'error',
        error: message,
      },
    };
  }
}

/**
 * Executes a confirmed destructive action via the Part A task service layer.
 */
export function executeConfirmedDeletion(pendingActionId, options = {}) {
  const cfg = getConfig();
  const forceFailure = options.forceToolFailure ?? cfg.forceToolFailure;
  const action = confirmationService.consumePendingAction(pendingActionId);

  if (forceFailure) {
    return {
      ok: false,
      mutated: false,
      record: {
        name: 'delete_task',
        arguments: { id: action.taskId },
        status: 'error',
        error: 'Simulated tool failure (FORCE_TOOL_FAILURE=true) while executing confirmed delete_task.',
      },
    };
  }

  const deleted = taskService.deleteTask(action.taskId);
  return {
    ok: true,
    mutated: true,
    record: {
      name: 'delete_task',
      arguments: { id: action.taskId },
      status: 'ok',
      result: { deleted: true, task: deleted },
    },
  };
}
