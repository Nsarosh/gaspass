/**
 * liveEvidence.ts — the live-proven evidence base for the Phase 8.5.79
 * UI (Sergeant 2 scope: Streams, Security Center, Accounting, Analytics).
 *
 * Pure data + pure derivations. No React, no viem, no network.
 *
 * SOURCE OF TRUTH — every value below is copied from the Phase 8.5.76
 * live-proof dossier and its machine-readable artifacts:
 * - ~/workspace/8576-live-proof/Phase_8_5_76_Live_Proof.md
 * - ~/workspace/8576-live-proof/s1/results.json (full tx hashes, blocks,
 *   receipts, UserOperationEvent + SpendSettled decodes)
 * - ~/workspace/8576-live-proof/s3/monitor-report-public.json (monitor
 *   verdict, storm breakdown, spend-rate watch, event scan)
 * - ~/workspace/8576-live-proof/s3/S3_Monitoring_Report.md (dated
 *   2026-12-11 Dhaka)
 * - evidence/live-target-call/RESULT.md + results.json (op4, the real
 *   ReferenceApp run(1) target call via direct EntryPoint.handleOps,
 *   2026-12-11 evening Dhaka; no bundler claim)
 *
 * HONESTY RULES for this module:
 * - This ledger lists op1/op2/op3/op4/op5 (direct handleOps, historical
 *   labels unchanged). op6 (2026-12-13, self-hosted bundler, bundle tx
 *   0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c) and the quota-unit proof op are NOT ledger entries — their
 *   settlement fields are not in this schema; see
 *   evidence/bundler-live/RESULT.md and evidence/quota-redeploy/RESULT.md.
 *   op5 (2026-12-12): full-stack unit, registered scoped grant, direct
 *   handleOps (bundler unproven for op5) — evidence/full-stack-redeploy/HANDLEOPS_S2.md.
 * - Amounts are bigint gwei (exact). The I1 identity
 *   realised + unspentReserve == settledCost is COMPUTED here, never
 *   asserted by a hardcoded boolean — see `opAccounting()` and
 *   `verifyLiveEvidence()`.
 * - `deployments/atlantic-testnet.json` in the worktree is still a
 *   TEMPLATE (all addresses null at Phase 8.5.78 HEAD); the deployment
 *   addresses below come from the 8.5.76 artifacts, cross-checked
 *   against the MAIN repo's filled record
 *   (~/workspace/pharos-gaspass/deployments/atlantic-testnet.json,
 *   commit 91998ce, verified true, streamsEnabled false).
 * - The monitor snapshot is a POINT-IN-TIME snapshot (pinned block
 *   34,357,252, 2026-12-11 ~04:04 Dhaka). It is NOT a live feed and
 *   must be labelled dated with its age, never as current monitoring.
 *   Separately, a browser-local live detector feed (src/detectorFeed.ts)
 *   scans a bounded, labelled block window only while the Sponsor/AI
 *   Intelligence screens are open — singleton paymaster plus the
 *   per-policy unit and ScopedAuthorization proof paymasters when
 *   configured, registry, defender, EntryPoint — and reports UNKNOWN
 *   on failure/empty window. It is not a hosted backend, indexer, or
 *   background monitor, and it does not refresh this snapshot.
 */

export const GWEI_WEI = 1_000_000_000n;

/** Wei for a gwei amount (exact bigint arithmetic — no floats). */
export function gweiToWei(gwei: bigint): bigint {
  return gwei * GWEI_WEI;
}

/** "677,057 gwei" — thousands-separated, exact. */
export function formatGwei(gwei: bigint): string {
  return `${gwei.toLocaleString('en-US')} gwei`;
}

/** "677,057,000,000,000 wei" — exact wei, never rounded. */
export function formatWeiExact(wei: bigint): string {
  return `${wei.toLocaleString('en-US')} wei`;
}

/** Gwei rendered as PHRS with full precision (1 PHRS = 10^18 wei). */
export function formatGweiAsPhrs(gwei: bigint): string {
  const wei = gweiToWei(gwei);
  const whole = wei / 10n ** 18n;
  const frac = wei % 10n ** 18n;
  return `${whole}.${frac.toString().padStart(18, '0').replace(/0+$/, '') || '0'} PHRS`;
}

export const LIVE_EVIDENCE_SOURCE =
  'Phase 8.5.76 live proof + op4 live target call (2026-12-11 Dhaka) — dossier/results.json + evidence/live-target-call/results.json';
