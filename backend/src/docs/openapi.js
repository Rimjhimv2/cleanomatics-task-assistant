export function buildOpenApiSpec(port = 4000) {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Cleanomatics AI Task Management System API',
      version: '1.0.0',
      description:
        'In-memory REST API for task CRUD plus an Agentic AI assistant powered by local TF-IDF retrieval and tool calling over the same task service layer.',
    },
    servers: [
      {
        url: `http://localhost:${port}`,
        description: 'Local development server',
      },
    ],
    tags: [
      { name: 'Health', description: 'Service status and configuration summary' },
      { name: 'Tasks', description: 'In-memory task CRUD operations' },
      { name: 'Assistant', description: 'Agentic AI task & policy assistant' },
    ],
    components: {
      schemas: {
        Task: {
          type: 'object',
          properties: {
            id: { type: 'string', example: '1' },
            title: { type: 'string', example: 'Fix OAuth login redirect loop' },
            description: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
            dueDate: { type: 'string', nullable: true, format: 'date', example: '2026-11-01' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
            createdBy: { type: 'string', enum: ['user', 'assistant'] },
          },
        },
        CreateTaskInput: {
          type: 'object',
          required: ['title', 'description'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 160 },
            description: { type: 'string', minLength: 1, maxLength: 2000 },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'], default: 'pending' },
            priority: { type: 'string', enum: ['low', 'medium', 'high'], default: 'medium' },
            dueDate: { type: 'string', nullable: true, example: '2026-11-02' },
          },
        },
        UpdateTaskInput: {
          type: 'object',
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 160 },
            description: { type: 'string', minLength: 1, maxLength: 2000 },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
            dueDate: { type: 'string', nullable: true },
          },
        },
        AssistantChatInput: {
          type: 'object',
          properties: {
            message: {
              type: 'string',
              example: 'Create a task to fix the login bug and tell me what priority it should be',
            },
            confirm: { type: 'boolean', default: false },
            pendingActionId: { type: 'string', nullable: true, default: null },
            idempotencyKey: { type: 'string', nullable: true },
          },
        },
        AssistantChatResponse: {
          type: 'object',
          properties: {
            requestId: { type: 'string' },
            answer: { type: 'string' },
            route: { type: 'string', enum: ['kb', 'tool', 'both', 'none'] },
            evidence: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  title: { type: 'string' },
                  score: { type: 'number' },
                  snippet: { type: 'string' },
                },
              },
            },
            toolCalls: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  arguments: { type: 'object' },
                  status: { type: 'string' },
                  result: { type: 'object' },
                  error: { type: 'string' },
                },
              },
            },
            needsConfirmation: { type: 'boolean' },
            pendingActionId: { type: 'string', nullable: true },
            mutated: { type: 'boolean' },
          },
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
                details: {},
              },
            },
          },
        },
      },
    },
    paths: {
      '/api/health': {
        get: {
          tags: ['Health'],
          summary: 'Check API health and active configuration',
          responses: {
            200: { description: 'Service is running' },
          },
        },
      },
      '/api/tasks': {
        get: {
          tags: ['Tasks'],
          summary: 'List tasks with filtering, search, sorting, and pagination',
          parameters: [
            { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
            { name: 'priority', in: 'query', schema: { type: 'string', enum: ['low', 'medium', 'high'] } },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search text across title and description' },
            { name: 'dueBefore', in: 'query', schema: { type: 'string', format: 'date' } },
            { name: 'sortBy', in: 'query', schema: { type: 'string', enum: ['createdAt', 'updatedAt', 'dueDate', 'priority'] } },
            { name: 'sortOrder', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          ],
          responses: {
            200: { description: 'List of tasks and pagination metadata' },
            400: { description: 'Invalid query parameter' },
          },
        },
        post: {
          tags: ['Tasks'],
          summary: 'Create a new task',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CreateTaskInput' } },
            },
          },
          responses: {
            201: { description: 'Task created' },
            400: { description: 'Validation error' },
          },
        },
      },
      '/api/tasks/{id}': {
        get: {
          tags: ['Tasks'],
          summary: 'Get a task by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            200: { description: 'Task found' },
            404: { description: 'Task not found' },
          },
        },
        put: {
          tags: ['Tasks'],
          summary: 'Update an existing task',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/UpdateTaskInput' } },
            },
          },
          responses: {
            200: { description: 'Task updated' },
            400: { description: 'Validation error' },
            404: { description: 'Task not found' },
          },
        },
        delete: {
          tags: ['Tasks'],
          summary: 'Delete a task by ID',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            200: { description: 'Task deleted' },
            404: { description: 'Task not found' },
          },
        },
      },
      '/api/assistant/chat': {
        post: {
          tags: ['Assistant'],
          summary: 'Chat with the Agentic AI Task Assistant',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: false,
              schema: { type: 'string' },
              description: 'Optional idempotency key to prevent duplicate write actions on retries.',
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AssistantChatInput' } },
            },
          },
          responses: {
            200: {
              description: 'Assistant response with route, evidence, tool calls, and confirmation state',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/AssistantChatResponse' } },
              },
            },
            400: { description: 'Invalid or empty request' },
            409: { description: 'Idempotency conflict' },
            503: { description: 'LLM provider timeout or unavailable' },
          },
        },
      },
      '/api/assistant/chat/stream': {
        post: {
          tags: ['Assistant'],
          summary: 'Stream assistant reasoning status and response via SSE',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/AssistantChatInput' } },
            },
          },
          responses: {
            200: { description: 'Server-Sent Events stream ending with full JSON payload' },
          },
        },
      },
    },
  };
}
