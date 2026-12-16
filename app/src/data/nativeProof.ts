/**
 * nativeProof.ts — Track 1 native (type 0x53) sponsored-transaction
 * record: all 21 sponsored transactions, in order.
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
 * - Steps 14–21 (2026-12-16): evidence/native-round3/RESULT.md
 *   + results.json (round-3 sponsored sequence, incl. the two
 *   disclosed service-restart resume reruns at steps 20–21).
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
  { step: 14, label: 'R3 S14 · run(0) approved-then-revert', date: '2026-12-16', hash: '0xc5a3b7f7bd04c7ff1160ca088ade4ffc021e603aceeb0165479f843830723fb6', block: 34736533, status: 0, expectedStatus: 0, gasUsed: 101_393, senderDeltaWei: 0n, feeWei: 101_393_000_000_000n },
  { step: 15, label: 'R3 S15 · Gas bound exact edge (300,000)', date: '2026-12-16', hash: '0x8cb4cb5d3eb06594fd422fc0cff3b5d04d1c4a7f8689034a704d7137a73137a0', block: 34736550, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 16, label: 'R3 S17 · Tight gas limit (120,000)', date: '2026-12-16', hash: '0x36d42086013b1f8b2e48f296aeec5d3d09239c40b1b053a9ea326d5730439ce4', block: 34736579, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 17, label: 'R3 S18 · Tip 1 wei at 2 gwei maxFee', date: '2026-12-16', hash: '0xe23890525ca4dbd446b7f567e0cac0d0d77a696abe2a29b2a9601101e221f771', block: 34736596, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_101_426n },
  { step: 18, label: 'R3 S19 · Allowlist on, target allowed', date: '2026-12-16', hash: '0xc48b98fd1ff5e254f890c9d98080b4c500fcf0df32b81680ce229b6233cd6d29', block: 34736643, status: 1, expectedStatus: 1, gasUsed: 103_795, senderDeltaWei: 0n, feeWei: 103_795_000_000_000n },
  { step: 19, label: 'R3 S20 · Selector cap exact edge', date: '2026-12-16', hash: '0x759b29ca6c987031322a9b81db905fec7eda7cb2afa55a95517464cfa9c4083b', block: 34736715, status: 1, expectedStatus: 1, gasUsed: 103_626, senderDeltaWei: 0n, feeWei: 103_626_000_000_000n },
  { step: 20, label: 'R3 S17 repeat (service-restart resume rerun, disclosed)', date: '2026-12-16', hash: '0x25a2dc2409ca5b93098ebda8a25f8eb0d514cb9ea90122cf8ad9773ce358e3fd', block: 34736765, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_000_000n },
  { step: 21, label: 'R3 S18 repeat (service-restart resume rerun, disclosed)', date: '2026-12-16', hash: '0x12ff0bc8e9b5de074623125d5e1fb303ff4e3eff4039c2b7e24ac6031fdcfb65', block: 34736776, status: 1, expectedStatus: 1, gasUsed: 101_426, senderDeltaWei: 0n, feeWei: 101_426_000_101_426n },
] as const;

/**
 * F-sequence broadcast disclosure (steps 9–13), transcribed from
 * evidence/native-proof-extended-f/results.json `summary` +
 * `incidents`: 20 attempts, 18 landed (13 config + 5 sponsored);
 * the 2 rejected-not-landed FC10 attempts (TX_OVER_SIZE, nonce
 * unchanged) are disclosed, not counted as landed. Decline paths
 * were checkPayment previews only in that Dec-15 F sequence — 0
 * decline broadcasts there (superseded 2026-12-16, see
 * NATIVE_DECLINE_BROADCASTS below). This is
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


/**
 * Decline broadcasts 2026-12-16 (separate from the 21 sponsored
 * transactions above — declines are NOT sponsored and are not
 * counted in NATIVE_PROOF_TXS): 8/8 landed, type 0x53, status 0,
 * sender paid each fee, locked delta 0 on all eight, budgets 0/0.
 * All 8 decision codes broadcast. Source:
 * evidence/native-decline-broadcasts/RESULT.md + results.json.
 * Extended sequences 38 attempts / 36 landed (2026-12-15) are a
 * separate historical line from the decline 8/8 + 6 config.
 */
