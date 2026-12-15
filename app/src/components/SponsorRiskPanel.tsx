/**
 * SponsorRiskPanel — explainable sponsor trust/risk indicators
 * (Round 6 S2). Renders assessSponsorRisk() output verbatim: overall
 * level, completeness, drivers, and every indicator with its observed
 * value, threshold, explanation, missing inputs and remediation.
 * There is no numeric score to render — by design. UNKNOWN indicators
 * are shown as UNKNOWN with what to read next, never as healthy.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  sponsorRiskFromReads,
  type SponsorRiskLevel,
  type SponsorRiskReads,
} from '../sponsorRisk';
import { Badge, Card, CardHead, CopyButton, EmptyState, ProgressBar, type BadgeTone } from './ui';
import { formatSponsorRiskAssessment } from '../sponsorRisk';
import { ProvenanceLine } from './TrustStatus';
import type { Provenance } from '../trust';

const LEVEL_TONE: Record<SponsorRiskLevel, BadgeTone> = {
  low: 'success',
  moderate: 'warning',
  elevated: 'warning',
  critical: 'danger',
  unknown: 'neutral',
};

export function SponsorRiskPanel({
  reads,
  demo,
}: {
  /** Adapter reads minus the clock: the panel owns a 30s tick so the
   *  evidence-freshness indicator degrades honestly while the page
   *  sits open, without re-rendering the whole Security Center. */
  reads: Omit<SponsorRiskReads, 'nowSeconds'>;
  demo: boolean;
}) {
  const [nowSeconds, setNowSeconds] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    if (demo) return; // demo has no observation time to age
    const id = window.setInterval(
      () => setNowSeconds(BigInt(Math.floor(Date.now() / 1000))),
      30_000,
    );
    return () => window.clearInterval(id);
  }, [demo]);
  const a = useMemo(() => {
    // The tick clock starts at mount, but adapter reads land seconds
    // later with observedAtSeconds = their (local) check time — after
    // the frozen mount clock, which sponsorRiskFromReads rightly
    // refuses as "future evidence", crashing the whole Security
    // Center into its ErrorBoundary on slow/unreachable RPC
    // (improve2 S2 live audit). Assess against the real clock at
    // assessment time, never behind the tick: genuinely future
    // evidence (observedAt ahead of the wall clock) still throws.
    const wallNow = BigInt(Math.floor(Date.now() / 1000));
    const effectiveNow = wallNow > nowSeconds ? wallNow : nowSeconds;
    return sponsorRiskFromReads({ ...reads, nowSeconds: effectiveNow });
  }, [reads, nowSeconds]);
  const provenance: Provenance = demo
    ? { kind: 'demo', detail: 'invented sample reads — not observed on any chain' }
    : { kind: 'onchain', detail: 'adapter reads this refresh; unread inputs stay UNKNOWN' };
  return (
    <Card className="section-gap">
      <CardHead
        title="Sponsor risk indicators — explainable, no score"
        sub="Each indicator is judged only from evidence actually read, against its stated threshold. Missing evidence is UNKNOWN, never healthy; a critical indicator is never averaged away."
        right={
          <span className="row-flex">
            {demo ? <Badge tone="demo">DEMO</Badge> : null}
            <Badge tone={LEVEL_TONE[a.overallLevel]}>
              Overall: {a.overallLevel.toUpperCase()}
            </Badge>
          </span>
        }
      />
      <p style={{ marginTop: 0 }}>{a.summary}</p>
      {a.completeness.known === 0 ? (
        <EmptyState
          title="No sponsor-risk evidence read yet"
          body="Every indicator below is UNKNOWN because no paymaster, budget, defender, spend-rate, history, or reservation read has landed for this query. Enter a valid policy ID and user address above (live), check the RPC connection, then Refresh — UNKNOWN here means unjudged, never safe."
        />
      ) : null}
      <div style={{ margin: '10px 0' }}>
        <ProgressBar
          value={(a.completeness.known / a.completeness.total) * 100}
          tone={a.completeness.known === a.completeness.total ? 'success' : 'warning'}
          label={`Evidence completeness ${a.completeness.known} of ${a.completeness.total} indicators judged`}
        />
      </div>
      <dl className="kv">
        <dt>Evidence completeness</dt>
        <dd className="num">
          {a.completeness.known}/{a.completeness.total} indicators judged
          {a.unknownIndicators.length > 0
            ? ` — unknown: ${a.unknownIndicators.join(', ')}`
            : ''}
        </dd>
        <dt>Confidence</dt>
        <dd>{a.confidence} (coverage + evidence freshness; not a probability)</dd>
        <dt>Drivers</dt>
        <dd>{a.drivers.length > 0 ? a.drivers.join(', ') : 'none judged'}</dd>
      </dl>
      <div className="row-flex" style={{ gap: 8, alignItems: 'center' }}>
        <ProvenanceLine provenance={provenance} />
        <CopyButton value={formatSponsorRiskAssessment(a)} label="Copy one-line summary" />
      </div>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        {/* Fixed layout + wrapped prose (bughunt S2): the global
            table.data nowrap made this table 3,745px wide, clipping
            LEVEL off a 390px phone and forcing desktop scroll.
            Column widths keep Indicator + Level (280px) inside a
            320px viewport; Observed/Threshold wrap instead of
            stretching. Inline styles only — this panel is on the
            lazy Security route, so eager CSS pays nothing. */}
        <table className="data" style={{ minWidth: 720, tableLayout: 'fixed' }}>
          <caption className="sr-only">Sponsor risk indicators with level, observed evidence, threshold and explanation</caption>
          <colgroup>
            <col style={{ width: 156 }} />
            <col style={{ width: 124 }} />
            <col style={{ width: 200 }} />
            <col style={{ width: 240 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Indicator</th>
              <th scope="col">Level</th>
              <th scope="col">Observed evidence</th>
              <th scope="col">Threshold &amp; explanation</th>
            </tr>
          </thead>
          <tbody>
            {a.indicators.map((i) => (
              <tr key={i.id}>
                <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  <strong>{i.label}</strong>
                  {/* display:block — td .mono is inline-block in the
                      global table layer, which glued the id onto the
                      label line. */}
                  <div className="muted mono" style={{ display: 'block', fontSize: 11.5, marginTop: 3 }}>{i.id}</div>
                </td>
                <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                  <Badge tone={LEVEL_TONE[i.level]}>{i.level.toUpperCase()}</Badge>
                  {demo ? (
                    <div style={{ marginTop: 3 }}><Badge tone="demo">DEMO</Badge></div>
                  ) : null}
                </td>
                <td className="secondary" style={{ fontSize: 13, whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  {i.value ?? 'UNKNOWN — not read'}
                  {i.missingInputs.length > 0 ? (
                    <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                      Missing: {i.missingInputs.join(', ')}
                    </div>
                  ) : null}
                </td>
                <td className="secondary" style={{ fontSize: 13, whiteSpace: 'normal', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                  <div><strong>Threshold:</strong> {i.threshold}</div>
                  <div style={{ marginTop: 3 }}>{i.explanation}</div>
                  {i.remediation ? (
                    <div style={{ marginTop: 3 }}><strong>Next action:</strong> {i.remediation}</div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>
        {a.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </Card>
  );
}
