/**
 * runway.ts — water-level / runway derivation for the hosted dashboard.
 * Pure functions, bigint-exact. Reuses recorded live evidence (deposit
 * after each settled op + realised burn) and, when the adapter read a
 * live EntryPoint deposit, that deposit. Missing/zero burn or missing
 * deposit yields UNKNOWN (null fields) — never a fabricated runway.
 * Runway is an estimate at the observed mean burn, not a guarantee:
 * future ops may declare larger gas limits (Pharos charges by limit).
 */
import { LIVE_OPS } from './data/liveEvidence.ts';

export interface Runway {
  status: 'known' | 'unknown';
  depositWei: bigint | null;
  meanBurnWei: bigint | null;
  /** Whole further ops at mean burn (floor), null when unknown. */
  opsRemaining: bigint | null;
  sampleOps: number;
  basis: string;
}

export function computeRunway(depositWei: bigint | null, burnWeiSamples: readonly bigint[]): Runway {
  const samples = burnWeiSamples.filter((b) => b > 0n);
  if (depositWei === null || depositWei < 0n || samples.length === 0) {
    return { status: 'unknown', depositWei, meanBurnWei: null, opsRemaining: null,
      sampleOps: samples.length,
      basis: 'UNKNOWN — deposit unread or no settled-op burn sample; no runway stated.' };
  }
  const mean = samples.reduce((a, b) => a + b, 0n) / BigInt(samples.length);
  if (mean === 0n) return { status: 'unknown', depositWei, meanBurnWei: null,
    opsRemaining: null, sampleOps: samples.length, basis: 'UNKNOWN — zero mean burn.' };
  return { status: 'known', depositWei, meanBurnWei: mean,
    opsRemaining: depositWei / mean, sampleOps: samples.length,
    basis: `Estimate only: deposit / mean realised burn over ${samples.length} settled live op(s); declared-gas charging means larger future limits burn faster.` };
}

/** Recorded burn samples (realised actualGasCost, wei) from op2–op5. */
export function recordedBurnSamplesWei(): bigint[] {
  return LIVE_OPS.filter((o) => o.uoe !== null && o.uoe.success)
    .map((o) => o.uoe!.actualGasCostGwei * 1_000_000_000n);
}

/** Latest recorded deposit per topology from the evidence record (dated). */
export function recordedDeposits(): { topology: string; depositWei: bigint; asOfBlock: number }[] {
  const latest = new Map<string, { topology: string; depositWei: bigint; asOfBlock: number }>();
  for (const op of LIVE_OPS) {
    if (!op.settlement) continue;
    latest.set(op.paymasterKind, { topology: op.paymasterKind,
      depositWei: op.settlement.depositAfterWei, asOfBlock: op.handleOpsTx.block });
  }
  return [...latest.values()];
}