export interface NativeDeclineTx {
  decision: number;
  name: string;
  date: string;
  hash: string;
  block: number | null;
  status: 0;
  gasUsed: number;
  senderPaidWei: bigint;
  lockedDeltaWei: bigint;
}

export const NATIVE_DECLINE_BROADCASTS: readonly NativeDeclineTx[] = [
  { decision: 9, name: 'InsufficientBudget', date: '2026-12-16', hash: '0x1fc260d99ddabc077700195cce05ce2132e6584e5ab73e19d8fe99fd341f5091', block: null, status: 0, gasUsed: 49_145, senderPaidWei: 49145000000000n, lockedDeltaWei: 0n },
  { decision: 6, name: 'InvalidRequest', date: '2026-12-16', hash: '0xec8f310887f7b981795c13c48d68cc65fbb17e21b1b52ef09ae82403399c33d0', block: 34734315, status: 0, gasUsed: 38_210, senderPaidWei: 38210000000000n, lockedDeltaWei: 0n },
  { decision: 8, name: 'GasLimitTooHigh', date: '2026-12-16', hash: '0x9b16f42a2a930040e18b8607507e331c79fc16ccf46e968dda2725cc8e7e790a', block: 34734354, status: 0, gasUsed: 40_952, senderPaidWei: 40952000000000n, lockedDeltaWei: 0n },
  { decision: 3, name: 'SelectorCapExceeded', date: '2026-12-16', hash: '0x427012598fcbcb03b4d487e02fd9ebabddcc3d8d995bce790986fbdbc6914701', block: 34734414, status: 0, gasUsed: 49_124, senderPaidWei: 49124000000000n, lockedDeltaWei: 0n },
  { decision: 2, name: 'TargetNotAllowed', date: '2026-12-16', hash: '0xf4469d8928e79572272e4663d2f0d160cd2fc491e684bc7a6c8f4131e43a864d', block: 34734477, status: 0, gasUsed: 46_560, senderPaidWei: 46560000000000n, lockedDeltaWei: 0n },
  { decision: 1, name: 'Frozen', date: '2026-12-16', hash: '0x5013ef16530b6231cf886ea6188cca6a90a7d8b48802cc66c1a3e7883bd68ef5', block: 34734537, status: 0, gasUsed: 40_741, senderPaidWei: 40741000000000n, lockedDeltaWei: 0n },
  { decision: 4, name: 'PerTxCapExceeded', date: '2026-12-16', hash: '0x82ecd939b5eb98f94af2edf21a552ebc9c30d20851c5816e40b9017fec5e93b0', block: 34736853, status: 0, gasUsed: 49_130, senderPaidWei: 49130000000000n, lockedDeltaWei: 0n },
  { decision: 7, name: 'NonceAlreadyConsumed', date: '2026-12-16', hash: '0x9f3f778648c8439f7031b083f4156474d15ff304625a6162ba375f125b35f763', block: 34736935, status: 0, gasUsed: 43_633, senderPaidWei: 43633000000000n, lockedDeltaWei: 0n },
] as const;

export const NATIVE_DECLINE_DISCLOSURE = {
  date: '2026-12-16',
  landed: 8,
  configBroadcasts: 6,
  decisionsBroadcast: [9, 6, 8, 3, 2, 1, 4, 7],
  decisionsPreviewOnly: [],
  senderPaidWei: 357_495_000_000_000n,
  configOwnerPaidWei: 228_423_000_228_423n,
  lockedDeltaWeiEach: 0n,
  sponsoredCountUnchanged: 21,
  extendedAttemptsHistorical: 38,
  extendedLandedHistorical: 36,
  source: 'evidence/native-decline-broadcasts/results.json',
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