export const LIVE_EVIDENCE_DATE = '2026-12-11';

/** Verified deployment addresses (8.5.76 artifacts + the main repo's
 *  filled deployment record — NOT the worktree template file, which is
 *  still unfilled). Cross-checked: registry/defender/paymaster/
 *  reservation/policyId/entryPoint agree across s1/results.json,
 *  s3/monitor-report-public.json, and ~/workspace/pharos-gaspass/
 *  deployments/atlantic-testnet.json (commit 91998ce, verified true,
 *  streamsEnabled false). */
export const LIVE_ADDRESSES = {
  entryPoint: '0x0000000071727De22E5E9d8BAf0edAc6f37da032',
  registry: '0x3e83d1c9dfa0d13433f8e35517fe52bed92ce78e',
  defender: '0x11b6d8c46f3ea863bd29415f96f19d58d59fc68b',
  singletonPaymaster: '0x1CD0503bacfa3De01239C38987308c718A67e50E',
  unitPaymaster: '0x0430bd041cFdc7b151b306644afcc7a9af0af5fc',
  nft: '0xe87176463ce09285a129d05a7eacca053b15d739',
  liveAccount: '0x715e18f252CBC78b4855a0b01e6E7AEC648fBDDa',
  singletonReservation: '0xc65BEe0C4C8A5a359270c987AcC6B3c43dDee493',
  unitReservation: '0x1D603ad7974C8caBa5AC6e422918ca2f6c646c92',
  singletonPolicy: '0xd84e87f8630199f4aed996a0f34f3a79804d9a0f9dddfe39283620e4bb544fc3',
  unitPolicy: '0xcade1a2a380c957684bc91cadf91d06f00449c75ea505fcbdd3913021a6d149e',
  /** The stream controller on the live deployment is the zero address — streams are OFF. */
  streamController: '0x0000000000000000000000000000000000000000',
  explorerBase: 'https://atlantic.pharosscan.xyz',
} as const;

export interface LiveOpSettlement {
  /** SpendSettled.actualGasCost — the pre-postOp cost (gwei). */
  preGwei: bigint;
  streamPortionGwei: bigint;
  /** SpendSettled.basePortion == the settled cost (gwei). */
  baseGwei: bigint;
  /** SpendSettled.postOpGasReserveCost (gwei). */
  reserveGwei: bigint;
  /** EntryPoint postOp share of the reserve, re-derived live (gwei). */
  epPostOpShareGwei: bigint;
  /** reserve − EP postOp share (gwei). */
  unspentGwei: bigint;
  /** Paymaster settledSpent delta for this op (gwei). */
  settledSpentGwei: bigint;
  depositBeforeWei: bigint;
  depositAfterWei: bigint;
  /** expectedDeposit − live deposit, re-derived live (gwei). */
  residueGwei: bigint;
}

export interface LiveOp {
  tag: 'op1-singleton' | 'op2-unit' | 'op3-singleton' | 'op4-unit' | 'op5-full-stack';
  paymasterKind: 'singleton' | 'unit' | 'full-stack';
  paymaster: string;
  policyId: string;
  reservation: string;
  account: string;
  userOpHash: string;
  nonce: number;
  /** Worst-case reservation committed by reserve() (gwei). */
  worstCaseGwei: bigint;
  reserveTx: { hash: string; block: number; gasUsed: number };
  handleOpsTx: { hash: string; block: number; gasUsed: number; status: 0 | 1 };
  outcome: string;
  failureReason: string | null;
  /** UserOperationEvent — null when the bundle tx reverted (op1: 0 logs). */
  uoe: { actualGasCostGwei: bigint; actualGasUsed: bigint; success: boolean } | null;
  settlement: LiveOpSettlement | null;
}

/** The five I1-ledger UserOps (op1–op5). Dec-13 proofs below are
 * live too, but sit outside this ledger and its I1 totals. */
