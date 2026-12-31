import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createTask,
  deleteTask,
  fetchTasks,
  updateTask,
} from './api/tasksApi.js';
import { useDebounce } from './hooks/useDebounce.js';
import { Header } from './components/Header.jsx';
import { FilterBar } from './components/FilterBar.jsx';
import { TaskCard } from './components/TaskCard.jsx';
import { TaskModal } from './components/TaskModal.jsx';
import { TaskDetailModal } from './components/TaskDetailModal.jsx';
import { ConfirmDialog } from './components/ConfirmDialog.jsx';
import { EmptyState } from './components/EmptyState.jsx';
import { ErrorBanner } from './components/ErrorBanner.jsx';
import { LoadingState } from './components/LoadingState.jsx';
import { Pagination } from './components/Pagination.jsx';
import { AssistantPanel } from './components/AssistantPanel.jsx';

const PAGE_LIMIT = 6;

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('taskflow_theme') || 'light');
  const [tasks, setTasks] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: PAGE_LIMIT, totalPages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [listError, setListError] = useState('');

  // Filters, sorting, pagination
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 300);
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);

  // Modals & action states
  const [taskModalState, setTaskModalState] = useState({ open: false, mode: 'create', task: null });
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [detailTask, setDetailTask] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isAssistantOpenMobile, setIsAssistantOpenMobile] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('taskflow_theme', theme);
  }, [theme]);

  const loadTasks = useCallback(async () => {
    setIsLoading(true);
    setListError('');
    try {
      const result = await fetchTasks({
        q: debouncedSearch,
        status: statusFilter,
        priority: priorityFilter,
        sortBy,
        sortOrder,
        page,
        limit: PAGE_LIMIT,
      });
      setTasks(result.tasks || []);
      setMeta(result.meta || { total: 0, page: 1, limit: PAGE_LIMIT, totalPages: 1 });
    } catch (err) {
      setListError(err.message || 'Failed to load tasks.');
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, statusFilter, priorityFilter, sortBy, sortOrder, page]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statusFilter, priorityFilter, sortBy, sortOrder]);

  const taskStats = useMemo(() => {
    if (meta.summary) {
      return meta.summary;
    }
    const highPriority = tasks.filter((t) => t.priority === 'high').length;
    const assistantCreated = tasks.filter((t) => t.createdBy === 'assistant').length;
    return {
      total: meta.total ?? tasks.length,
      highPriority,
      assistantCreated,
    };
  }, [tasks, meta.total, meta.summary]);

  const hasFilters = Boolean(searchInput.trim() || statusFilter || priorityFilter);

  function handleResetFilters() {
    setSearchInput('');
    setStatusFilter('');
    setPriorityFilter('');
    setSortBy('createdAt');
    setSortOrder('desc');
    setPage(1);
  }

  function openCreateModal() {
    setFormError('');
    setTaskModalState({ open: true, mode: 'create', task: null });
  }

  function openEditModal(task) {
    setFormError('');
    setTaskModalState({ open: true, mode: 'edit', task });
  }

  async function handleFormSubmit(payload) {
    setFormSubmitting(true);
    setFormError('');
    try {
      if (taskModalState.mode === 'edit' && taskModalState.task) {
        await updateTask(taskModalState.task.id, payload);
      } else {
        await createTask(payload);
      }
      setTaskModalState({ open: false, mode: 'create', task: null });
      await loadTasks();
    } catch (err) {
      setFormError(err.message || 'Unable to save task.');
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteTask(deleteTarget.id);
      setDeleteTarget(null);
      await loadTasks();
    } catch (err) {
      setListError(err.message || 'Unable to delete task.');
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <div className="app-shell">
      <Header
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenCreate={openCreateModal}
        onToggleMobileAssistant={() => setIsAssistantOpenMobile((prev) => !prev)}
        isAssistantOpenMobile={isAssistantOpenMobile}
        taskStats={taskStats}
      />

      <main className="workspace-grid">
        <section
          className={`board-column ${isAssistantOpenMobile ? 'hidden-mobile' : ''}`}
          aria-label="Task dashboard"
        >
          <FilterBar
            searchInput={searchInput}
            onSearchChange={setSearchInput}
            statusFilter={statusFilter}
            onStatusChange={setStatusFilter}
            priorityFilter={priorityFilter}
            onPriorityChange={setPriorityFilter}
            sortBy={sortBy}
            onSortByChange={setSortBy}
            sortOrder={sortOrder}
            onSortOrderChange={setSortOrder}
            onResetFilters={handleResetFilters}
          />

          <ErrorBanner
            message={listError}
            onRetry={loadTasks}
            onDismiss={() => setListError('')}
          />

          {isLoading ? (
            <LoadingState count={4} />
          ) : tasks.length === 0 ? (
            <EmptyState
              hasFilters={hasFilters}
              onClearFilters={handleResetFilters}
              onCreateTask={openCreateModal}
            />
          ) : (
            <>
              <div className="task-grid">
                {tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onView={setDetailTask}
                    onEdit={openEditModal}
                    onDelete={setDeleteTarget}
                  />
                ))}
              </div>

              <Pagination
                page={meta.page}
                totalPages={meta.totalPages}
                total={meta.total}
                onPageChange={setPage}
              />
            </>
          )}
        </section>

        <section
          className={`assistant-column ${isAssistantOpenMobile ? 'visible-mobile' : 'hidden-mobile'}`}
        >
          <AssistantPanel onTasksMutated={loadTasks} />
        </section>
      </main>

      <TaskModal
        isOpen={taskModalState.open}
        mode={taskModalState.mode}
        initialTask={taskModalState.task}
        isSubmitting={formSubmitting}
        serverError={formError}
        onSubmit={handleFormSubmit}
        onClose={() => setTaskModalState({ open: false, mode: 'create', task: null })}
      />

      <TaskDetailModal
        task={detailTask}
        onClose={() => setDetailTask(null)}
        onEdit={openEditModal}
        onDelete={setDeleteTarget}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete Task"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete task #${deleteTarget.id} ("${deleteTarget.title}")?`
            : ''
        }
        isBusy={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
