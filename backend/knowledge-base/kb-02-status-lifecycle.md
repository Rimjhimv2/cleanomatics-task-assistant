# Task Status Lifecycle

Every task moves through three standard states: `pending`, `in_progress`, and `completed`.

## Status Definitions
- `pending`: The task is defined and triaged in the backlog or sprint queue, waiting to be started.
- `in_progress`: A team member is actively working on the task. Each engineer should limit active `in_progress` high-priority tasks to avoid context switching.
- `completed`: Implementation is finished, verified locally or in staging, and ready for release.

## Allowed Transitions
- Normal flow: `pending` -> `in_progress` -> `completed`.
- Reopening: A `completed` task can move back to `in_progress` if QA or regression checks uncover an issue.
- New tasks created via the UI or AI assistant start as `pending` unless the user specifies `in_progress` or `completed`.