export const LIVE_OPS: readonly LiveOp[] = [
  {
    tag: 'op1-singleton',
    paymasterKind: 'singleton',
    paymaster: LIVE_ADDRESSES.singletonPaymaster,
    policyId: LIVE_ADDRESSES.singletonPolicy,
    reservation: LIVE_ADDRESSES.singletonReservation,
    account: LIVE_ADDRESSES.liveAccount,
    userOpHash: '0x7e37aed23e5afa819aadb67650f7c65d8af8a28a2b19e373659d8670e14abf81',
    nonce: 0,
    worstCaseGwei: 1_170_000n,
    reserveTx: {
      hash: '0x55c59e0c84397eb83bc5aa72ec7f5f4f00d633a99986d12cdcc1ca612d3bccfc',
      block: 34_355_830,
      gasUsed: 336_739,
    },
    handleOpsTx: {
      hash: '0x512b8f821d881833f7abccd82bf2038a87c6fa027ed4b11c11ac5314cbe78cda',
      block: 34_355_831,
      gasUsed: 286_101,
      status: 0,
    },
    outcome:
      'FAILED on-chain — bundle tx reverted FailedOp(0, "AA95 out of gas"). Forge estimated the tx at 650,378 gas but the op declared 1,170,000 gas total. Diagnosis proven by eth_call replay (650,378 → AA95; 1,500,000 → clean).',
    failureReason: 'FailedOp(0, "AA95 out of gas") — bundle gas limit below the op declared total',
    uoe: null,
    settlement: null,
  },
  {
    tag: 'op2-unit',
    paymasterKind: 'unit',
    paymaster: LIVE_ADDRESSES.unitPaymaster,
    policyId: LIVE_ADDRESSES.unitPolicy,
    reservation: LIVE_ADDRESSES.unitReservation,
    account: LIVE_ADDRESSES.liveAccount,
    userOpHash: '0xefe119d8c37484eaaf19c754366d50604639ec214a88245a256d881f7e55c670',
    nonce: 0,
    worstCaseGwei: 1_170_000n,
    reserveTx: {
      hash: '0xf2bc41621b4bfba4b42d77a7f1ee38bba57535f13f7d5ba82e357a92033b0263',
      block: 34_356_572,
      gasUsed: 336_727,
    },
    handleOpsTx: {
      hash: '0xa2015281f008e049ee1ccb78c21a7925312465dfae743ef83cb088c3eae18084',
      block: 34_356_572,
      gasUsed: 643_855,
      status: 1,
    },
    outcome: 'SUCCESS — first live sponsored UserOp via the unit paymaster.',
    failureReason: null,
    uoe: { actualGasCostGwei: 677_057n, actualGasUsed: 677_057n, success: true },
    settlement: {
      preGwei: 268_241n,
      streamPortionGwei: 0n,
      baseGwei: 918_241n,
      reserveGwei: 650_000n,
      epPostOpShareGwei: 408_816n,
      unspentGwei: 241_184n,
      settledSpentGwei: 674_540n,
      depositBeforeWei: 2_000_000_000_000_000_000n,
      depositAfterWei: 1_999_322_943_000_000_000n,
      residueGwei: 2_517n,
    },
  },
  {
    tag: 'op3-singleton',
    paymasterKind: 'singleton',
    paymaster: LIVE_ADDRESSES.singletonPaymaster,
    policyId: LIVE_ADDRESSES.singletonPolicy,
    reservation: LIVE_ADDRESSES.singletonReservation,
    account: LIVE_ADDRESSES.liveAccount,
    userOpHash: '0xe791019a21b5801a46491417ebb0788429c48d75701637b44b74c6e8ab1274b3',
    nonce: 1,
    worstCaseGwei: 1_170_000n,
    reserveTx: {
      hash: '0x5975a862bb4595c42914da54a1815c59cb44eb887d5a5e5ff691e074094fa1a1',
      block: 34_356_647,
      gasUsed: 285_439,
    },
    handleOpsTx: {
      hash: '0xe929c8765f452cfeb6a022a1db619d6b4b2a020f2d21f0ba726739083dd4f195',
      block: 34_356_647,
      gasUsed: 624_109,
      status: 1,
    },
    outcome: 'SUCCESS — first live sponsored UserOp via the singleton paymaster.',
    failureReason: null,
    uoe: { actualGasCostGwei: 644_597n, actualGasUsed: 644_597n, success: true },
    settlement: {
      preGwei: 251_171n,
      streamPortionGwei: 0n,
      baseGwei: 901_171n,
      reserveGwei: 650_000n,
      epPostOpShareGwei: 393_426n,
      unspentGwei: 256_574n,
      settledSpentGwei: 643_790n,
      depositBeforeWei: 5_000_000_000_000_000_000n,
      depositAfterWei: 4_999_355_403_000_000_000n,
      residueGwei: 807n,
    },
  },
  {
    tag: 'op4-unit',
    paymasterKind: 'unit',
    paymaster: LIVE_ADDRESSES.unitPaymaster,
    policyId: LIVE_ADDRESSES.unitPolicy,
    reservation: LIVE_ADDRESSES.unitReservation,
    account: LIVE_ADDRESSES.liveAccount,
    userOpHash: '0xee3f8ebe54c70c02de79a19dcd7683f204690ccde9659f18eb9c5bc6f26a8426',
    nonce: 2,
    worstCaseGwei: 1_170_000n,
    reserveTx: {
      hash: '0x71e99abff949285efb0af11078c747383ec3b1702fa75eb2e8608b0f3fe6720d',
      block: 34_421_726,
      gasUsed: 342_358,
    },
    handleOpsTx: {
      hash: '0x78f75f252e4755a6522b76d886cc01cc607c78bb0ee3f842835767872e4dd168',
      block: 34_421_761,
      gasUsed: 486_296,
      status: 1,
    },
    outcome:
      'SUCCESS — real target call execute(ReferenceApp, 0, run(1)) via the unit paymaster and direct EntryPoint.handleOps for this op (self-hosted bundler transport proven later as op6, 2026-12-13; no public bundler).',
    failureReason: null,
    uoe: { actualGasCostGwei: 534_051n, actualGasUsed: 534_051n, success: true },
    settlement: {
      preGwei: 262_122n,
      streamPortionGwei: 0n,
      baseGwei: 912_122n,
      reserveGwei: 650_000n,
      epPostOpShareGwei: 271_929n,
      unspentGwei: 378_071n,
      settledSpentGwei: 533_225n,
      depositBeforeWei: 1_999_322_943_000_000_000n,
      depositAfterWei: 1_998_788_892_000_000_000n,
      residueGwei: -826n,
    },
  },
  {
    tag: 'op5-full-stack',
    paymasterKind: 'full-stack',
    paymaster: '0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7',
    policyId: '0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3',
    reservation: '0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6',
    account: LIVE_ADDRESSES.liveAccount,
    userOpHash: '0xea3feca5449914527d8d3979d90153a56d5059939c8427996cf5232a15d0f3e8',
    nonce: 3,
    worstCaseGwei: 1_170_000n,
    reserveTx: {
      hash: '0xe245eea08b2611b7aab40d0489f191479270f994749ce42fb88c91a85c33604f',
      block: 34_440_315,
      gasUsed: 359_159,
    },
    handleOpsTx: {
      hash: '0x1e3ae6335bba1d4551dab2b80c42454fd3c2691dfa3c39d0f70fb083c7a7a6d1',
      block: 34_440_348,
      gasUsed: 647_644,
      status: 1,
    },
    outcome:
      'SUCCESS — full-stack sponsored UserOp execute(ReferenceApp, 0, run(1)) under the registered scoped grant, via direct EntryPoint.handleOps for this op (self-hosted bundler transport proven later as op6, 2026-12-13; no public bundler).',
    failureReason: null,
    uoe: { actualGasCostGwei: 680_425n, actualGasUsed: 680_425n, success: true },
    settlement: {
      preGwei: 273_845n,
      streamPortionGwei: 0n,
      baseGwei: 923_845n,
      reserveGwei: 650_000n,
      epPostOpShareGwei: 406_580n,
      unspentGwei: 243_420n,
      settledSpentGwei: 679_547n,
      depositBeforeWei: 100_000_000_000_000_000n,
      depositAfterWei: 99_319_575_000_000_000n,
      residueGwei: -878n,
    },
  },
] as const;

