import { Bot, BookOpen, Moon, Plus, Sun } from 'lucide-react';
import { getApiBaseUrl } from '../api/httpClient.js';

export function Header({
  theme,
  onToggleTheme,
  onOpenCreate,
  onToggleMobileAssistant,
  isAssistantOpenMobile,
  taskStats,
}) {
  const docsUrl = `${getApiBaseUrl()}/api/docs`;

  return (
    <header className="app-header">
      <div className="header-brand">
        <div className="brand-mark" aria-hidden="true">
          <Bot size={20} />
        </div>
        <div>
          <h1 className="brand-title">TaskFlow AI</h1>
          <p className="brand-subtitle">
            {taskStats.total} tasks · {taskStats.highPriority} high priority · {taskStats.assistantCreated} by assistant
          </p>
        </div>
      </div>

      <div className="header-actions">
        <a
          className="btn btn-ghost"
          href={docsUrl}
          target="_blank"
          rel="noreferrer"
          title="Open Swagger API Documentation"
        >
          <BookOpen size={16} />
          <span className="hide-sm">API Docs</span>
        </a>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="btn btn-secondary mobile-only"
          onClick={onToggleMobileAssistant}
        >
          <Bot size={16} />
          <span>{isAssistantOpenMobile ? 'Tasks' : 'Assistant'}</span>
        </button>

        <button type="button" className="btn btn-primary" onClick={onOpenCreate}>
          <Plus size={16} />
          <span>New Task</span>
        </button>
      </div>
    </header>
  );
}
