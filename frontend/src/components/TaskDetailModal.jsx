import { Bot, Calendar, Clock, Pencil, Trash2, User, X } from 'lucide-react';

function formatTimestamp(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function TaskDetailModal({ task, onClose, onEdit, onDelete }) {
  if (!task) return null;
  const byAssistant = task.createdBy === 'assistant';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="detail-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <div className="task-badges">
            <span className="task-id">Task #{task.id}</span>
            <span className={`badge badge-priority-${task.priority}`}>{task.priority}</span>
            <span className={`badge badge-status-${task.status}`}>
              {task.status.replace('_', ' ')}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Close task details"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body detail-body">
          <h2 id="detail-modal-title" className="detail-title">
            {task.title}
          </h2>
          <p className="detail-description">{task.description}</p>

          <dl className="detail-grid">
            <div>
              <dt>Created By</dt>
              <dd className="detail-dd-inline">
                {byAssistant ? <Bot size={14} /> : <User size={14} />}
                <span>{byAssistant ? 'AI Assistant' : 'User'}</span>
              </dd>
            </div>
            <div>
              <dt>Due Date</dt>
              <dd className="detail-dd-inline">
                <Calendar size={14} />
                <span>{task.dueDate || 'Not set'}</span>
              </dd>
            </div>
            <div>
              <dt>Created At</dt>
              <dd className="detail-dd-inline">
                <Clock size={14} />
                <span>{formatTimestamp(task.createdAt)}</span>
              </dd>
            </div>
            <div>
              <dt>Last Updated</dt>
              <dd className="detail-dd-inline">
                <Clock size={14} />
                <span>{formatTimestamp(task.updatedAt)}</span>
              </dd>
            </div>
          </dl>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-danger-outline"
            onClick={() => {
              onClose();
              onDelete(task);
            }}
          >
            <Trash2 size={15} />
            <span>Delete</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onClose();
              onEdit(task);
            }}
          >
            <Pencil size={15} />
            <span>Edit Task</span>
          </button>
        </div>
      </div>
    </div>
  );
}