/* ------------------------------------------------------------------ */
/* Dec-13 live proofs (2026-12-13) — OUTSIDE the I1 ledger above.   */
/* op6 proved the self-hosted bundler path and the quota unit        */
/* proved maximal QuotaEngine enforcement; neither is a LIVE_OPS     */
/* entry, so accountingTotals()/verifyLiveEvidence() (op2–op5) are   */
/* unchanged by them. Sources: evidence/bundler-live/RESULT.md and   */
/* evidence/quota-redeploy/RESULT.md.                                */
/* ------------------------------------------------------------------ */

export const DEC13_LIVE_PROOFS = {
  date: '2026-12-13',
  op6Bundler: {
    bundleTx: '0x6d6f40ad73ec12e7e1bc420da7c2f0adf9f39006fcd0929d04d3d62ca3f5364c',
    block: 34_537_038,
    success: true,
    senderSpentWei: 0n,
    /** Own loopback shim only — no public bundler, mempool, or ERC-7562. */
    scope: 'self-hosted loopback shim; no public bundler',
    evidence: 'evidence/bundler-live/RESULT.md',
  },
  quotaUnit: {
    paymaster: '0x73570EC757E9d7a717E1f5B485874C8146299D2A',
    engine: '0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE',
    policyId: '0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937',
    isLive: true,
    streamsEnabled: false,
    depositPhrs: '0.09',
    proofSuccess: true,
    consumedWei: 1_018_738_000_000_000n,
    /** Maximal on this unit only; not dashboard-read. */
    scope: 'quota unit only; legacy/dashboard-read units advisory-only',
    evidence: 'evidence/quota-redeploy/RESULT.md',
  },
} as const;

