/** StatusStrip — the shell trust env-bar (Phase 8.5.83, S1).
 *
 * Rendered on EVERY screen directly under the page head, as FOUR
 * separate axes that are never merged into one verdict:
 *  1. Environment — demo sample data vs live chain reads.
 *  2. RPC connection — NOT CONNECTED in demo; connected chain/block
 *     or the error in live, with the last check/sync time.
 *  3. Current configured-address check — verified / unverified /
 *     pending for THIS session, with the per-check detail available.
 *  4. Historical verified deployment record — static evidence
 *     (Pharos Atlantic, chain 688689, commit, VerifyDeployment
 *     result, source), explicitly not a claim about current RPC
 *     health or this session's configured addresses.
 *
 * The old single strip said "Unverified — do not treat as a confirmed
 * deployment" in demo directly above a banner saying a verified
 * deployment exists. Both were locally true on different axes; shown
 * as one axis they contradicted each other. That conflation is what
 * this component exists to prevent — do not re-merge the cells. */
import type { ConnectionState, VerificationState } from '../adapter';
import {
  VERIFIED_DEPLOYMENT_RECORD,
  deriveAddressCheckAxis,
  deriveConnectionAxis,
} from '../trust';
import { EnvironmentPill, TrustStatePill } from './TrustStatus';
import { deriveEnvironmentKind } from '../judgePath';
import { classifyFreshness, formatAge } from '../liveFreshness';
import { useState } from 'react';

function timeLabel(d: Date | null | undefined): string | null {
  return d ? d.toLocaleTimeString() : null;
}

export function StatusStrip({
  source,
  connection,
  verification,
  lastRefresh,
  connectionLoading = false,
  verificationLoading = false,
  connectionError = null,
  verificationError = null,
  onOpenProof,
  now,
  online = true,
}: {
  source: 'live' | 'demo';
  connection: ConnectionState | null;
  verification: VerificationState | null;
  lastRefresh: Date | null;
  /** True while the connection read is in flight (pending ≠ disconnected). */
  connectionLoading?: boolean;
  /** True while the verification read is in flight (pending ≠ unverified). */
  verificationLoading?: boolean;
  connectionError?: string | null;
  verificationError?: string | null;
  /** Navigate to Proof & Verification; omitted on that screen itself. */
  onOpenProof?: () => void;
  /** Freshness clock (App ticks it in live mode); omit = no age. */
  now?: Date;
  /** Browser online state; false labels the last check as stale. */
  online?: boolean;
}) {
  const demo = source === 'demo';
  const rpc = deriveConnectionAxis(source, connection, {
    loading: connectionLoading,
    error: connectionError,
  });
  const addressCheck = deriveAddressCheckAxis(source, verification, {
    loading: verificationLoading,
    error: verificationError,
    connection,
  });
  const checkedAt = timeLabel(connection?.checkedAt);
  const freshness = !demo && now ? classifyFreshness(connection?.checkedAt, now) : null;
  const ageLabel = freshness ? formatAge(freshness.ageMs) : null;
  const refreshedAt = timeLabel(lastRefresh);
  const record = VERIFIED_DEPLOYMENT_RECORD;
  // Mobile first screen (improve2 S2): at <=760px the four qualifier
  // paragraphs alone were ~200px of the 439px env-bar, pushing the
  // screen title past 1100px. Labels/pills/values always render; the
  // qualifiers collapse behind this toggle (CSS hides the button and
  // always shows details on desktop, so desktop is unchanged).
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <section
      className={`env-bar${detailsOpen ? ' env-expanded' : ''}`}
      aria-label="Environment, RPC connection, configured-address check, and historical verified deployment record"
    >
      {/* Axis 1 — environment: what data this session is reading. */}
      <div className={`env-cell ${demo ? 'demo' : 'live'}`}>
        <div className="env-label">Environment</div>
        <div className="env-value">
          <EnvironmentPill
            kind={deriveEnvironmentKind({
              source,
              connectionStatus: connection?.status ?? null,
              connectionLoading,
            })}
          />{' '}
          {demo ? 'Demo — sample data' : 'Live — chain reads'}
        </div>
        <div className="env-detail">
          {demo
            ? 'Fixed sample values. No chain is read.'
            : 'Read-only reads of the configured contracts. No wallet, no writes.'}
        </div>
      </div>

      {/* Axis 2 — RPC connection right now. */}
      <div className="env-cell">
        <div className="env-label">RPC connection</div>
        <div className="env-value">
          {rpc.state ? <TrustStatePill state={rpc.state} /> : null}{' '}
          {/* The pill already says NOT CONNECTED; keep only the qualifier
              (e.g. "— RPC error") so the headline never duplicates it. */}
          {rpc.state === 'NOT CONNECTED'
            ? rpc.label.replace(/^NOT CONNECTED/, '').trim()
            : rpc.label}
        </div>
        <div className="env-detail">
          {rpc.detail}
          {demo
            ? checkedAt
              ? ` Adapter report ${checkedAt} (no network call, no sync).`
              : ' No sync occurs in demo.'
            : checkedAt
              ? ` Last check/sync ${checkedAt}.`
              : ''}
          {!demo && ageLabel ? ` Checked ${ageLabel}.` : ''}
          {!demo && freshness?.freshness === 'stale' ? (
            <>
              {' '}
              <strong className="freshness-stale">STALE</strong> — this
              reading is old; the connection axis re-checks automatically
              while the tab is visible and online, panel data refreshes
              with Refresh.
            </>
          ) : null}
          {!demo && freshness?.freshness === 'aging' ? ' Re-check due.' : ''}
          {!demo && !online ? ' Browser offline — treat as stale.' : ''}
          {!demo && refreshedAt && refreshedAt !== checkedAt
            ? ` Refresh requested ${refreshedAt}.`
            : ''}
        </div>
      </div>

      {/* Axis 3 — current configured-address check for this session. */}
      <div className="env-cell">
        <div className="env-label">Configured-address check (current)</div>
        <div className="env-value">
          {addressCheck.state ? (
            <>
              <TrustStatePill state={addressCheck.state} />{' '}
            </>
          ) : null}
          {addressCheck.label}
        </div>
        <div className="env-detail">{addressCheck.detail}</div>
        {verification && verification.checks.length > 0 ? (
          <details className="env-checks">
            <summary>
              Check details ({verification.checks.length})
            </summary>
            <ul>
              {verification.checks.map((check) => (
                <li key={check}>{check}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>

      {/* Axis 4 — historical verified deployment record (static evidence). */}
      <div className="env-cell">
        <div className="env-label">Historical verified deployment record</div>
        <div className="env-value">
          {record.network} · chain {record.chainId}
        </div>
        <div className="env-detail">
          Commit <span className="mono">{record.commitShort}</span> ·
          VerifyDeployment {record.result}. Historical record — does not
          mean the current RPC is healthy or this session&rsquo;s configured
          addresses are verified.
          {onOpenProof ? (
            <>
              {' '}
              <button
                type="button"
                className="btn sm ghost"
                style={{ padding: 0, fontSize: 12 }}
                onClick={onOpenProof}
              >
                Proof &amp; Verification
              </button>
            </>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        className="env-details-toggle"
        aria-expanded={detailsOpen}
        onClick={() => setDetailsOpen((o) => !o)}
      >
        <span>
          {detailsOpen
            ? 'Hide axis details'
            : 'Axis details & qualifiers'}
        </span>
        <span aria-hidden="true">{detailsOpen ? '▴' : '▾'}</span>
      </button>
    </section>
  );
}

/** Alias matching the env-bar naming in the overhaul plan. */
export const EnvironmentBar = StatusStrip;
