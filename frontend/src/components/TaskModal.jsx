import { X } from 'lucide-react';
import { TaskForm } from './TaskForm.jsx';

export function TaskModal({
  isOpen,
  mode,
  initialTask,
  isSubmitting,
  serverError,
  onSubmit,
  onClose,
}) {
  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
      <div className="modal-card">
        <div className="modal-header">
          <h2 id="task-modal-title">{mode === 'edit' ? `Edit Task #${initialTask?.id}` : 'Create New Task'}</h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close modal"
          >
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <TaskForm
            initialTask={mode === 'edit' ? initialTask : null}
            isSubmitting={isSubmitting}
            serverError={serverError}
            onSubmit={onSubmit}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>
  );
}
