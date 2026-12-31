import { z } from 'zod';
import { NotFoundError, ValidationError } from '../utils/errors.js';

export const TASK_STATUSES = ['pending', 'in_progress', 'completed'];
export const TASK_PRIORITIES = ['low', 'medium', 'high'];
export const TASK_CREATORS = ['user', 'assistant'];

const PRIORITY_RANK = {
  low: 1,
  medium: 2,
  high: 3,
};

function daysFromNow(offsetDays) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function hoursAgo(offsetHours) {
  const date = new Date();
  date.setUTCHours(date.getUTCHours() - offsetHours);
  return date.toISOString();
}

function normalizeDueDate(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ValidationError('dueDate must be a YYYY-MM-DD date string or null.');
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
      throw new ValidationError(`dueDate "${value}" is not a valid calendar date.`);
    }
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`dueDate "${value}" is not a valid date.`);
  }
  return parsed.toISOString().slice(0, 10);
}

const createTaskSchema = z
  .object({
    title: z
      .string({ required_error: 'title is required.' })
      .trim()
      .min(1, 'title is required and cannot be empty.')
      .max(160, 'title must be at most 160 characters.'),
    description: z
      .string({ required_error: 'description is required.' })
      .trim()
      .min(1, 'description is required and cannot be empty.')
      .max(2000, 'description must be at most 2000 characters.'),
    status: z.enum(TASK_STATUSES).optional().default('pending'),
    priority: z.enum(TASK_PRIORITIES).optional().default('medium'),
    dueDate: z.union([z.string(), z.null()]).optional(),
    createdBy: z.enum(TASK_CREATORS).optional(),
  })
  .strict();

const updateTaskSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'title cannot be empty.')
      .max(160, 'title must be at most 160 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .min(1, 'description cannot be empty.')
      .max(2000, 'description must be at most 2000 characters.')
      .optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueDate: z.union([z.string(), z.null()]).optional(),
  })
  .strict();

function buildInitialTasks() {
  return [
    {
      id: '1',
      title: 'Fix OAuth login redirect loop',
      description:
        'Investigate why returning users hit a 401 redirect loop on SSO callback and restore session cookie persistence.',
      status: 'in_progress',
      priority: 'high',
      dueDate: daysFromNow(2),
      createdAt: hoursAgo(36),
      updatedAt: hoursAgo(4),
      createdBy: 'user',
    },
    {
      id: '2',
      title: 'Prepare Q4 sprint capacity sheet',
      description:
        'Collect engineering availability and velocity estimates for upcoming planning review.',
      status: 'pending',
      priority: 'medium',
      dueDate: daysFromNow(5),
      createdAt: hoursAgo(30),
      updatedAt: hoursAgo(30),
      createdBy: 'user',
    },
    {
      id: '3',
      title: 'Clean up deprecated webhook payload docs',
      description:
        'Remove legacy v1 webhook fields from the developer onboarding markdown reference.',
      status: 'pending',
      priority: 'low',
      dueDate: daysFromNow(10),
      createdAt: hoursAgo(24),
      updatedAt: hoursAgo(24),
      createdBy: 'user',
    },
    {
      id: '4',
      title: 'Add rate limiting to login endpoint',
      description:
        'Apply sliding-window throttling on POST /auth/login to mitigate credential stuffing attempts.',
      status: 'pending',
      priority: 'high',
      dueDate: daysFromNow(3),
      createdAt: hoursAgo(18),
      updatedAt: hoursAgo(18),
      createdBy: 'user',
    },
    {
      id: '5',
      title: 'Review database connection pool metrics',
      description:
        'Audit p95 checkout service query latency and update alert thresholds in Grafana.',
      status: 'completed',
      priority: 'medium',
      dueDate: daysFromNow(-1),
      createdAt: hoursAgo(48),
      updatedAt: hoursAgo(6),
      createdBy: 'user',
    },
    {
      id: '6',
      title: 'Resolve mobile checkout alignment glitch',
      description:
        'Fix sticky footer overlap on 375px viewports in the cart summary drawer.',
      status: 'in_progress',
      priority: 'high',
      dueDate: daysFromNow(1),
      createdAt: hoursAgo(12),
      updatedAt: hoursAgo(2),
      createdBy: 'assistant',
    },
  ];
}

let tasks = buildInitialTasks();
let nextNumericId = 7;

function cloneTask(task) {
  return { ...task };
}

/**
 * Resets the in-memory task store to its deterministic seed state (intended for tests).
 */
export function resetTaskStore(customTasks = null) {
  if (Array.isArray(customTasks)) {
    tasks = customTasks.map((t) => ({ ...t }));
    const maxId = tasks.reduce((max, t) => Math.max(max, Number(t.id) || 0), 0);
    nextNumericId = maxId + 1;
    return;
  }
  tasks = buildInitialTasks();
  nextNumericId = 7;
}

/**
 * Lists tasks with optional filtering, sorting, and pagination.
 */
