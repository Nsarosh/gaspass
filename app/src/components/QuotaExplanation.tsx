/** QuotaExplanationPanel — structured quota explanation surface
 * (Phase 8.5.89 Session 4, S1).
 *
 * Renders a QuotaExplanation (src/quotaExplainability.ts, the app
 * mirror of sdk/src/explain.ts): outcome, triggered/binding boundary
 * with current vs limit and remaining, reserve arithmetic, quota
 * position, window/reset timing, remediation, provenance/staleness,
 * and the raw code. Unknown values render as "unknown" — never as a
 * fabricated 0; a genuine zero renders as zero. */
import { formatCount, formatTimestamp, formatWei, rawValueDetail } from '../format';
import type { BoundaryExplanation, QuotaExplanation } from '../quotaExplainability';
import { Badge } from './ui';

const OUTCOME_TONE = {
  accepted: 'success',
  limited: 'warning',
  rejected: 'danger',
  inconclusive: 'neutral',
} as const;

function fmtBoundaryValue(b: BoundaryExplanation, value: bigint | null): string {
  if (value === null) return 'unknown';
  if (b.unit === 'wei') return `${formatWei(value)} (${rawValueDetail(value)} wei)`;
  if (b.unit === 'none') return formatCount(value);
  return `${formatCount(value)} ${b.unit}`;
}

export function QuotaExplanationPanel({ explanation }: { explanation: QuotaExplanation }) {
  const e = explanation;
  const binding =
    e.boundaries.find((b) => b.rule === e.triggeredRule) ??
    e.boundaries.find((b) => b.rule === e.bindingRule) ??
    null;
  return (
    <div className="mt-5" role="note" aria-label={`Quota explanation: ${e.headline}`}>
      <div className="row-flex row-between mb-2">
        <span>
          <Badge tone={OUTCOME_TONE[e.outcome]}>{e.outcome.toUpperCase()}</Badge>{' '}
          <strong>{e.headline}</strong>{' '}
          <span className="secondary text-125">confidence: {e.confidence}</span>
        </span>
        {e.raw.decisionCode !== null ? (
          <Badge tone="info">
            Decision {e.raw.decisionCode}
            {e.raw.decisionName ? ` ${e.raw.decisionName}` : ''}
          </Badge>
        ) : e.raw.errorCode ? (
          <code className="mono">{e.raw.errorCode}</code>
        ) : null}
      </div>
      <p className="secondary text-13">{e.summary}</p>
      <dl className="kv">
        {binding ? (
          <>
            <dt>{e.triggeredRule ? 'Triggered boundary' : 'Binding boundary'}</dt>
            <dd>
              {binding.label} — current {fmtBoundaryValue(binding, binding.current)} vs limit{' '}
              {fmtBoundaryValue(binding, binding.limit)}, remaining{' '}
              {fmtBoundaryValue(binding, binding.remainingAfter)}
              {binding.shortfall !== null
                ? `, shortfall ${fmtBoundaryValue(binding, binding.shortfall)}`
                : ''}
            </dd>
          </>
        ) : null}
        {e.reserve ? (
          <>
            <dt>Reserve calculation</dt>
            <dd className="num">
              {e.reserve.reserveWei === null
                ? 'unknown'
                : `${formatWei(e.reserve.reserveWei)} (${e.reserve.reserveWei.toString()} wei)`}{' '}
              = gasLimit {e.reserve.gasLimit?.toString() ?? 'unknown'} × maxFeePerGas{' '}
              {e.reserve.maxFeePerGasWei?.toString() ?? 'unknown'} wei/gas
            </dd>
          </>
        ) : null}
        <dt>Quota position</dt>
        <dd className="num">
          before{' '}
          {e.quota.unlimited
            ? 'unlimited'
            : e.quota.remainingBeforeWei === null
              ? 'unknown'
              : `${formatWei(e.quota.remainingBeforeWei)} (${e.quota.remainingBeforeWei.toString()} wei)`}
          , after{' '}
          {e.quota.remainingAfterWei === null
            ? 'unknown'
            : `${formatWei(e.quota.remainingAfterWei)} (${e.quota.remainingAfterWei.toString()} wei)`}
          {e.quota.shortfallWei !== null
            ? `, shortfall ${formatWei(e.quota.shortfallWei)} (${e.quota.shortfallWei.toString()} wei)`
            : ''}
        </dd>
        {binding?.window ? (
          <>
            <dt>Window reset ({binding.window.kind})</dt>
            <dd>
              {binding.window.resetsAt === null
                ? 'unknown — not guessed'
                : `${formatTimestamp(binding.window.resetsAt)} (unix ${binding.window.resetsAt.toString()}${
                    binding.window.secondsUntilReset !== null
                      ? `, in ${binding.window.secondsUntilReset.toString()}s`
                      : ''
                  })`}
              <div className="secondary text-125">{binding.window.basis}</div>
            </dd>
          </>
        ) : null}
        {e.remediation ? (
          <>
            <dt>Next action</dt>
            <dd>
              <strong>{e.remediation.action}.</strong> {e.remediation.detail}
              {e.remediation.maxGasLimit !== null
                ? ` Max gas limit: ${e.remediation.maxGasLimit.toString()}.`
                : ''}
              {e.remediation.maxFeePerGasWei !== null
                ? ` Max fee: ${e.remediation.maxFeePerGasWei.toString()} wei/gas.`
                : ''}
              {e.remediation.additionalQuotaWei !== null
                ? ` Additional quota needed: ${e.remediation.additionalQuotaWei.toString()} wei.`
                : ''}
              {e.remediation.waitUntil !== null
                ? ` Wait until: ${formatTimestamp(e.remediation.waitUntil)}.`
                : ''}
            </dd>
          </>
        ) : null}
        <dt>Provenance</dt>
        <dd className="num">
          {e.provenance.source}
          {e.provenance.capturedAt !== null
            ? ` · captured unix ${e.provenance.capturedAt.toString()}`
            : ' · capture time unknown'}
          {e.provenance.blockNumber !== null ? ` · block ${e.provenance.blockNumber.toString()}` : ''}
          {e.provenance.ageSeconds !== null ? ` · age ${e.provenance.ageSeconds.toString()}s` : ''}
          {e.provenance.stale === null
            ? ' · freshness unknown'
            : e.provenance.stale
              ? ' · STALE — state may have changed'
              : ' · fresh'}
          {e.provenance.note ? <div className="secondary text-125">{e.provenance.note}</div> : null}
        </dd>
      </dl>
      {e.warnings.map((w) => (
        <p key={w} className="secondary text-125 mt-2">
          {w}
        </p>
      ))}
    </div>
  );
}
