import { ClipboardList, Plus } from 'lucide-react';

export function EmptyState({ hasFilters, onClearFilters, onCreateTask }) {
  return (
    <div className="state-box empty-state" role="status">
      <div className="state-icon">
        <ClipboardList size={28} />
      </div>
      <h3>{hasFilters ? 'No matching tasks found' : 'No tasks in the workspace yet'}</h3>
      <p>
        {hasFilters
          ? 'Try clearing your search query or adjusting the status and priority filters.'
          : 'Create your first task manually or ask the AI assistant to add one for you.'}
      </p>
      <div className="state-actions">
        {hasFilters ? (
          <button type="button" className="btn btn-secondary" onClick={onClearFilters}>
            Clear Filters
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onCreateTask}>
            <Plus size={16} />
            <span>Create Task</span>
          </button>
        )}
      </div>
    </div>
  );
}