export function listTasks(filters = {}) {
  const {
    status,
    priority,
    q,
    dueBefore,
    sortBy = 'createdAt',
    sortOrder = 'desc',
    page = 1,
    limit = 50,
  } = filters;

  if (status !== undefined && status !== '' && !TASK_STATUSES.includes(status)) {
    throw new ValidationError(`Invalid status filter "${status}". Expected one of: ${TASK_STATUSES.join(', ')}.`);
  }
  if (priority !== undefined && priority !== '' && !TASK_PRIORITIES.includes(priority)) {
    throw new ValidationError(`Invalid priority filter "${priority}". Expected one of: ${TASK_PRIORITIES.join(', ')}.`);
  }

  const normalizedDueBefore = dueBefore ? normalizeDueDate(String(dueBefore)) : null;

  const allowedSortFields = ['createdAt', 'updatedAt', 'dueDate', 'priority'];
  if (!allowedSortFields.includes(sortBy)) {
    throw new ValidationError(`Invalid sortBy "${sortBy}". Expected one of: ${allowedSortFields.join(', ')}.`);
  }
  if (!['asc', 'desc'].includes(sortOrder)) {
    throw new ValidationError(`Invalid sortOrder "${sortOrder}". Expected "asc" or "desc".`);
  }

  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  if (!Number.isInteger(parsedPage) || parsedPage < 1) {
    throw new ValidationError('page must be a positive integer.');
  }
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
    throw new ValidationError('limit must be an integer between 1 and 100.');
  }

  const searchTerm = typeof q === 'string' ? q.trim().toLowerCase() : '';

  const filtered = tasks.filter((task) => {
    if (status && task.status !== status) return false;
    if (priority && task.priority !== priority) return false;
    if (normalizedDueBefore) {
      if (!task.dueDate || task.dueDate > normalizedDueBefore) return false;
    }
    if (searchTerm) {
      const haystack = `${task.id} ${task.title} ${task.description}`.toLowerCase();
      if (!haystack.includes(searchTerm)) return false;
    }
    return true;
  });

  const direction = sortOrder === 'asc' ? 1 : -1;
  const sorted = [...filtered].sort((a, b) => {
    if (sortBy === 'priority') {
      return (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * direction;
    }
    if (sortBy === 'dueDate') {
      if (!a.dueDate && !b.dueDate) return 0;
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate) * direction;
    }
    return String(a[sortBy]).localeCompare(String(b[sortBy])) * direction;
  });

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / parsedLimit));
  const offset = (parsedPage - 1) * parsedLimit;
  const paged = sorted.slice(offset, offset + parsedLimit);
  const highPriority = sorted.filter((task) => task.priority === 'high').length;
  const assistantCreated = sorted.filter((task) => task.createdBy === 'assistant').length;

  return {
    tasks: paged.map(cloneTask),
    meta: {
      total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages,
      summary: {
        total,
        highPriority,
        assistantCreated,
      },
    },
  };
}

/**
 * Fetches a single task by id or throws NotFoundError.
 */
export function getTaskById(id) {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) {
    throw new ValidationError('Task id is required.');
  }
  const found = tasks.find((task) => task.id === normalizedId);
  if (!found) {
    throw new NotFoundError(`Task with id "${normalizedId}" was not found.`);
  }
  return cloneTask(found);
}

/**
 * Validates and creates a new in-memory task.
 */
export function createTask(payload, options = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ValidationError('Request body must be a JSON object.');
  }
  const parsed = createTaskSchema.parse(payload);
  const dueDate = normalizeDueDate(parsed.dueDate);
  const now = new Date().toISOString();

  const task = {
    id: String(nextNumericId++),
    title: parsed.title,
    description: parsed.description,
    status: parsed.status,
    priority: parsed.priority,
    dueDate,
    createdAt: now,
    updatedAt: now,
    createdBy: options.createdBy || parsed.createdBy || 'user',
  };

  tasks.push(task);
  return cloneTask(task);
}

/**
 * Validates and updates an existing task using only allowed fields.
 */
export function updateTask(id, payload) {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) {
    throw new ValidationError('Task id is required.');
  }
  const index = tasks.findIndex((task) => task.id === normalizedId);
  if (index === -1) {
    throw new NotFoundError(`Task with id "${normalizedId}" was not found.`);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ValidationError('Update payload must be a JSON object.');
  }

  const parsed = updateTaskSchema.parse(payload);
  const keys = Object.keys(parsed);
  if (keys.length === 0) {
    throw new ValidationError(
      'Provide at least one field to update: title, description, status, priority, or dueDate.'
    );
  }

  const existing = tasks[index];
  const updated = {
    ...existing,
    ...parsed,
    ...(Object.prototype.hasOwnProperty.call(parsed, 'dueDate')
      ? { dueDate: normalizeDueDate(parsed.dueDate) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  tasks[index] = updated;
  return cloneTask(updated);
}

/**
 * Deletes an existing task by id and returns the deleted record.
 */
export function deleteTask(id) {
  const normalizedId = String(id ?? '').trim();
  if (!normalizedId) {
    throw new ValidationError('Task id is required.');
  }
  const index = tasks.findIndex((task) => task.id === normalizedId);
  if (index === -1) {
    throw new NotFoundError(`Task with id "${normalizedId}" was not found.`);
  }
  const [removed] = tasks.splice(index, 1);
  return cloneTask(removed);
}
