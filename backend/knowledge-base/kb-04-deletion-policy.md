# Task Deletion Policy

Deleting tasks removes historical context from our workspace, so deletion should be used sparingly.

## When to Delete vs Complete
- If work was finished, mark the task `completed` rather than deleting it so sprint history stays intact.
- Only delete tasks that are duplicates, accidental test entries, or cancelled work that was never started.

## Confirmation and Safety Rule
- Deleting a task through the AI assistant is a **destructive action** and requires explicit two-step user confirmation before execution.
- The assistant must identify the exact task ID and title first; if a user references an ambiguous phrase (such as multiple matching tasks), the assistant must ask which specific task ID to delete rather than guessing.
