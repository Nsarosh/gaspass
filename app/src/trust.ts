/**
 * trust.ts — the single trust/status model for the whole dashboard
 * (Phase 8.5.83). Every status shown anywhere derives from here, so
 * Overview, Security Center, and the shell can never contradict each
 * other again.
 *
 * Three independent axes — never merge them into one verdict:
 *  1. Environment: what data this session is reading (demo sample vs
 *     live chain reads).
 *  2. Connection: whether the RPC endpoint is answering right now.
 *  3. Verification: (a) current configured-address checks against the
 *     connected chain, and (b) the historical verified-deployment
 *     record. (b) being true says nothing about (2) or (a).
 *
 * Overall posture is HEALTHY only when every required input is known
 * and good. Any unknown/disconnected input forces UNKNOWN or
 * NOT CONNECTED — never HEALTHY.
 */
import type { ConnectionState, VerificationState } from './adapter';
import { MONITOR_SNAPSHOT } from './data/liveEvidence.ts';
import { REPO_FACTS, VERIFY_DEPLOYMENT } from './data/proofEvidence.ts';

export type TrustState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'CRITICAL'
  | 'UNKNOWN'
  | 'NOT CONNECTED';

export const TRUST_STATE_DEFINITION: Record<TrustState, string> = {
  HEALTHY:
    'Every required input is known and within bounds, from the evidence named beside the status.',
  DEGRADED:
    'Known impairment: something required is impaired or attention-flagged, but no critical bound is breached.',
  CRITICAL:
    'A critical bound is breached or a protective mechanism has tripped, per the named evidence.',
  UNKNOWN:
    'At least one required input could not be read or is not configured. No health claim is made.',
  'NOT CONNECTED':
    'No live RPC connection in this session (demo environment or unreachable endpoint). Nothing current is being observed.',
};

export type EnvironmentKind = 'demo' | 'live';

/** The historical verified-deployment record. Static evidence, not a
 *  live observation — always label it as a record with its source. */
export const VERIFIED_DEPLOYMENT_RECORD = {
  network: 'Pharos Atlantic Testnet',
  chainId: 688689,
  commit: REPO_FACTS.deployedCommit,
  commitShort: REPO_FACTS.deployedCommitShort,
  result: `${VERIFY_DEPLOYMENT.result} (${VERIFY_DEPLOYMENT.pass}/${VERIFY_DEPLOYMENT.failures}/${VERIFY_DEPLOYMENT.warnings})`,
  rpcs: VERIFY_DEPLOYMENT.rpcs.join(' + '),
  phase: VERIFY_DEPLOYMENT.phase,
  source: 'VerifyDeployment record — see Proof & Verification',
} as const;

export interface PostureInput {
  source: EnvironmentKind;
  connection: ConnectionState | null;
  verification: VerificationState | null;
  /** null = not read yet / unavailable. */
  paymasterLive: boolean | null;
  /** null = not read yet / unavailable. */
  defenderTripped: boolean | null;
  /**
   * True when the defender read COMPLETED and no defender is
   * configured on the paymaster (8.5.84, S3). Distinct from
   * defenderTripped === null (unread): previously a known-absent
   * defender was reported forever as "not read yet" (UNKNOWN/pending),
   * which is a false state. Known-absent protection is DEGRADED.
   */
  defenderAbsent?: boolean;
}

export interface Posture {
  state: TrustState;
  /** Why, in one sentence, naming the deciding evidence. */
  reason: string;
  /** Where the deciding evidence came from. */
  evidence: string;
}

/**
 * Current deployment/security posture. Deliberately conservative:
 * demo, disconnected, unverified, or unread inputs can never produce
 * HEALTHY.
 */
