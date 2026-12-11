/**
 * TrustStatus.tsx — shared trust UI (Phase 8.5.83). One visual language
 * for status everywhere: a state pill always carries its definition
 * (title + aria-label), and provenance is a first-class line under any
 * value, not a footnote.
 */
import {
  PROVENANCE_LABEL,
  TRUST_STATE_DEFINITION,
  type Posture,
  type Provenance,
  type TrustState,
} from '../trust';
import {
  ENVIRONMENT_DEFINITION,
  ENVIRONMENT_LABEL,
  type EnvironmentKind,
} from '../judgePath';

const STATE_CLASS: Record<TrustState, string> = {
  HEALTHY: 'healthy',
  DEGRADED: 'degraded',
  CRITICAL: 'critical',
  UNKNOWN: 'unknown',
  'NOT CONNECTED': 'not-connected',
};

export function TrustStatePill({ state }: { state: TrustState }) {
  return (
    <span
      className={`trust-pill ${STATE_CLASS[state]}`}
      role="img"
      title={TRUST_STATE_DEFINITION[state]}
      aria-label={`Status ${state}. ${TRUST_STATE_DEFINITION[state]}`}
    >
      <span className="trust-dot" aria-hidden="true" />
      {state}
    </span>
  );
}

/**
 * Environment pill — the ONE visual language for LIVE / DEMO / UNKNOWN
 * across routes (Day 2 UX). Same pill shape as TrustStatePill; the word
 * is derived by judgePath.deriveEnvironmentKind, so LIVE appears only
 * when this session's RPC check actually answered connected.
 */
export function EnvironmentPill({ kind }: { kind: EnvironmentKind }) {
  const cls = kind === 'live' ? 'healthy' : kind === 'demo' ? 'degraded' : 'unknown';
  return (
    <span
      className={`trust-pill env-pill ${cls}`}
      role="img"
      title={ENVIRONMENT_DEFINITION[kind]}
      aria-label={`Environment ${ENVIRONMENT_LABEL[kind]}. ${ENVIRONMENT_DEFINITION[kind]}`}
    >
      <span className="trust-dot" aria-hidden="true" />
      {ENVIRONMENT_LABEL[kind]}
    </span>
  );
}

/** Posture block: state + reason + evidence source. Never a bare verdict. */
export function PostureBlock({
  title,
  posture,
  meta,
}: {
  title: string;
  posture: Posture;
  meta?: string;
}) {
  return (
    <div className="posture-block" data-trust-state={STATE_CLASS[posture.state]}>
      <div className="posture-head">
        <span className="posture-title">{title}</span>
        <TrustStatePill state={posture.state} />
      </div>
      <p className="posture-reason">{posture.reason}</p>
      <p className="provenance-line">
        Evidence: {posture.evidence}
        {meta ? ` · ${meta}` : ''}
      </p>
    </div>
  );
}

/** Provenance line under a value/panel: kind + detail + age/last-sync,
 *  or the unavailable reason. Sample data is visually distinct. */
export function ProvenanceLine({ provenance }: { provenance: Provenance }) {
  const parts = [PROVENANCE_LABEL[provenance.kind]];
  if (provenance.detail) parts.push(provenance.detail);
  if (provenance.age) parts.push(`snapshot ${provenance.age}`);
  if (provenance.lastSync) parts.push(`last sync ${provenance.lastSync}`);
  if (provenance.reason) parts.push(provenance.reason);
  return (
    <p className={`provenance-line prov-${provenance.kind}`}>
      {parts.join(' · ')}
    </p>
  );
}

/** Definition list for the five states — used where status is explained. */
export function TrustStateLegend() {
  return (
    <dl className="trust-legend">
      {(Object.keys(TRUST_STATE_DEFINITION) as TrustState[]).map((s) => (
        <div key={s} className="trust-legend-row">
          <dt>
            <TrustStatePill state={s} />
          </dt>
          <dd>{TRUST_STATE_DEFINITION[s]}</dd>
        </div>
      ))}
    </dl>
  );
}
