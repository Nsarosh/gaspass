/** StatusStrip — the shell trust env-bar (Phase 8.5.83, S1).
 *
 * Rendered on EVERY screen as a one-line status summary (environment
 * + RPC state, always visible) with the FOUR separate axes — never
 * merged into one verdict — one disclosure away:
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
 * Taostats-quality S1: the shell no longer renders this as a
 * permanent env-bar band. App passes it to Layout as the status
 * pill popover content (variant="popover": axes always expanded,
 * no summary row); the pill itself names environment + RPC state,
 * and demo/live banners remain permanent where they were. The axes
 * and their wording are unchanged — only where they live moved.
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
  variant = 'bar',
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
  /** Freshness clock (App's StatusDetail ticks it while the popover is open); omit = no age. */
  now?: Date;
  /** Browser online state; false labels the last check as stale. */
  online?: boolean;
  /** 'popover' = status-pill popover content: four axes expanded,
   * no one-line summary/toggle (the pill is the summary). */
  variant?: 'bar' | 'popover';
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
  // One environment kind for pill AND wording: "live chain reads"
  // may only be stated when the RPC actually answered connected;
  // a selected-but-unanswered live source is UNKNOWN, never LIVE
  // (same wording rule as Settings).
  const envKind = deriveEnvironmentKind({
    source,
    connectionStatus: connection?.status ?? null,
    connectionLoading,
  });
  const checkedAt = timeLabel(connection?.checkedAt);
  const freshness = !demo && now ? classifyFreshness(connection?.checkedAt, now) : null;
  const ageLabel = freshness ? formatAge(freshness.ageMs) : null;
  const refreshedAt = timeLabel(lastRefresh);
  const record = VERIFIED_DEPLOYMENT_RECORD;
  // Modern shell (S2): the four axes used to open every screen as a
  // full-width wall before any product. They now sit behind one
  // disclosure; the summary line always states environment + RPC
  // state (demo/live/UNKNOWN honesty is never collapsed away), and
  // every axis fact remains in the expanded panel verbatim.
  const [detailsOpen, setDetailsOpen] = useState(variant === 'popover');

  return (
    <section
      className={`env-bar editorial-status${detailsOpen ? ' env-expanded' : ''}${variant === 'popover' ? ' env-popover' : ''}`}
      aria-label="Environment, RPC connection, configured-address check, and historical verified deployment record"
    >
      {/* One-line status: environment + RPC state, always visible
          (bar variant only — in the popover the status pill is the
          summary and the axes below are the detail). */}
      {variant === 'bar' ? (
      <div className="env-summary">
        <EnvironmentPill kind={envKind} />
        <span className="env-summary-text">
          {demo
            ? 'Demo sample data — not chain reads'
            : envKind === 'live'
              ? 'Live chain reads · read-only'
              : 'Live selected — RPC UNKNOWN · read-only'}
          {' · '}
          {rpc.state ? <TrustStatePill state={rpc.state} /> : null}{' '}
          {rpc.state === 'NOT CONNECTED'
            ? rpc.label.replace(/^NOT CONNECTED/, '').trim()
            : rpc.label}
          {!demo && freshness?.freshness === 'stale' ? (
            <>
              {' · '}
              <strong className="freshness-stale">STALE</strong>
            </>
          ) : null}
          {!demo && !online ? ' · Browser offline — treat as stale' : ''}
        </span>
        <span className="spacer" />
        <button
          type="button"
          className="env-details-toggle"
          aria-expanded={detailsOpen}
          aria-controls="env-axes"
          onClick={() => setDetailsOpen((o) => !o)}
        >
          <span>{detailsOpen ? 'Hide details' : 'Environment details'}</span>
          <span aria-hidden="true">{detailsOpen ? '▴' : '▾'}</span>
        </button>
      </div>
      ) : null}
      <div className="env-axes" id="env-axes">
      {/* Axis 1 — environment: what data this session is reading. */}
      <div className={`env-cell ${demo ? 'demo' : 'live'}`}>
        <div className="env-label">Environment</div>
        <div className="env-value">
          <EnvironmentPill kind={envKind} />{' '}
          {demo
            ? 'Demo — sample data'
            : envKind === 'live'
              ? 'Live — chain reads'
              : 'Live selected — RPC UNKNOWN'}
        </div>
        <div className="env-detail">
          {demo
            ? 'Fixed sample values. No chain is read.'
            : envKind === 'live'
              ? 'Read-only reads of the configured contracts. No wallet, no writes.'
              : 'Live adapter selected, but the RPC check has not answered connected — values are UNKNOWN, not chain reads. No wallet, no writes.'}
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
      </div>
    </section>
  );
}

/** Alias matching the env-bar naming in the overhaul plan. */
export const EnvironmentBar = StatusStrip;
