/**
 * HealthScorePanel — Sponsor Safety Score (heuristic layer), rendered
 * ONLY on the lazy Security Center route, directly under the
 * authoritative SponsorRiskPanel. The indicators above decide; this
 * number only summarises, is capped at 39 by any critical indicator,
 * UNKNOWN when live reads cannot be trusted, and a DEMO watermark on
 * sample data. ONE number only (user rule, 2026-12-15: no range):
 * unjudged inputs count as 0, and the coverage percentage plus the
 * breakdown beside the number state what could not be judged.
 *
 * Gauge (2026-12-15 redesign): a semicircular meter whose needle and
 * arc sweep to the score on mount and glide when the score changes.
 * Honesty rules for the motion itself:
 * - The printed number is always the final score — it never counts
 *   up through values the formula did not produce.
 * - The needle/arc stop at the one conservative score. The easing
 *   has NO overshoot (control points stay <= 1), so no animation
 *   frame can swing the needle past the score — a capped 39 is
 *   never crossed, not even mid-sweep. Idle is still: no wobble,
 *   no pulse, the needle rests exactly on the printed number.
 * - UNKNOWN renders no needle and no number: a dashed grey arc and
 *   the word UNKNOWN. The needle never rests on a fabricated value.
 * - prefers-reduced-motion: no sweep, the needle starts in place.
 * All styling is inline/SVG inside this lazy-route component, so the
 * eager index chunk (homepage) pays zero bytes for the gauge.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { computeHealthScore, type HealthScoreInput } from '../healthScore';
import { Badge, Card, CardHead, type BadgeTone } from './ui';

const STATE_TONE: Record<string, BadgeTone> = {
  LIVE: 'success', PAUSED: 'warning', HALTED: 'danger',
  UNKNOWN: 'neutral', DEMO: 'demo',
};

/* Gauge geometry: semicircle, centre (130,128), radius 104.
   pathLength=100 on every arc path, so dash maths is in score points. */
