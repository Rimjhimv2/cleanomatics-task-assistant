import { Bot, Calendar, Clock, Eye, Pencil, Trash2, User } from 'lucide-react';

const STATUS_LABELS = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
};

const PRIORITY_LABELS = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

function formatShortDate(iso) {
  if (!iso) return 'No due date';
  return new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function isOverdue(task) {
  if (!task.dueDate || task.status === 'completed') return false;
  const today = new Date().toISOString().slice(0, 10);
  return task.dueDate < today;
}

export function TaskCard({ task, onView, onEdit, onDelete }) {
  const overdue = isOverdue(task);
  const byAssistant = task.createdBy === 'assistant';

  return (
    <article className="task-card" aria-label={`Task ${task.id}: ${task.title}`}>
      <div className="task-card-top">
        <div className="task-badges">
          <span className="task-id">#{task.id}</span>
          <span className={`badge badge-priority-${task.priority}`}>
            {PRIORITY_LABELS[task.priority] || task.priority}
          </span>
          <span className={`badge badge-status-${task.status}`}>
            {STATUS_LABELS[task.status] || task.status}
          </span>
          <span
            className={`badge ${byAssistant ? 'badge-assistant' : 'badge-user'}`}
            title={byAssistant ? 'Created by AI Assistant' : 'Created by User'}
          >
            {byAssistant ? <Bot size={12} /> : <User size={12} />}
            <span>{byAssistant ? 'Assistant' : 'User'}</span>
          </span>
        </div>

        <div className="task-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onView(task)}
            title="View task details"
            aria-label={`View task ${task.title}`}
          >
            <Eye size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onEdit(task)}
            title="Edit task"
            aria-label={`Edit task ${task.title}`}
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={() => onDelete(task)}
            title="Delete task"
            aria-label={`Delete task ${task.title}`}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <h3 className="task-title" onClick={() => onView(task)}>
        {task.title}
      </h3>
      <p className="task-desc">{task.description}</p>

      <div className="task-meta">
        <span className={`meta-item ${overdue ? 'text-danger' : ''}`}>
          <Calendar size={13} />
          <span>
            {task.dueDate ? `Due ${formatShortDate(task.dueDate)}` : 'No due date'}
            {overdue ? ' (Overdue)' : ''}
          </span>
        </span>
        <span className="meta-item">
          <Clock size={13} />
          <span>Created {formatShortDate(task.createdAt)}</span>
        </span>
      </div>
    </article>
  );
}
