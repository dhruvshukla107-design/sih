import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AlertCircle, Copy, Mail } from 'lucide-react';

type Tone = 'Formal' | 'Casual';

interface RewriteResult {
  subject: string;
  body: string;
  improvements: string[];
}

const MAX_CHARS = 4000;
const FRIENDLY_ERROR = "Couldn't rewrite right now. Please try again.";

export default function App() {
  const [email, setEmail] = useState('');
  const [tone, setTone] = useState<Tone>('Formal');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<RewriteResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleRewrite() {
    if (isLoading) {
      return;
    }

    if (!email.trim()) {
      setError('Please paste an email first.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setResult(null);
    setCopied(false);

    try {
      const response = await fetch('/api/rewrite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, tone }),
      });

      const data: unknown = await response.json();

      if (!response.ok) {
        const message =
          data &&
          typeof data === 'object' &&
          'error' in data &&
          typeof (data as { error?: unknown }).error === 'string'
            ? (data as { error: string }).error
            : FRIENDLY_ERROR;
        throw new Error(message);
      }

      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error(FRIENDLY_ERROR);
      }

      const record = data as Record<string, unknown>;
      if (typeof record.body !== 'string' || !record.body.trim()) {
        throw new Error(FRIENDLY_ERROR);
      }

      const subject = typeof record.subject === 'string' ? record.subject.trim() : '';
      const improvements = Array.isArray(record.improvements)
        ? record.improvements.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : [];

      setResult({
        subject,
        body: record.body,
        improvements,
      });
    } catch (err) {
      const message =
        err instanceof Error && err.message === 'Please paste an email first.'
          ? err.message
          : FRIENDLY_ERROR;
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void handleRewrite();
    }
  }

  async function handleCopy() {
    if (!result?.body) {
      return;
    }

    let success = false;

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(result.body);
        success = true;
      }
    } catch {
      success = false;
    }

    if (!success) {
      try {
        const helper = document.createElement('textarea');
        helper.value = result.body;
        helper.setAttribute('readonly', '');
        helper.className = 'clipboard-helper';
        document.body.appendChild(helper);
        helper.select();
        success = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        success = false;
      }
    }

    if (success) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    }
  }

  function handleEmailChange(nextValue: string) {
    const clamped = nextValue.slice(0, MAX_CHARS);
    setEmail(clamped);
    if (error === 'Please paste an email first.' && clamped.trim().length > 0) {
      setError(null);
    }
  }

  return (
    <div className="app-shell">
      <div className="app-container">
        <header className="app-header">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Mail size={19} strokeWidth={2} />
            </div>
            <div>
              <h1 className="brand-title">Tone Rewriter</h1>
              <p className="brand-subtitle">
                Adjust email tone while keeping every fact, name, and date intact.
              </p>
            </div>
          </div>
        </header>

        <main className="workspace-grid">
          <section className="panel-card" aria-labelledby="your-email-heading">
            <div className="panel-header">
              <h2 id="your-email-heading" className="panel-title">
                Your email
              </h2>
              <span className="shortcut-hint">Ctrl/Cmd + Enter to rewrite</span>
            </div>

            <div className="field-group">
              <textarea
                id="email-draft"
                aria-label="Your email"
                className="email-textarea"
                placeholder="Hey, can't make the meeting tomorrow. Thanks!"
                maxLength={MAX_CHARS}
                value={email}
                onChange={(e) => handleEmailChange(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
              />
              <div className="meta-row">
                <span
                  className={`char-counter ${email.length >= MAX_CHARS ? 'char-counter-limit' : ''}`}
                  aria-live="polite"
                >
                  {email.length} / {MAX_CHARS}
                </span>
              </div>
            </div>

            <div className="tone-section">
              <span id="tone-label" className="tone-label">
                Target tone
              </span>
              <div className="segmented-control" role="group" aria-labelledby="tone-label">
                {(['Formal', 'Casual'] as const).map((option) => {
                  const isActive = tone === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setTone(option)}
                      className={`tone-button ${
                        isActive ? 'tone-button-active' : 'tone-button-inactive'
                      }`}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="panel-card" aria-labelledby="rewritten-heading">
            <div className="panel-header">
              <h2 id="rewritten-heading" className="panel-title">
                Rewritten
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!result?.body}
                className={`copy-button ${copied ? 'copy-button-copied' : ''}`}
              >
                {!copied && <Copy size={14} aria-hidden="true" />}
                <span>{copied ? 'Copied ✓' : 'Copy'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleRewrite()}
              disabled={isLoading}
              className="primary-button"
            >
              {isLoading ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Rewriting…</span>
                </>
              ) : (
                <span>Rewrite</span>
              )}
            </button>

            {error && (
              <div className="error-banner" role="alert">
                <AlertCircle size={17} aria-hidden="true" className="error-icon" />
                <span>{error}</span>
              </div>
            )}

            <div className="output-surface" aria-live="polite">
              {result ? (
                <>
                  {result.subject && (
                    <div className="output-subject">
                      Subject: <span className="output-subject-value">{result.subject}</span>
                    </div>
                  )}
                  <p className="output-body">{result.body}</p>
                </>
              ) : (
                <p className="output-placeholder">
                  {isLoading
                    ? 'Drafting your rewritten email…'
                    : 'Your rewritten email will appear here.'}
                </p>
              )}
            </div>

            {result && result.improvements.length > 0 && (
              <div className="improvements-block">
                <h3 className="improvements-heading">Improvements</h3>
                <ul className="improvements-list">
                  {result.improvements.map((item, idx) => (
                    <li key={`${idx}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
