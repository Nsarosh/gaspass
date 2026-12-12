/**
 * SponsorRiskPanel — explainable sponsor trust/risk indicators
 * (Round 6 S2). Renders assessSponsorRisk() output verbatim: overall
 * level, completeness, drivers, and every indicator with its observed
 * value, threshold, explanation, missing inputs and remediation.
 * There is no numeric score to render — by design. UNKNOWN indicators
 * are shown as UNKNOWN with what to read next, never as healthy.
 */
import type { SponsorRiskAssessment, SponsorRiskLevel } from '../sponsorRisk';
import { Badge, Card, CardHead, type BadgeTone } from './ui';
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
  assessment,
  demo,
}: {
  assessment: SponsorRiskAssessment;
  demo: boolean;
}) {
  const a = assessment;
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
      <ProvenanceLine provenance={provenance} />
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data">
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
                <td>
                  <strong>{i.label}</strong>
                  <div className="muted mono" style={{ fontSize: 11.5, marginTop: 3 }}>{i.id}</div>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <Badge tone={LEVEL_TONE[i.level]}>{i.level.toUpperCase()}</Badge>
                  {demo ? (
                    <div style={{ marginTop: 3 }}><Badge tone="demo">DEMO</Badge></div>
                  ) : null}
                </td>
                <td className="secondary" style={{ fontSize: 13 }}>
                  {i.value ?? 'UNKNOWN — not read'}
                  {i.missingInputs.length > 0 ? (
                    <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                      Missing: {i.missingInputs.join(', ')}
                    </div>
                  ) : null}
                </td>
                <td className="secondary" style={{ fontSize: 13 }}>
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
