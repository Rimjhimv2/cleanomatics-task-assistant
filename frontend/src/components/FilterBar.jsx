import { RotateCcw, Search } from 'lucide-react';

export function FilterBar({
  searchInput,
  onSearchChange,
  statusFilter,
  onStatusChange,
  priorityFilter,
  onPriorityChange,
  sortBy,
  onSortByChange,
  sortOrder,
  onSortOrderChange,
  onResetFilters,
}) {
  const hasActiveFilters =
    searchInput.trim() !== '' ||
    statusFilter !== '' ||
    priorityFilter !== '' ||
    sortBy !== 'createdAt' ||
    sortOrder !== 'desc';

  return (
    <section className="filter-bar" aria-label="Task search and filters">
      <div className="search-input-wrap">
        <Search size={16} className="search-icon" aria-hidden="true" />
        <input
          type="search"
          className="input search-input"
          placeholder="Search tasks by title or description..."
          value={searchInput}
          onChange={(e) => onSearchChange(e.target.value)}
          aria-label="Search tasks"
        />
      </div>

      <div className="filter-controls">
        <select
          className="select"
          value={statusFilter}
          onChange={(e) => onStatusChange(e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In Progress</option>
          <option value="completed">Completed</option>
        </select>

        <select
          className="select"
          value={priorityFilter}
          onChange={(e) => onPriorityChange(e.target.value)}
          aria-label="Filter by priority"
        >
          <option value="">All Priorities</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <select
          className="select"
          value={`${sortBy}:${sortOrder}`}
          onChange={(e) => {
            const [field, order] = e.target.value.split(':');
            onSortByChange(field);
            onSortOrderChange(order);
          }}
          aria-label="Sort tasks"
        >
          <option value="createdAt:desc">Newest Created</option>
          <option value="createdAt:asc">Oldest Created</option>
          <option value="priority:desc">Highest Priority</option>
          <option value="priority:asc">Lowest Priority</option>
          <option value="dueDate:asc">Earliest Due Date</option>
          <option value="dueDate:desc">Latest Due Date</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onResetFilters}
            title="Reset all filters"
          >
            <RotateCcw size={14} />
            <span>Reset</span>
          </button>
        )}
      </div>
    </section>
  );
}
