/** CopilotPanel — deterministic AI Copilot UI (Sergeant 3).
 *
 * Honesty rules rendered, not just documented:
 * - The header states plainly: deterministic rule engine, NO LLM
 *   connected, recommend-only. It never presents itself as a model.
 * - Answers show evidence refs with source kind (LIVE / DEMO /
 *   historical / unavailable), confidence, recommendations, and
 *   explicit unavailable statements.
 * - While the underlying context is still loading, asking is disabled
 *   with the reason; a context load error is shown and answers then
 *   degrade to UNKNOWN/unavailable (the engine handles that) rather
 *   than the panel inventing context.
 * - Accessibility: labelled input, suggested questions as real
 *   buttons (44px targets), only the latest answer announced via a
 *   visually-hidden aria-live region, focus-visible via the
 *   global design system, no colour-only meaning (badges carry text).
 */
import { useId, useRef, useState } from 'react';
import {
  SUGGESTED_QUESTIONS,
  resolveCopilotProvider,
  type CopilotAnswer,
} from '../copilot';
import type { IntelligenceContext } from '../aiIntelligence';
import { Badge, Card, CardHead, Icon } from './ui';

interface Exchange {
  id: number;
  question: string;
  answer: CopilotAnswer;
}

const SOURCE_LABEL: Record<string, string> = {
  live: 'LIVE',
  demo: 'DEMO',
  historical: 'HISTORICAL RECORD',
  simulated: 'SIMULATED',
  unavailable: 'UNAVAILABLE',
};