export interface OpAccounting {
  /** UserOperationEvent.actualGasCost — the realised cost (gwei). */
  realisedGwei: bigint;
  unspentGwei: bigint;
  /** SpendSettled.basePortion — the settled cost (gwei). */
  settledGwei: bigint;
  /** realised + unspent − settled. 0 when the I1 identity holds exactly. */
  differenceGwei: bigint;
  identityHolds: boolean;
  /** worstCase − settled: the reservation released at settlement (gwei). */
  releasedGwei: bigint;
  /** pre + reserve − settled. 0 when SpendSettled is internally consistent. */
  settlementConsistent: boolean;
  /** reserve − EP postOp share − unspent. 0 when the reserve splits exactly. */
  reserveSplitHolds: boolean;
}

/**
 * I1 per-op accounting, COMPUTED from the evidence values — never a
 * hardcoded PASS. Returns null for op1 (no settlement exists: the
 * bundle tx reverted with 0 logs, so there is nothing to reconcile).
 */
export function opAccounting(op: LiveOp): OpAccounting | null {
  if (op.uoe === null || op.settlement === null) return null;
  const s = op.settlement;
  const realisedGwei = op.uoe.actualGasCostGwei;
  const settledGwei = s.baseGwei;
  const differenceGwei = realisedGwei + s.unspentGwei - settledGwei;
  return {
    realisedGwei,
    unspentGwei: s.unspentGwei,
    settledGwei,
    differenceGwei,
    identityHolds: differenceGwei === 0n,
    releasedGwei: op.worstCaseGwei - settledGwei,
    settlementConsistent: s.preGwei + s.reserveGwei - settledGwei === 0n,
    reserveSplitHolds: s.reserveGwei - s.epPostOpShareGwei - s.unspentGwei === 0n,
  };
}

/** Totals across the settled ops (op2 + op3 + op4 + op5), computed — not hardcoded. */
export function accountingTotals(): {
  realisedGwei: bigint;
  unspentGwei: bigint;
  settledGwei: bigint;
  releasedGwei: bigint;
  residueGwei: bigint;
  settledOps: number;
} {
  let realisedGwei = 0n;
  let unspentGwei = 0n;
  let settledGwei = 0n;
  let releasedGwei = 0n;
  let residueGwei = 0n;
  let settledOps = 0;
  for (const op of LIVE_OPS) {
    const a = opAccounting(op);
    if (a === null || op.settlement === null) continue;
    settledOps += 1;
    realisedGwei += a.realisedGwei;
    unspentGwei += a.unspentGwei;
    settledGwei += a.settledGwei;
    releasedGwei += a.releasedGwei;
    residueGwei += op.settlement.residueGwei;
  }
  return { realisedGwei, unspentGwei, settledGwei, releasedGwei, residueGwei, settledOps };
}

/**
 * Re-checks every live invariant from the raw evidence values.
 * Returns the list of failures — empty means every identity holds.
 * The UI renders this computed result; it never hardcodes "PASS".
 */