const ARC = 'M 26 128 A 104 104 0 0 1 234 128';
const angleFor = (v: number) => -90 + v * 1.8;
const tick = (v: number, r1: number, r2: number) => {
  const a = ((180 - v * 1.8) * Math.PI) / 180;
  return {
    x1: 130 + r1 * Math.cos(a), y1: 128 - r1 * Math.sin(a),
    x2: 130 + r2 * Math.cos(a), y2: 128 - r2 * Math.sin(a),
  };
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export function HealthScorePanel({ input }: { input: HealthScoreInput }) {
  const s = useMemo(() => computeHealthScore(input), [input]);
  const reduced = useReducedMotion();
  const unknown = s.state === 'UNKNOWN';
  const value = s.score;

  /* Needle/arc position. Starts parked at 0 and sweeps to the score
     once on mount (the printed number is already final); afterwards
     the CSS transition glides it whenever the score changes. Under
     reduced motion — or when UNKNOWN — it never sweeps. */
  const [shown, setShown] = useState<number | null>(null);
  /* The panel sits below the fold: hold the sweep until it is actually
     scrolled into view, otherwise the movement happens unseen. */
  const gaugeRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = gaugeRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); return; }
    const io = new IntersectionObserver(
      (entries) => { if (entries.some((e) => e.isIntersecting)) setInView(true); },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (value === null) { setShown(null); return; }
    if (reduced) { setShown(value); return; }
    if (!inView && shown === null) return;
    const raf = requestAnimationFrame(() => setShown(value));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, reduced, inView]);
  // Before the sweep runs (below the fold / first frame) the needle
  // and arc sit at the final score, never parked at 0: a screenshot
  // or print in that window must not show a 0 gauge beside the real
  // headline (same rule as HeroV3 ProofFigure). The transition still
  // glides on later score changes.
  const pos = shown ?? value ?? 0;
  /* No-overshoot easing: y control points <= 1, so the needle can
     never swing past the final score (cap 39 included). */
  const sweep = reduced
    ? 'none'
    : 'transform 850ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease';
  const arcSweep = reduced
    ? 'none'
    : 'stroke-dashoffset 850ms cubic-bezier(0.22, 1, 0.36, 1)';

  const headline = unknown ? 'UNKNOWN' : `${s.score} / 100`;
  const capped = s.cappedBy.length > 0;
  const arcColour = capped || (value ?? 100) < 40 ? 'var(--danger)' : 'var(--brand)';
  const capLabel = tick(39, 63, 63);

  return (
    <Card className="section-gap">
      <CardHead
        title="Sponsor Safety Score — heuristic summary (formula v1)"
        sub="A 0–100 summary of the reads below. The sponsor-risk indicators above are authoritative and carry no numeric score by policy; this heuristic never overrides them, and any critical indicator caps it at 39."
        right={
          <span className="row-flex">
            {s.state === 'DEMO' ? <Badge tone="demo">DEMO — not evidence</Badge> : null}
            <Badge tone={STATE_TONE[s.state]}>{s.state}</Badge>
          </span>
        }
      />
      <div ref={gaugeRef} style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 32px', alignItems: 'center' }}>
        <div
          {...(unknown
            ? { role: 'status' as const, 'aria-label': 'Sponsor Safety Score UNKNOWN — live reads cannot be trusted, no score is shown' }
            : {
                role: 'meter' as const,
                'aria-label': `Sponsor Safety Score ${headline}, coverage ${s.coveragePct} percent${capped ? ', capped at 39 by a critical indicator' : ''}`,
                'aria-valuenow': value ?? undefined,
                'aria-valuemin': 0,
                'aria-valuemax': 100,
                'aria-valuetext': headline,
              })}
          style={{ width: 280, maxWidth: '100%', flex: '0 1 280px' }}
        >
          <svg viewBox="0 0 260 150" width="100%" aria-hidden="true" focusable="false" style={{ display: 'block' }}>
            <path d={ARC} pathLength={100} fill="none" strokeWidth={10} strokeLinecap="round"
              stroke="var(--border)"
              strokeDasharray={unknown ? '2.5 3.5' : undefined} opacity={unknown ? 0.9 : 0.55} />
            {!unknown ? (
              <path d={ARC} pathLength={100} fill="none" strokeWidth={10} strokeLinecap="round"
                stroke={arcColour} strokeDasharray="100"
                strokeDashoffset={100 - pos}
                style={{ transition: arcSweep }} />
            ) : null}
            {[0, 25, 50, 75, 100].map((v) => {
              const t = tick(v, 92, 98);
              return <line key={v} {...t} stroke="var(--border-strong, #aab3c5)" strokeWidth={1.5} />;
            })}
            {capped && !unknown ? (() => {
              const t = tick(39, 88, 101);
              return <line {...t} stroke="var(--danger)" strokeWidth={2.5} strokeLinecap="round" />;
            })() : null}
            <text x={26} y={146} textAnchor="middle" fontSize={11} fill="var(--text-secondary, #5b6474)">0</text>
            <text x={130} y={14} textAnchor="middle" fontSize={11} fill="var(--text-secondary, #5b6474)">50</text>
            <text x={234} y={146} textAnchor="middle" fontSize={11} fill="var(--text-secondary, #5b6474)">100</text>
            {capped && !unknown ? (
              <text x={capLabel.x2} y={capLabel.y2} textAnchor="middle"
                fontSize={10.5} fontWeight={600} fill="var(--danger)">cap 39</text>
            ) : null}
            {!unknown ? (
              <g style={{
                transform: `rotate(${angleFor(pos)}deg)`,
                transformOrigin: '130px 128px',
                transition: sweep,
                opacity: shown === null && !reduced ? 0.35 : 1,
              }}>
                <path d="M 127.6 128 L 130 46 L 132.4 128 Z" fill="var(--text)" />
              </g>
            ) : null}
            <circle cx={130} cy={128} r={7.5} fill="var(--surface)" stroke="var(--text)" strokeWidth={2} />
            <circle cx={130} cy={128} r={2.4} fill="var(--text)" />
          </svg>
        </div>

        <div style={{ flex: '1 1 260px', minWidth: 'min(240px, 100%)' }}>
          <div className="num" style={{ fontSize: 44, fontWeight: 700, lineHeight: 1.05, letterSpacing: '-0.01em' }}>
            {headline}
          </div>
          <p className="secondary" style={{ margin: '6px 0 0', fontSize: 13.5 }}>
            {unknown
              ? 'No score is shown: live reads cannot be trusted right now. UNKNOWN is never zero and never healthy — see the live-read gate below.'
              : capped
                ? `${s.score === 39 ? 'Held at the 39 cap' : 'Capped at 39'} by a critical indicator — the indicators above are authoritative.${s.unjudgedPoints > 0 ? ` ${s.unjudgedPoints} unjudged points count as 0.` : ''}`
                : s.unjudgedPoints > 0
                  ? `One conservative number: ${s.unjudgedPoints} unjudged point${s.unjudgedPoints === 1 ? '' : 's'} count as 0, never assumed. Coverage beside it shows how much was judged; the breakdown names every unjudged part.`
                  : 'Every input judged — one score, with the full breakdown below.'}
            {s.state === 'DEMO' ? ' Sample reads, not observed on any chain.' : ''}
          </p>
          {/* Coverage is a different quantity from the score; it gets
              its own thin, clearly-labelled bar so a full-looking bar
              can never be misread as a high score. */}
          <div style={{ marginTop: 14, maxWidth: 340 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12 }}>
              <span className="secondary">Input coverage — judged inputs, not the score</span>
              <span className="num" style={{ fontWeight: 600 }}>{s.coveragePct}%</span>
            </div>
            <div role="progressbar" aria-label={`Score input coverage ${s.coveragePct} percent`}
              aria-valuenow={s.coveragePct} aria-valuemin={0} aria-valuemax={100}
              style={{ height: 5, borderRadius: 999, background: 'var(--border)', marginTop: 5, overflow: 'hidden' }}>
              <div style={{
                height: '100%', borderRadius: 999, background: 'var(--warning)',
                width: `${s.coveragePct}%`,
                transition: reduced ? 'none' : 'width 850ms cubic-bezier(0.22, 1, 0.36, 1)',
              }} />
            </div>
          </div>
          {capped ? (
            <p style={{ margin: '12px 0 0', fontSize: 13 }}>
              <Badge tone="danger">Capped at 39</Badge>{' '}
              <span className="secondary">{s.cappedBy.join('; ')}</span>
            </p>
          ) : null}
        </div>
      </div>

      <div className="table-wrap" style={{ marginTop: 16 }}>
        {/* Fixed layout + wrapped prose (bughunt S2): global nowrap
            made this 1,358px wide. Component + Points (270px) stay
            inside a 320px viewport; the raw-input column wraps. */}
        <table className="data" style={{ minWidth: 640, tableLayout: 'fixed' }}>
          <caption className="sr-only">Sponsor Safety Score components with points and raw input bands</caption>
          <colgroup>
            <col style={{ width: 150 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 370 }} />
          </colgroup>
          <thead>
            <tr><th scope="col">Component</th><th scope="col">Points</th><th scope="col">Raw input &amp; band</th></tr>
          </thead>
          <tbody>
            {s.components.map((c, i) => (
              <tr key={c.id}>
                <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}><strong>{c.label}</strong></td>
                <td className="num" style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  {c.points === null ? `UNKNOWN / ${c.max}` : `${c.points} / ${c.max}`}
                  <div aria-hidden="true" style={{
                    width: 64, height: 4, borderRadius: 999, marginTop: 5, marginLeft: 'auto',
                    background: 'var(--border)', overflow: 'hidden',
                  }}>
                    <div style={{
                      height: '100%', borderRadius: 999,
                      background: c.points === null
                        ? 'repeating-linear-gradient(45deg, var(--border-strong, #aab3c5) 0 3px, transparent 3px 6px)'
                        : 'var(--brand)',
                      width: c.points === null ? '100%'
                        : `${(c.points / c.max) * 100}%`,
                      transition: reduced ? 'none'
                        : `width 700ms cubic-bezier(0.22, 1, 0.36, 1) ${i * 60}ms`,
                    }} />
                  </div>
                </td>
                <td className="secondary" style={{ fontSize: 13, whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  {c.detail}
                  {c.flags.length > 0 ? (
                    <div style={{ marginTop: 3 }}>
                      {c.flags.map((f) => (
                        <Badge key={f} tone="warning">{f}</Badge>
                      ))}
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 13.5 }}>
          Limitations — read before quoting this number
        </summary>
        <ul className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
          {s.limitations.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </details>
    </Card>
  );
}
