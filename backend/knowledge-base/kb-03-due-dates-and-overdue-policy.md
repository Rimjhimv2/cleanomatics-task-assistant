# Due-Date and Overdue Policy

Due dates help the team sequence urgent fixes and spot delivery slippage early.

## Target Due Dates by Priority
- **High priority:** Target resolution within 2 to 3 calendar days of creation.
- **Medium priority:** Target completion within the active sprint window (5 to 7 calendar days).
- **Low priority:** Schedule flexibly (10+ days) or omit the due date until picked up in sprint planning.

## Overdue Rules
- A task is considered **overdue** when its `dueDate` is strictly earlier than today AND its status is still `pending` or `in_progress`.
- Tasks marked `completed` are never counted as overdue, even if finished after their original target date.
- Any overdue `high` priority task must be escalated in standup and either resolved or re-scheduled within 24 hours.
