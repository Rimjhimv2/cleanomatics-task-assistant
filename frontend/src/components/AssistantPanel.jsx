import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  FileText,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { sendAssistantMessage, streamAssistantMessage } from '../api/assistantApi.js';

const QUICK_PROMPTS = [
  'Show my high priority tasks due this week',
  'What does medium priority mean here?',
  'Create a task to fix the login bug and tell me what priority it should be',
  'Delete task 3',
  'What is our refund policy?',
];

const ROUTE_LABELS = {
  kb: 'Knowledge Base',
  tool: 'Task Tool',
  both: 'KB + Tool',
  none: 'Out of Scope',
};

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `idem_${crypto.randomUUID()}`;
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function AssistantPanel({ onTasksMutated }) {
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I can answer questions from the team knowledge base (priorities, statuses, overdue & deletion rules) and manage tasks using verified tools. Ask me anything or try a quick prompt below.',
      route: null,
      evidence: [],
      toolCalls: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [useStreaming, setUseStreaming] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [streamStage, setStreamStage] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [errorState, setErrorState] = useState(null);
  const [expandedEvidence, setExpandedEvidence] = useState({});
  const scrollRef = useRef(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamingText, isLoading]);

  function toggleEvidence(key) {
    setExpandedEvidence((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function dispatchRequest(payload, { appendUserBubble = true, userText = '' } = {}) {
    if (isLoading) return;

    setErrorState(null);
    setIsLoading(true);
    setStreamStage(useStreaming ? 'Connecting...' : 'Thinking...');
    setStreamingText('');

    if (appendUserBubble && userText) {
      setMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: 'user', content: userText },
      ]);
    }

    try {
      let data;
      if (useStreaming) {
        data = await streamAssistantMessage(payload, {
          onStatus: (progress) => setStreamStage(progress.message || progress.stage),
          onToken: (chunk) => setStreamingText((prev) => prev + chunk),
        });
      } else {
        data = await sendAssistantMessage(payload);
      }

      if (!data) {
        throw new Error('Assistant returned an empty response.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: data.requestId || `a_${Date.now()}`,
          role: 'assistant',
          content: data.answer,
          route: data.route,
          evidence: data.evidence || [],
          toolCalls: data.toolCalls || [],
          needsConfirmation: Boolean(data.needsConfirmation),
          pendingActionId: data.pendingActionId || null,
          pendingAction: data.pendingAction || null,
          confirmationResolved: false,
          replayed: Boolean(data.replayed),
        },
      ]);

      if (data.mutated) {
        onTasksMutated?.();
      }
    } catch (err) {
      setErrorState({
        message: err.message || 'Failed to reach assistant.',
        retryPayload: payload,
      });
    } finally {
      setIsLoading(false);
      setStreamStage('');
      setStreamingText('');
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;

    const payload = {
      message: trimmed,
      confirm: false,
      pendingActionId: null,
      idempotencyKey: makeIdempotencyKey(),
    };
    setInput('');
    dispatchRequest(payload, { appendUserBubble: true, userText: trimmed });
  }

  function handleQuickPrompt(prompt) {
    if (isLoading) return;
    const payload = {
      message: prompt,
      confirm: false,
      pendingActionId: null,
      idempotencyKey: makeIdempotencyKey(),
    };
    dispatchRequest(payload, { appendUserBubble: true, userText: prompt });
  }

  function handleConfirmation(msgId, pendingActionId, confirm) {
    if (isLoading) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, confirmationResolved: true } : m))
    );

    const label = confirm ? 'Confirm deletion' : 'Cancel deletion';
    const payload = {
      message: label,
      confirm,
      pendingActionId,
      idempotencyKey: makeIdempotencyKey(),
    };
    dispatchRequest(payload, { appendUserBubble: true, userText: label });
  }

  return (
    <aside className="assistant-panel" aria-label="AI Task Assistant">
      <div className="assistant-header">
        <div className="assistant-title-wrap">
          <div className="assistant-avatar">
            <Sparkles size={16} />
          </div>
          <div>
            <h2>AI Task Assistant</h2>
            <p>Grounded KB + Service Tools</p>
          </div>
        </div>

        <label className="stream-toggle" title="Toggle Server-Sent Events streaming">
          <input
            type="checkbox"
            checked={useStreaming}
            onChange={(e) => setUseStreaming(e.target.checked)}
          />
          <span>Stream</span>
        </label>
      </div>

      <div className="quick-prompts" aria-label="Suggested prompts">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="prompt-chip"
            disabled={isLoading}
            onClick={() => handleQuickPrompt(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="chat-transcript" ref={scrollRef}>
        {messages.map((msg) => (
          <div key={msg.id} className={`chat-msg chat-msg-${msg.role}`}>
            <div className="chat-bubble">
              {msg.role === 'assistant' && msg.route && (
                <div className="msg-header-row">
                  <span className={`route-badge route-${msg.route}`}>
                    <Bot size={12} />
                    <span>{ROUTE_LABELS[msg.route] || msg.route}</span>
                  </span>
                  {msg.replayed && <span className="replayed-tag">Idempotent Replay</span>}
                </div>
              )}

              <div className="msg-text">{msg.content}</div>

              {msg.evidence && msg.evidence.length > 0 && (
                <div className="msg-section">
                  <div className="msg-section-label">Evidence</div>
                  <div className="chip-list">
                    {msg.evidence.map((ev) => {
                      const key = `${msg.id}-${ev.id}`;
                      const isExpanded = Boolean(expandedEvidence[key]);
                      return (
                        <div key={ev.id} className="evidence-item">
                          <button
                            type="button"
                            className="evidence-chip"
                            onClick={() => toggleEvidence(key)}
                            title="Click to inspect retrieved snippet"
                          >
                            <FileText size={12} />
                            <span>{ev.title}</span>
                            <span className="score-pill">{ev.score.toFixed(2)}</span>
                          </button>
                          {isExpanded && <div className="evidence-snippet">{ev.snippet}</div>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {msg.toolCalls && msg.toolCalls.length > 0 && (
                <div className="msg-section">
                  <div className="msg-section-label">Tool Calls</div>
                  <div className="chip-list">
                    {msg.toolCalls.map((tc, idx) => (
                      <span
                        key={`${msg.id}-tc-${idx}`}
                        className={`tool-chip tool-${tc.status || 'ok'}`}
                        title={
                          tc.error
                            ? tc.error
                            : `Args: ${JSON.stringify(tc.arguments || {})}`
                        }
                      >
                        <Wrench size={12} />
                        <span>{tc.name}</span>
                        <span className="tool-status">{tc.status || 'ok'}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {msg.needsConfirmation && msg.pendingActionId && !msg.confirmationResolved && (
                <div className="confirmation-box" role="region" aria-label="Confirm destructive action">
                  <div className="confirmation-title">
                    <ShieldAlert size={15} />
                    <span>Destructive action requires confirmation</span>
                  </div>
                  <div className="confirmation-actions">
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={isLoading}
                      onClick={() => handleConfirmation(msg.id, msg.pendingActionId, true)}
                    >
                      <Check size={14} />
                      <span>Confirm</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={isLoading}
                      onClick={() => handleConfirmation(msg.id, msg.pendingActionId, false)}
                    >
                      <X size={14} />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}

        {isLoading && (
          <div className="chat-msg chat-msg-assistant">
            <div className="chat-bubble chat-loading">
              <div className="loading-status-row">
                <Loader2 size={15} className="spin" />
                <span>{streamStage || 'Processing...'}</span>
              </div>
              {streamingText && <div className="msg-text streaming-preview">{streamingText}</div>}
            </div>
          </div>
        )}

        {errorState && (
          <div className="chat-error-box" role="alert">
            <div className="chat-error-row">
              <AlertCircle size={16} />
              <span>{errorState.message}</span>
            </div>
            {errorState.retryPayload && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  dispatchRequest(errorState.retryPayload, { appendUserBubble: false })
                }
              >
                <RefreshCw size={13} />
                <span>Retry safely</span>
              </button>
            )}
          </div>
        )}
      </div>

      <form className="chat-composer" onSubmit={handleSubmit}>
        <input
          type="text"
          className="input chat-input"
          placeholder="Ask policy or command a task..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
          aria-label="Assistant message"
        />
        <button
          type="submit"
          className="btn btn-primary chat-send-btn"
          disabled={isLoading || !input.trim()}
          aria-label="Send message"
        >
          <Send size={16} />
        </button>
      </form>
    </aside>
  );
}
