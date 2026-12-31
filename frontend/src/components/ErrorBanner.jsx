import { AlertCircle, RefreshCw, X } from 'lucide-react';

export function ErrorBanner({ message, onRetry, onDismiss }) {
  if (!message) return null;

  return (
    <div className="error-banner" role="alert">
      <div className="error-banner-content">
        <AlertCircle size={18} />
        <span>{message}</span>
      </div>
      <div className="error-banner-actions">
        {onRetry && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={onRetry}>
            <RefreshCw size={14} />
            <span>Retry</span>
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