export function derivePosture(input: PostureInput): Posture {
  if (input.source === 'demo') {
    return {
      state: 'NOT CONNECTED',
      reason:
        'Demo environment: no RPC connection is attempted, so no current security state is observed.',
      evidence: 'Session environment (demo adapter)',
    };
  }
  if (!input.connection || input.connection.status !== 'connected') {
    return {
      state: 'NOT CONNECTED',
      reason:
        input.connection?.lastError ??
        'RPC endpoint is not answering; current state cannot be observed.',
      evidence: 'RPC connection check',
    };
  }
  if (!input.verification) {
    return {
      state: 'UNKNOWN',
      reason: 'Configured-address verification has not completed yet.',
      evidence: 'Verification check (pending)',
    };
  }
  if (!input.verification.verified) {
    return {
      state: 'UNKNOWN',
      reason:
        'Configured addresses are not verified against the connected chain; posture cannot be confirmed.',
      evidence: 'Configured-address verification',
    };
  }
  if (input.defenderTripped === true) {
    return {
      state: 'CRITICAL',
      reason: 'Defender circuit breaker is tripped.',
      evidence: 'On-chain defender read',
    };
  }
  if (input.paymasterLive === false) {
    return {
      state: 'DEGRADED',
      reason: 'Verified deployment, but the paymaster does not report live.',
      evidence: 'On-chain paymaster read',
    };
  }
  if (
    input.paymasterLive === null ||
    (input.defenderTripped === null && input.defenderAbsent !== true)
  ) {
    return {
      state: 'UNKNOWN',
      reason: 'Paymaster/defender state has not been read yet.',
      evidence: 'On-chain reads (pending)',
    };
  }
  if (input.defenderAbsent === true) {
    return {
      state: 'DEGRADED',
      reason:
        'Verified deployment and paymaster live, but no defender is configured on the paymaster — circuit-breaker protection is absent.',
      evidence: 'On-chain defender read (none configured)',
    };
  }
  return {
    state: 'HEALTHY',
    reason:
      'RPC connected, configured addresses verified, paymaster live, defender not tripped.',
    evidence: 'RPC + verification + on-chain reads',
  };
}

/** Historical monitor snapshot posture — a record, never current health. */
export function snapshotPosture(): Posture & {
  block: number;
  ageLabel: string;
} {
  const ageMs = Date.now() - MONITOR_SNAPSHOT.pinnedBlockTimestampUnix * 1000;
  return {
    state: MONITOR_SNAPSHOT.attention ? 'DEGRADED' : 'HEALTHY',
    reason: MONITOR_SNAPSHOT.attention
      ? `Snapshot verdict ${MONITOR_SNAPSHOT.verdict} with an attention flag (storm ${MONITOR_SNAPSHOT.storm.count}/${MONITOR_SNAPSHOT.storm.threshold}). Historical record only.`
      : `Snapshot verdict ${MONITOR_SNAPSHOT.verdict}. Historical record only.`,
    evidence: `Monitor snapshot, block ${MONITOR_SNAPSHOT.pinnedBlock.toLocaleString('en-US')}`,
    block: MONITOR_SNAPSHOT.pinnedBlock,
    ageLabel: formatAge(ageMs),
  };
}