export function verifyLiveEvidence(): string[] {
  const failures: string[] = [];
  for (const op of LIVE_OPS) {
    const a = opAccounting(op);
    if (op.tag === 'op1-singleton') {
      if (a !== null) failures.push('op1 must have no accounting (no settlement)');
      if (op.uoe !== null) failures.push('op1 must have no UserOperationEvent (0 logs)');
      continue;
    }
    if (a === null) {
      failures.push(`${op.tag}: missing accounting for a successful op`);
      continue;
    }
    if (!a.identityHolds)
      failures.push(`${op.tag}: I1 identity fails (difference ${a.differenceGwei} gwei)`);
    if (!a.settlementConsistent)
      failures.push(`${op.tag}: SpendSettled pre + reserve != base`);
    if (!a.reserveSplitHolds)
      failures.push(`${op.tag}: reserve split fails (reserve != EP share + unspent)`);
    if (op.settlement !== null) {
      const depositDelta =
        op.settlement.depositBeforeWei - op.settlement.depositAfterWei;
      if (depositDelta !== gweiToWei(a.realisedGwei))
        failures.push(`${op.tag}: EP deposit delta != realised cost`);
      if (op.settlement.streamPortionGwei !== 0n)
        failures.push(`${op.tag}: stream portion must be 0 (streams OFF, base-only)`);
    }
  }
  const t = accountingTotals();
  if (t.settledOps !== 4) failures.push(`expected 4 settled ops, got ${t.settledOps}`);
  if (t.realisedGwei + t.unspentGwei !== t.settledGwei)
    failures.push('totals: realised + unspent != settled');
  return failures;
}

/* ------------------------------------------------------------------ */
/* Monitor snapshot — Phase 8.5.76, S3 final public run.              */
/* POINT IN TIME, not a live feed. Screens must show its age.         */
/* ------------------------------------------------------------------ */

export interface StormBreakdown {
  StreamPausedFallbackToBase: number;
  StreamStipendExhaustionFallbackToBase: number;
  StreamDebitUnverifiedFallbackToBase: number;
  StreamCancelledFallbackToBase: number;
  StreamSpenderRevokedFallbackToBase: number;
  StreamControllerPinMismatchFallbackToBase: number;
  spendSettledZeroStream: number;
}

export const MONITOR_SNAPSHOT = {
  verdict: 'HEALTHY' as const,
  /** The monitor flagged attention: 1 lone base-only settlement with zero named fallback events (S2P4 signature — a zero-accrued revoke/cancel settles base-only). Diagnostic only; the funding verdict stayed HEALTHY. */
  attention: true,
  attentionReason:
    '1 lone base-only SpendSettled with zero named fallback events in the scan window — S2P4 signature (a zero-accrued revoke/cancel settles base-only with no fallback event). Diagnostic only; it never changes the funding verdict.',
  runDateDhaka: '2026-12-11',
  pinnedBlock: 34_357_252,
  /** Pinned-block timestamp: 2026-12-11 04:04 Dhaka. */
  pinnedBlockTimestampUnix: 1_796_940_247,
  latestBlock: 34_357_277,
  window: { fromBlock: 34_330_630, toBlock: 34_357_247 },
  storm: {
    count: 1,
    threshold: 10,
    /** Alerting was NOT enabled in the final public run (detected=false). The threshold-1 probe run (alerting ON) also saw 0 before traffic. */
    alertingEnabledInFinalRun: false,
    detected: false,
    breakdown: {
      StreamPausedFallbackToBase: 0,
      StreamStipendExhaustionFallbackToBase: 0,
      StreamDebitUnverifiedFallbackToBase: 0,
      StreamCancelledFallbackToBase: 0,
      StreamSpenderRevokedFallbackToBase: 0,
      StreamControllerPinMismatchFallbackToBase: 0,
      spendSettledZeroStream: 1,
    } as StormBreakdown,
  },
  uoeCount: 2,
  postOpRevertCount: 0,
  malformedLogs: 0,
  spendRateWatch: {
    /** Defender spend-rate threshold (wei/s) over a 1h window. */
    thresholdWeiPerSecond: 875_388_222_222_222n,
    windowSeconds: 3600,
    observedWeiPerSecond: 250_325_277_777n,
    wouldTrip: false,
    breakerTripped: false,
  },
  streamCancellations: {
    scanned: false,
    reason: 'No stream controller configured (zero address) — no cancel scan possible.',
  },
  webhook: {
    configured: false,
    note: 'No webhook endpoint is configured anywhere; the POST mechanism was proven against a local listener only. Live delivery is unexercised.',
  },
  daemon: {
    note: 'Bounded ~15-minute / 9-run long-run only — all HEALTHY, consecutive_errors 0, clean SIGTERM stop. Not a multi-hour stability proof.',
    runs: 9,
    consecutiveErrors: 0,
  },
  walletA: {
    /** Exact: final balance + total spend (the dossier's 0.027063 is rounded). */
    balanceBeforeWei: 27_062_716_966_846_362n,
    balanceAfterWei: 24_613_113_963_075_105n,
    nonceBefore: 35,
    nonceAfter: 46,
    totalSpendWei: 2_449_603_003_771_257n,
  },
} as const;

