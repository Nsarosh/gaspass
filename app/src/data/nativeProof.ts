/**
 * nativeProof.ts — Track 1 native (type 0x53) sponsored-transaction
 * record: all 13 sponsored transactions, in order.
 *
 * Sources (exact values only, nothing estimated):
 * - Steps 1–2 (2026-12-13): evidence/native-funding-live/RESULT.md
 *   + results.json (boundary run(0) / control run(1)).
 * - Steps 3–8 (2026-12-15): evidence/native-proof-extended/RESULT.md
 *   + results.json (M sequence S1/S2/S3/S5/S8/M6), branch
 *   native-proof-extended-evidence @ 7c3b8f5.
 * - Steps 9–13 (2026-12-15): evidence/native-proof-extended-f/
 *   RESULT.md + results.json (S4/S6/S7/S9/S10; registry-cap,
 *   selector-cap and per-tx-cap
 *   exact edges, per-sender freeze isolation + recovery).
 *
 * Imported ONLY by the Proof screen (lazy chunk) and verifyAll.ts,
 * so the homepage/index bundle carries none of this. This is a dated
 * HISTORICAL record, not a live registry read: the present-day
 * locked balance is UNKNOWN in the dashboard and is never restated.
 */
export interface NativeProofTx {
  step: number;
  /** Record label (evidence step id for steps 3–13). */
  label: string;
  date: string;
  hash: string;
  block: number;
  status: 0 | 1;
  expectedStatus: 0 | 1;
  gasUsed: number;
  senderDeltaWei: bigint;
  /** Fee taken from the organizer-locked balance, wei-exact. */
  feeWei: bigint;
}

export const NATIVE_LOCK = {
  lockedWei: 205_000_000_000_000_000_000n,
  lockTx: '0xf0743e58ad29a45989e99bf9b3e78bfa20b7b956ca408c0c6801862b84e850a8',
  lockBlock: 34_574_573,
  registryCapGwei: 10,
  sponsor: '0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3',
} as const;

export const NATIVE_PROOF_TXS: readonly NativeProofTx[] = [
  { step: 1, label: 'Boundary — run(0)', date: '2026-12-13', hash: '0x0450787374fa35e20cf8a05acc9447d59fe0b965bc5a95cec5a3d2c4369d8992', block: 34_575_495, status: 0, expectedStatus: 0, gasUsed: 113_693, senderDeltaWei: 0n, feeWei: 113_693_000_000_000n },
  { step: 2, label: 'Control — run(1)', date: '2026-12-13', hash: '0xcd9297da19f99fcb23b3eece8cae820dc5d5e05c059ef6d1c6da7d126d8ec8af', block: 34_575_506, status: 1, expectedStatus: 1, gasUsed: 113_726, senderDeltaWei: 0n, feeWei: 113_726_000_000_000n },
  { step: 3, label: 'S1 · Partial budget consumption', date: '2026-12-15', hash: '0x50e4002c4c18dd49dc5ed732515ce7dc6020815b251c693c66a86904c01805aa', block: 34_682_791, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 4, label: 'S2 · Approved-then-revert at 2 gwei maxFee', date: '2026-12-15', hash: '0x93f24173ec2c9ae0dd99ed3871de0b5c34f87aa62dcbb67381616b066c75e2e0', block: 34_682_823, status: 0, expectedStatus: 0, gasUsed: 101_393, senderDeltaWei: 0n, feeWei: 101_393_000_000_000n },
  { step: 5, label: 'S3 · Gas bound exact edge (300,000)', date: '2026-12-15', hash: '0xaf5fbf4be6cb30f9813be88e19a8634daf75a00bea646adf7888f7eaf3c21d36', block: 34_682_850, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 6, label: 'S5 · Success with target allowlist enabled', date: '2026-12-15', hash: '0xbaa1932b5e7320823ddbfe9d5aa7140262c0e82bcaf2bc373ed0b20889b1f953', block: 34_682_925, status: 1, expectedStatus: 1, gasUsed: 103_795, senderDeltaWei: 0n, feeWei: 103_795_000_000_000n },
  { step: 7, label: 'S8 · Freeze recovery', date: '2026-12-15', hash: '0xa925e87115e02073489603729260066cd57a018b1dbdb9549e099cea3c67e548', block: 34_683_038, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 8, label: 'M6 · Budget to exactly 0 (fail-closed then)', date: '2026-12-15', hash: '0x7d8dc4a3fa5dfbc7ccd2c43e70a367bef6e74da12894750ec212235464a530d9', block: 34_683_055, status: 1, expectedStatus: 1, gasUsed: 96_626, senderDeltaWei: 0n, feeWei: 96_626_000_000_000n },
  { step: 9, label: 'F S4 · Registry cap exact edge (maxFee 10 gwei = cap)', date: '2026-12-15', hash: '0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744', block: 34_687_990, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 10, label: 'F S6 · Selector cap exact edge', date: '2026-12-15', hash: '0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596', block: 34_688_102, status: 1, expectedStatus: 1, gasUsed: 103_626, senderDeltaWei: 0n, feeWei: 103_626_000_000_000n },
  { step: 11, label: 'F S7 · Per-tx reserve cap exact edge', date: '2026-12-15', hash: '0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5', block: 34_688_208, status: 1, expectedStatus: 1, gasUsed: 101_437, senderDeltaWei: 0n, feeWei: 101_437_000_000_000n },
  { step: 12, label: 'F S9 · Freeze isolation — A succeeds while B frozen, A budget to 0', date: '2026-12-15', hash: '0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd', block: 34_688_288, status: 1, expectedStatus: 1, gasUsed: 96_626, senderDeltaWei: 0n, feeWei: 96_626_000_000_000n },
  { step: 13, label: 'F S10 · Freeze recovery — B budget to exactly 0 (fail-closed)', date: '2026-12-15', hash: '0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765', block: 34_688_430, status: 1, expectedStatus: 1, gasUsed: 96_626, senderDeltaWei: 0n, feeWei: 96_626_000_000_000n },
] as const;