export function CopilotPanel({
  context,
  contextLoading,
  contextError,
}: {
  context: IntelligenceContext;
  contextLoading: boolean;
  contextError: string | null;
}) {
  const provider = resolveCopilotProvider();
  const [input, setInput] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const nextId = useRef(1);
  const inputId = useId();

  const ask = (raw: string) => {
    const question = raw.trim();
    if (!question || asking) return;
    setAsking(true);
    setAskError(null);
    // The engine is synchronous and deterministic; the async boundary
    // exists so the loading state is real UI behaviour (and so a
    // future server-side explanation provider slots in unchanged).
    window.setTimeout(() => {
      try {
        // Prior turns (oldest first) enable follow-up references
        // like "that transaction" / "the same policy" in the engine.
        const history = [...exchanges].reverse().map((x) => ({
          question: x.question,
          intent: x.answer.intent,
          entities: x.answer.entities,
        }));
        const answer = provider.answer(question, context, { history });
        setExchanges((xs) => [{ id: nextId.current++, question, answer }, ...xs].slice(0, 10));
        setInput('');
      } catch (e) {
        setAskError(
          e instanceof Error
            ? `Copilot failed to answer: ${e.message}. No answer was fabricated in its place.`
            : 'Copilot failed to answer. No answer was fabricated in its place.',
        );
      } finally {
        setAsking(false);
      }
    }, 0);
  };

  return (
    <Card>
      <CardHead
        title="AI Copilot"
        sub="Context-aware answers over the inspected policy/user — evidence-linked, recommend-only"
        right={
          <Badge tone="info">
            DETERMINISTIC · NO LLM CONNECTED
          </Badge>
        }
      />
      <p className="secondary" style={{ fontSize: 13 }}>
        Rule-based engine (<code>{provider.id}</code>) over the data already loaded in this
        dashboard and the quota explainability service. No language model is connected, no API
        key exists in the frontend, and answers never invent transactions, receipts, policies,
        or wallets. It recommends only — it cannot sign, transfer, freeze, or change quota.
      </p>

      {contextError ? (
        <div className="banner danger" role="alert" style={{ marginTop: 10 }}>
          <span>
            <strong>Context failed to load.</strong> {contextError} Answers below degrade to
            UNKNOWN / unavailable where data is missing.
          </span>
        </div>
      ) : null}

      <div style={{ marginTop: 12 }}>
        <div className="stat-label" id={`${inputId}-suggested`}>
          Suggested questions
        </div>
        <div
          className="row-flex"
          style={{ flexWrap: 'wrap', gap: 8, marginTop: 6 }}
          role="group"
          aria-labelledby={`${inputId}-suggested`}
        >
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              className="btn sm copilot-suggested"
              disabled={contextLoading || asking}
              onClick={() => ask(q)}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <form
        style={{ marginTop: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
      >
        <label className="field-label" htmlFor={inputId}>
          Ask about the inspected policy / user
        </label>
        <div className="row-flex" style={{ gap: 8, marginTop: 6 }}>
          <input
            id={inputId}
            className="input"
            style={{ flex: 1, minWidth: 0, minHeight: 44 }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              contextLoading
                ? 'Loading context…'
                : 'e.g. Why was the last sponsorship rejected? / What does QUOTA_EXCEEDED mean?'
            }
            disabled={contextLoading || asking}
            maxLength={1000}
            autoComplete="off"
            aria-describedby={`${inputId}-hint`}
          />
          <button type="submit" className="btn primary" disabled={contextLoading || asking || input.trim().length === 0}>
            {asking ? 'Analysing…' : 'Ask'}
          </button>
        </div>
        <p className="muted" id={`${inputId}-hint`} style={{ fontSize: 12, marginTop: 6 }}>
          {contextLoading
            ? 'Waiting for the inspected policy/user data to load before answering.'
            : 'Answers use only the loaded context. A hash or policy that is not loaded is answered UNKNOWN with the lookup path.'}
        </p>
      </form>

      {askError ? (
        <div className="error-card" role="alert" style={{ marginTop: 12 }}>
          {askError}
        </div>
      ) : null}

      {/* Only the latest answer is announced; the full history below
          is ordinary content, not a live region (re-reading every
          prior answer on each new one would bury the new answer). */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {exchanges.length > 0
          ? `Copilot answer: ${exchanges[0].answer.headline}. Confidence ${exchanges[0].answer.confidence}.`
          : ''}
      </div>
      <div role="region" aria-label="Copilot answers">
        {exchanges.length === 0 && !asking ? (
          <p className="secondary" style={{ fontSize: 13, marginTop: 14 }}>
            No questions asked yet this session. Answers appear here with their evidence and
            confidence.
          </p>
        ) : null}
        {asking ? (
          <p className="secondary" style={{ fontSize: 13, marginTop: 14 }} role="status">
            <Icon name="refresh" size={14} /> Analysing loaded evidence…
          </p>
        ) : null}
        {exchanges.map(({ id, question, answer }) => (
          <article key={id} className="copilot-answer">
            <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8 }}>
              <strong style={{ fontSize: 13.5 }}>{question}</strong>
              <span className="spacer" />
              <Badge tone={answer.confidence === 'high' ? 'success' : answer.confidence === 'medium' ? 'info' : answer.confidence === 'low' ? 'warning' : 'neutral'}>
                CONFIDENCE {answer.confidence.toUpperCase()}
              </Badge>
              <Badge tone="neutral">{answer.intents.join(' + ')}</Badge>
              {answer.injectionDetected ? <Badge tone="warning">INJECTION IGNORED</Badge> : null}
            </div>
            <h3 style={{ fontSize: 15, marginTop: 8 }}>{answer.headline}</h3>
            {answer.confidenceCapReason ? (
              <p className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
                {answer.confidenceCapReason}.
              </p>
            ) : null}
            {answer.body.map((line, i) => (
              <p key={i} className="secondary" style={{ fontSize: 13.5, marginTop: 6 }}>
                {line}
              </p>
            ))}
            {answer.suggestedQuestions.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <div className="stat-label">
                  {answer.confidence === 'unknown' || answer.intent === 'unknown'
                    ? 'Closest supported questions'
                    : 'Follow-up questions'}
                </div>
                <div className="row-flex" style={{ flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                  {answer.suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="btn sm copilot-suggested"
                      disabled={contextLoading || asking}
                      onClick={() => ask(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {answer.evidence.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <div className="stat-label">Evidence</div>
                <ul className="list-plain">
                  {answer.evidence.map((ev, i) => (
                    <li key={i}>
                      <Badge tone={ev.source === 'live' ? 'success' : ev.source === 'demo' ? 'demo' : ev.source === 'unavailable' ? 'warning' : 'info'}>
                        {SOURCE_LABEL[ev.source] ?? ev.source.toUpperCase()}
                      </Badge>{' '}
                      <strong style={{ fontSize: 13 }}>{ev.label}</strong>{' '}
                      <span className="secondary num" style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>
                        {ev.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {answer.recommendations.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <div className="stat-label">Recommendations (owner action — not taken here)</div>
                <ul className="list-plain">
                  {answer.recommendations.map((r, i) => (
                    <li key={i} className="secondary" style={{ fontSize: 13.5 }}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {answer.unavailable.length > 0 ? (
              <div style={{ marginTop: 10 }}>
                <div className="stat-label">Unavailable / unknown</div>
                <ul className="list-plain">
                  {answer.unavailable.map((u, i) => (
                    <li key={i} className="secondary" style={{ fontSize: 13.5 }}>
                      <Badge tone="warning">UNKNOWN</Badge> {u}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </Card>
  );
}