/* ------------------------------------------------------------------ */
/* Full-stack unit (2026-12-12, steps 1-19; grant + op5 proven).    */
/* Source: evidence/full-stack-redeploy/RESULT.md + results.json;     */
/* record deployments/atlantic-full-stack-unit.json. HEAD contracts   */
/* (per-op scope + S1-02/03/04) with defender + reservation, streams  */
/* OFF. Grant registered step 19 (tx 0xbe2801a8…, block 34,439,906,  */
/* maxCost 0.005 PHRS, expiry 1799609177) with live discrimination;   */
/* op5 sponsored run(1) UserOp proven via direct handleOps (bundler   */
/* unproven). Singleton/unit/proof unchanged and scope-blind.         */
/* ------------------------------------------------------------------ */

export const FULL_STACK_UNIT = {
  date: '2026-12-12',
  lib: '0x4983fd0fdff776f1e98a0a01b6478cb2a28de5a9',
  registry: '0x229470a14bb09BBc1f8830D8F1a1E5713fF47878',
  scopedAuthorization: '0xA6b9fe4383Bd81339371ba15F41839c2fF1D38C1',
  defender: '0x56DE1710Bdd9f186f3355307617E333ae3F80F7E',
  paymaster: '0xE99EBb90b55cCD63dE0C5e9942809C388f8d81B7',
  reservation: '0x61FAa2e4716D2D1270f360Ad1BdcD62066f49bA6',
  policyId: '0x093b59ae669b6ea301cb6285d907a0677181937ae64ca68e5d763746ce5813f3',
  entryPointDepositWei: 99_319_575_000_000_000n,
  entryPointDepositBeforeOp5Wei: 100_000_000_000_000_000n,
  isLive: true,
  streamsEnabled: false,
  grantRegistered: true,
  grantTx: '0xbe2801a8ee58a11f2839f67a9c7784e718a9b0cc304927ad9a297de3cde7066f',
  grantBlock: 34_439_906,
  sponsoredUserOpsClaimed: 1,
  deployTxCount: 18,
  firstBlock: 34_438_429,
  lastBlock: 34_438_529,
  totalOutlayWei: 122_674_281_022_674_281n,
  outlayCapWei: 130_000_000_000_000_000n,
  verificationChecksPassed: 67,
  verificationChecksTotal: 67,
  evidence: 'evidence/full-stack-redeploy/RESULT.md',
} as const;

/* ------------------------------------------------------------------ */
/* Open limitations the UI must state, not hide.                      */
/* ------------------------------------------------------------------ */