/**
 * F-sequence broadcast disclosure (steps 9–13), transcribed from
 * evidence/native-proof-extended-f/results.json `summary` +
 * `incidents`: 20 attempts, 18 landed (13 config + 5 sponsored);
 * the 2 rejected-not-landed FC10 attempts (TX_OVER_SIZE, nonce
 * unchanged) are disclosed, not counted as landed. Decline paths
 * were checkPayment previews only — 0 decline broadcasts. This is
 * the structured source the proof-report export derives from, so
 * the export never retypes these counts.
 */
export const NATIVE_F_SEQUENCE_DISCLOSURE = {
  attempts: 20,
  landed: 18,
  configBroadcasts: 13,
  newSponsored: 5,
  rejectedNotLanded: 2,
  declinesBroadcast: 0,
  declinesPreviewOnly: true,
  source: 'evidence/native-proof-extended-f/results.json (summary + incidents)',
} as const;

/** Exact PROS decimal for a wei amount (no rounding, trailing zeros trimmed). */
export function formatPros(wei: bigint): string {
  const sign = wei < 0n ? '-' : '';
  const abs = wei < 0n ? -wei : wei;
  const whole = abs / 1_000_000_000_000_000_000n;
  const frac = (abs % 1_000_000_000_000_000_000n).toString().padStart(18, '0').replace(/0+$/, '');
  return frac ? `${sign}${whole.toString()}.${frac}` : `${sign}${whole.toString()}`;
}

export const nativeTotalFeesWei = (): bigint =>
  NATIVE_PROOF_TXS.reduce((sum, tx) => sum + tx.feeWei, 0n);

export const nativeRemainingWei = (): bigint => NATIVE_LOCK.lockedWei - nativeTotalFeesWei();

/** Running locked balance after each step, computed in record order. */
export const nativeLockedAfterWei = (): bigint[] => {
  let locked = NATIVE_LOCK.lockedWei;
  return NATIVE_PROOF_TXS.map((tx) => {
    locked -= tx.feeWei;
    return locked;
  });
};