export function formatAge(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return 'age unknown';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m ago`;
  return `${Math.floor(h / 24)}d ${h % 24}h ago`;
}

/** Provenance for a displayed value. `kind` says what it is; the rest
 *  says when/from where, or why it is unavailable. */
export type ProvenanceKind =
  | 'onchain'
  | 'record'
  | 'demo'
  | 'estimate'
  | 'unavailable';

export interface Provenance {
  kind: ProvenanceKind;
  /** e.g. "block 34,357,252", "VerifyDeployment record". */
  detail?: string;
  /** Snapshot age label, when the value is point-in-time. */
  age?: string;
  /** Last successful sync time label, for live reads. */
  lastSync?: string;
  /** Why unavailable (required reading when kind==='unavailable'). */
  reason?: string;
  /**
   * Dated point-in-time record (only meaningful with kind 'record'):
   * the source tag reads HISTORICAL instead of VERIFIED RECORD, so a
   * dated snapshot can never share the treatment of a current
   * verified record. Additive — omitting it keeps prior semantics.
   */
  historical?: boolean;
}

/**
 * Source-tag labels (Taostats-quality transform §6.4): one short tag
 * per provenance kind, identical on every screen. Semantics are
 * unchanged from the kinds they rename — 'estimate' is a computed
 * derivation (its detail still says projection/derivation, never a
 * measurement) and 'unavailable' is UNKNOWN, never zero.
 */
export const PROVENANCE_LABEL: Record<ProvenanceKind, string> = {
  onchain: 'LIVE READ',
  record: 'VERIFIED RECORD',
  demo: 'DEMO SAMPLE',
  estimate: 'COMPUTED',
  unavailable: 'UNKNOWN',
};

/** Tag label for a full Provenance (HISTORICAL variant included). */
export function provenanceTagLabel(p: Provenance): string {
  if (p.kind === 'record' && p.historical) return 'HISTORICAL';
  return PROVENANCE_LABEL[p.kind];
}

/** Build a Provenance from a legacy source kind plus optional detail. */
export function provenanceForSource(
  kind: ProvenanceKind,
  extra: Omit<Provenance, 'kind'> = {},
): Provenance {
  return { kind, ...extra };
}

/* ------------------------------------------------------------------ */
/* Shell axes (Phase 8.5.83, S1). The env-bar renders these as four    */
/* separate cells — environment, RPC connection, current configured-  */
/* address check, historical record — and never merges them into one  */
/* verdict. Screens that need the same wording reuse these helpers    */
/* instead of re-deriving it locally.                                  */
/* ------------------------------------------------------------------ */

export interface AxisStatus {
  /** Short value shown as the cell's headline. */
  label: string;
  /** One-line explanation under the label. */
  detail: string;
  /**
   * Trust pill to show beside the label, or null when a pill would
   * over-claim. In particular a connected RPC gets NO pill: connection
   * alone is not HEALTHY, and HEALTHY is reserved for the overall
   * posture from derivePosture().
   */
  state: TrustState | null;
}

export interface AxisLoadOpts {
  loading?: boolean;
  /** Load failure message, when the axis read itself failed. */
  error?: string | null;
}

/** Axis 2 — RPC connection. Demo is always NOT CONNECTED. */
export function deriveConnectionAxis(
  source: EnvironmentKind,
  connection: ConnectionState | null,
  opts: AxisLoadOpts = {},
): AxisStatus {
  if (source === 'demo') {
    return {
      label: 'NOT CONNECTED',
      detail:
        'Demo environment: no RPC connection is attempted and nothing current is observed.',
      state: 'NOT CONNECTED',
    };
  }
  if (!connection) {
    return opts.error
      ? {
          label: 'Connection check failed',
          detail: opts.error,
          state: 'UNKNOWN',
        }
      : {
          label: 'Checking connection…',
          detail: 'RPC check has not completed yet; no health claim is made.',
          state: 'UNKNOWN',
        };
  }
  if (connection.status === 'connected') {
    const block =
      connection.blockNumber !== undefined
        ? ` · block ${connection.blockNumber.toLocaleString('en-US')}`
        : '';
    return {
      label: `Connected · chain ${connection.chainId ?? 'unknown'}${block}`,
      detail:
        'Read-only RPC reads. A connected RPC alone does not mean the deployment is verified or healthy.',
      state: null,
    };
  }
  return {
    label:
      connection.status === 'error'
        ? 'NOT CONNECTED — RPC error'
        : 'NOT CONNECTED',
    detail:
      connection.lastError ??
      'The RPC endpoint did not answer; current state cannot be observed.',
    state: 'NOT CONNECTED',
  };
}

/**
 * Axis 3 — current configured-address check against the connected
 * chain. This is about THIS session's configured addresses only; it
 * neither proves nor disproves the historical verified-deployment
 * record (axis 4), and in demo nothing is checked at all — which must
 * never be worded as "unverified deployment".
 */
export function deriveAddressCheckAxis(
  source: EnvironmentKind,
  verification: VerificationState | null,
  opts: AxisLoadOpts & { connection?: ConnectionState | null } = {},
): AxisStatus {
  if (source === 'demo') {
    return {
      label: 'Not checked (demo)',
      detail:
        'No configured addresses are checked against a chain in demo. This says nothing about the historical verified record.',
      state: null,
    };
  }
  if (!verification) {
    return opts.error
      ? {
          label: 'Address check failed',
          detail: opts.error,
          state: 'UNKNOWN',
        }
      : {
          label: 'Check pending…',
          detail:
            'Configured-address verification has not completed yet; no claim is made.',
          state: 'UNKNOWN',
        };
  }
  if (verification.verified) {
    return {
      label: 'Verified for this session',
      detail:
        'Contract code is present at every configured address on the connected chain.',
      state: null,
    };
  }
  if (opts.connection && opts.connection.status !== 'connected') {
    return {
      label: 'Cannot check — RPC not connected',
      detail:
        'Configured addresses cannot be verified until the RPC answers. The historical record does not substitute for this check.',
      state: 'UNKNOWN',
    };
  }
  return {
    label: 'Unverified for this session',
    detail:
      'Configured addresses are not confirmed on the connected chain — do not treat these reads as a confirmed deployment.',
    state: 'UNKNOWN',
  };
}