export const OPEN_LIMITATIONS = {
  streamsOff: {
    title: 'Streams OFF',
    body: 'No stream controller is configured on the live deployment (zero address, no pin). All four settled live ops (op2/op3/op4/op5) settled base-only (stream portion 0). The stream-settled I1 variant is unproven, and no stream lifecycle exists to display.',
  },
  quotaEngine: {
    title: 'QuotaEngine — maximal live on quota unit only; advisory-only on dashboard-read legacy units',
    body: 'Maximal (fully-configured) QuotaEngine enforcement is live on the new quota unit only (paymaster 0x73570EC757E9d7a717E1f5B485874C8146299D2A, engine 0x9DBc2CF39843D5b6619284984bda8e80DaBDD4FE, policy 0xc459a5dbfbfaa24225a8396f2cc8db3374ba5c682f3255ff8ae3c82ff87db937, deployed 2026-12-13, isLive, deposit 0.09 PHRS, streams OFF; proof op success=true, engine consumed 1,018,738,000,000,000 wei, net 0.120195014030999493 PHRS; evidence/quota-redeploy/RESULT.md). This dashboard reads the legacy singleton/unit/proof paymasters, where maximal QuotaEngine remains advisory-only (old stipends: first-write consume ~243k gas exceeds the 150k forward stipend; check() 107,855 exceeds the 60k stipend). The quota unit is not dashboard-read. Quota figures come from registry/paymaster reads.',
  },
  postOp: {
    title: 'PostOpRevertReason decoding — NOT proven live',
    body: 'No live instance exists: 0 PostOpRevertReason events in the full scan (34,330,630 → 34,356,977), and the event does not exist in the GasPass contracts (it exists only in the EntryPoint v0.7 interface). Decoder self-test passed on synthetic vectors only.',
  },
  detectorFeed: {
    title: 'Detector feed — browser-local and bounded; D2 episodes still unavailable',
    body: 'The live detector feed (src/detectorFeed.ts) is a bounded read-only eth_getLogs scan in this browser, run only while the Sponsor/AI Intelligence screens are open: singleton paymaster plus per-policy unit and ScopedAuthorization proof paymasters when configured, registry, defender, and EntryPoint over a labelled block window, UNKNOWN on failure or an empty window. It is not a hosted backend, indexer, or background monitor, and screens that do not run it (including the adapter intelligence sections) show the reason rather than rows. Detector-inferred D2 fallback episodes remain unavailable: there is no dedicated fallback event in the contracts and episodes are inferred from SpendSettled settlements — observed fallback-kind events on Sponsor Intelligence are not inferred episodes. The dated monitor snapshot (2026-12-11 ~04:04 Dhaka, pinned block 34,357,252) is a historical record, not refreshed by the feed.',
  },
  liveAdapter: {
    title: 'Dashboard live reads — read-only RPC; no indexer / no public bundler; detector feed is browser-local',
    body: 'The hosted dashboard defaults to live read-only RPC reads of the configured Atlantic contracts (LIVE only where actually read; RPC failure shows NOT CONNECTED / UNKNOWN). No indexer and no public bundler exist (the Dec-13 op6 proof used our own loopback bundler shim, which is not a hosted or public service); the only detector feed is the bounded browser-local scan on the Sponsor/AI Intelligence screens (singleton/unit/proof paymasters when configured, labelled window, UNKNOWN when unavailable) — no hosted backend or background monitoring. History lists resolve to an explicit "unavailable — no indexer" state in live mode, and stream/trust reads report UNCONFIGURED (none deployed).',
  },
  residueDrift: {
    title: 'Residue drift — open question',
    body: 'The reconstruction residues are +2,517 gwei (op2), +807 gwei (op3), −826 gwei (op4) and −878 gwei (op5): four samples with mixed sign. Whether this is per-op noise or accumulating drift is unknown; the samples do not support a linear-drift claim.',
  },
  r23: {
    title: 'R-23 — CLOSED on closure unit only; OPEN-but-unarmed on legacy units',
    body: 'R-23 is CLOSED on the latched R-23 closure unit only (2026-12-12, streams ON there); it remains OPEN-but-unarmed on the legacy/dashboard-read units (streams OFF there), with residual risk on any legacy/unlatched unit. The Security Center shows the evidence for each class; it never claims protection beyond the closure unit.',
  },
  fs11: {
    title: 'F-S1-1 — PROVEN by test; fail-closed accepted by owner decision',
    body: 'Any permissionless direct deposit above δ (0.001 ether) permanently bricks the paymaster for that policy (sticky halt). No live halt event occurred in the dated record — the monitor snapshot (2026-12-11 ~04:04 Dhaka, pinned block 34,357,252) was HEALTHY and the singleton + unit paymasters then reported isLive (the later proof paymaster is a separate minimal unit). Owner decision (2026-12-08): accept fail-closed, with monitoring and redeploy recovery as mandatory controls; locked surplus is never represented as recoverable, and this is not classified as fixed or discharged.',
  },
} as const;

/** Explorer link for a tx hash on Pharos Atlantic. */
export function explorerTxUrl(hash: string): string {
  // DAY1-S2: never splice unvalidated text into an href path.
  return /^0x[0-9a-fA-F]{64}$/.test(hash)
    ? `${LIVE_ADDRESSES.explorerBase}/tx/${hash}`
    : LIVE_ADDRESSES.explorerBase;
}

/** Explorer link for an address on Pharos Atlantic. */
export function explorerAddressUrl(address: string): string {
  return /^0x[0-9a-fA-F]{40}$/.test(address)
    ? `${LIVE_ADDRESSES.explorerBase}/address/${address}`
    : LIVE_ADDRESSES.explorerBase;
}
