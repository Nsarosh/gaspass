/** First-visit judge checklist (Overview only).
 *
 * Renders the existing "Verify in 2 minutes" judge path as a
 * dismissible, resumable checklist. State lives in localStorage
 * (validated by onboarding.ts — untrusted input); nothing is sent
 * anywhere. Marking a step records that the visitor opened it; it
 * does not claim the app verified anything. Reopen via the command
 * palette ("Judge checklist"), the footer link, or GUIDE_SHOW_EVENT. */
import { useEffect, useState } from 'react';
import {
  GUIDE_SHOW_EVENT,
  GUIDE_SHOW_STORAGE_KEY,
  GUIDE_STEPS,
  GUIDE_STORAGE_KEY,
  dismissGuide,
  guideProgress,
  markGuideStepDone,
  parseGuideState,
  reopenGuide,
  resetGuide,
  toggleGuideStep,
  type GuideState,
} from '../onboarding';

function loadState(): GuideState {
  try {
    return parseGuideState(window.localStorage.getItem(GUIDE_STORAGE_KEY));
  } catch {
    return parseGuideState(null);
  }
}

export function JudgeChecklist() {
  const [state, setState] = useState<GuideState>(loadState);

  useEffect(() => {
    try {
      window.localStorage.setItem(GUIDE_STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable (private mode) — checklist still works in-session */
    }
  }, [state]);

  useEffect(() => {
    const show = () => setState((s) => reopenGuide(s));
    // A request queued before Overview mounted (see onboarding.ts):
    // un-dismiss on mount. Overview consumes the flag in its own
    // effect, which runs after this child's — do not remove it here.
    try {
      if (sessionStorage.getItem(GUIDE_SHOW_STORAGE_KEY) !== null) show();
    } catch { /* storage unavailable — event path still works */ }
    window.addEventListener(GUIDE_SHOW_EVENT, show);
    return () => window.removeEventListener(GUIDE_SHOW_EVENT, show);
  }, []);

  if (state.dismissed) return null;
  const progress = guideProgress(state);

  return (
    <section className="card judge-guide editorial-section cinematic-panel" aria-labelledby="judge-guide-title">
      <div className="judge-guide-head">
        <div>
          <p className="editorial-eyebrow"> Judge path</p>
          <h2 id="judge-guide-title" className="display-title" style={{ fontSize: 'clamp(1.75rem, 5vw, 3rem)', lineHeight: 1.05, textTransform: 'uppercase', letterSpacing: '-0.02em', overflowWrap: 'anywhere' }}>Start here: five checks, about two minutes</h2>
          <p className="card-sub">
            Five steps, each linked to its evidence and each stating what it does{' '}
            <em>not</em> prove. Progress is saved only in this browser.
          </p>
        </div>
        <div>
          <p className="hero-figure num" aria-hidden="true" style={{ fontSize: 'clamp(2rem, 6vw, 3.5rem)', lineHeight: 1, margin: 0 }}>
            {progress.done}/{progress.total}
          </p>
          <span className="badge info" role="status">
            {progress.done}/{progress.total} visited
          </span>
        </div>
      </div>
      <div
        className="judge-guide-progress"
        role="progressbar"
        aria-label="Judge checklist progress"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.done}
      >
        <span style={{ width: `${(progress.done / progress.total) * 100}%` }} />
      </div>
      <ol className="judge-guide-steps">
        {GUIDE_STEPS.map((step) => {
          const done = state.done.includes(step.id);
          return (
            <li key={step.id} className={done ? 'done' : undefined}>
              <label className="judge-guide-check">
                <input
                  type="checkbox"
                  checked={done}
                  onChange={() => setState((s) => toggleGuideStep(s, step.id))}
                  aria-label={`Mark visited: ${step.title}`}
                />
                <span>
                  <strong>{step.title}</strong>{' '}
                  <span className="muted">({step.budget})</span>
                </span>
              </label>
              <p>{step.detail}</p>
              <p className="judge-guide-boundary">
                <strong>Not proven by this step:</strong> {step.notProven}
              </p>
              <a
                href={step.href}
                {...(step.external ? { target: '_blank', rel: 'noreferrer' } : {})}
                onClick={() => setState((s) => markGuideStepDone(s, step.id))}
              >
                {step.linkLabel}
                {step.external ? ' ↗' : ' →'}
              </a>
            </li>
          );
        })}
      </ol>
      {progress.complete ? (
        <p className="judge-guide-complete" role="status">
          All five steps visited. The evidence record and its open limitations stay under{' '}
          <a href="#/proof">Proof &amp; Verification</a> — including the parts that are not
          proven.
        </p>
      ) : null}
      <div className="judge-guide-actions">
        <button type="button" className="btn sm" onClick={() => setState((s) => dismissGuide(s))}>
          Dismiss — don’t show again
        </button>
        <button type="button" className="btn sm ghost" onClick={() => setState(resetGuide())}>
          Reset progress
        </button>
        <span className="muted" style={{ fontSize: 12.5 }}>
          Reopen any time from the command palette (Ctrl/⌘+K → “Judge checklist”) or the
          footer.
        </span>
      </div>
    </section>
  );
}
