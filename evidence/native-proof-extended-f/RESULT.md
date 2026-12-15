# GasPassNativeSponsor — F-sequence live native (type 0x53) proof (2026-12-15)

The Dec-13 proof showed 2 sponsored transactions and the Dec-15
M sequence (`evidence/native-proof-extended/`) added 6, for 8 total
with **204.999166489 PROS** locked at that point (historical,
2026-12-15 M-sequence end state). This pack records the later
2026-12-15 F sequence against the same organizer-funded sponsor
`0x1f875f066C88aE71d2A1DD69F49bAbC75cF32dB3` on Pharos Atlantic
(chainId 688689), SponsorRegistry
`0x6971878D08a820dCd2ac83a879752788aDE4F6C5`, cap 10 gwei, target
ReferenceApp `0x8C8bd92385A2945b1C9Dc3e6E33b4b24E09c0983`.

**18 transactions landed (13 owner config + 5 new sponsored), all
PASS; sender balance delta 0 wei on all 5 new sponsored
transactions. Cumulative native sponsored count is now 13**
(2 on 2026-12-13 + 6 M-sequence + 5 F-sequence, both 2026-12-15).
Broadcast attempts were 20, not 18 — see Incidents below; the two
extra attempts never landed and are not counted anywhere.

## Organizer disclosure (locked funds)

The locked balance is the organizer's money, not ours: 205 PROS was
locked by the Event Treasury on 2026-12-13 for this sponsor. This
F sequence spent **0.000499741 PROS** of that locked balance on
sponsored gas fees (cumulative sponsored fees across all proofs:
**0.001333252 PROS**), leaving **204.998666748 PROS** locked,
wei-exact. The vault stays active until judging ends; the remaining
locked balance then returns to the Event Treasury
`0xAD03fE9B8b61a5b8a840F092E993370e214cEC6B`. Owner config
transactions in this sequence were paid separately by the owner
wallet (**0.000545279000545279 PROS** total, 545279000545279 wei),
not from the locked balance.

## What the 5 new sponsored transactions prove

| Step | Behaviour proven live |
|---|---|
| S4 | Registry-cap exact edge: maxFee 10 gwei = cap approved live, reserve 0.00150 PROS |
| S6 | Selector-cap exact edge: cap = reserve approved live (reserve−1 wei was preview Decision 3) |
| S7 | Per-tx reserve-cap exact edge: cap = reserve approved live (reserve−1 wei was preview Decision 4) |
| S9 | Per-sender freeze isolation: A succeeds live while B is frozen; A budget to exactly 0 |
| S10 | Per-sender freeze recovery: B succeeds after unfreeze; B budget to exactly 0 (fail-closed) |

Decline paths (selector cap Decision 3, per-tx cap Decision 4,
frozen-sender Decision 1, zero-budget Decision 9) were exercised as
read-only `checkPayment` previews recorded in `results.json`, not
as broadcasts — no decline transaction was sent, and none is
claimed. One disclosed gap from a preview: at cap+1 wei the sponsor
preview still returns Decision 0, i.e. the sponsor itself does not
enforce the registry cap (preview only, never broadcast).

The two settle config steps (FC11/FC12) settled the M-sequence
S2/M6 consumptions; settle is accounting-only and moves no funds.
Operator for the settles was wallet A (owner/sender), so role
separation is weak — disclosed, not hidden.

## Incidents (disclosed, not hidden)

1. **FC10 rejected twice, never landed.** Two broadcast attempts of
   the unfreeze-B config transaction were rejected by the node with
   `TX_OVER_SIZE: transaction RLP is too large` (code −32010) before
   inclusion. Read-only checks confirmed no transaction and no
   receipt on chain and the sender nonce unchanged at 197. A later
   FC10 broadcast landed normally. Attempts: 20; landed: 18.
2. **FC3 runner crash after broadcast.** The runner crashed in
   post-verify (a snapshot field was omitted) after the FC3
   broadcast had already landed. The step was **not retried**; its
   PASS verdict was recovered read-only from the receipt and
   post-state (reconcile PASS, recorded in `results.json`).

## Full sequence (18 landed PASS + 2 rejected attempts)

Fee column: locked-balance fee for sponsored rows, owner-paid cost
for config rows (wei).

| Step | Kind | Note | Tx | Block | Status | gasUsed | Fee/cost (wei) | Sender delta (wei) | Verdict |
|---|---|---|---|---:|---:|---:|---:|---:|---|
| FC1 | config | operator=A for the two settles (role separation weak, disclose) | `0xc8d925ab67e769a222c6f54038dda589d1de08fd6046930a1981eea54c8408f9` | 34,687,945 | 1 | 47,880 | 47880000047880 | — (owner config) | PASS |
| FC2 | config | grant A 0.00030 + B 0.00180 PROS budget (ledger only, no transfer) | `0x1427ddf02fab4b4e9ad19e05833730bb0b132a4b64fe6db190f8abb2bc1073f6` | 34,687,964 | 1 | 85,057 | 85057000085057 | — (owner config) | PASS |
| S4 | sponsored | registry cap exact edge: maxFee 10 gwei = cap, reserve 0.00150, B budget 12->2 units | `0xe769e5c9bb186b823ae10228103c7eaef5c3cceb65e99d54d168fbdb42679744` | 34,687,990 | 1 | 101,426 | 101426000000000 | 0 | PASS |
| FC3 | config | selector cap = reserve-1 wei -> preview decision 3 (no decline broadcast) | `0xc7bf5d6b2db022de46cbe43cede59b9ab8f032608180892876c06414a2e53474` | 34,688,017 | 1 | 69,870 | 69870000069870 | — (owner config) | PASS |
| FC4 | config | selector cap = reserve exact -> preview decision 0 | `0xd2d7edcccecfed907f5eda65be0c40cad5ced8e159a1008da9ed1566fe61b946` | 34,688,086 | 1 | 32,858 | 32858000032858 | — (owner config) | PASS |
| S6 | sponsored | selector cap exact edge live pass; B budget 2->1 units | `0xe977233f50cac3ed0c6f57492d20cd4f08cf430f41cd510430b55e17cf226596` | 34,688,102 | 1 | 103,626 | 103626000000000 | 0 | PASS |
| FC5 | config | clear selector cap (restore) | `0x1d70379960d890cd1fcade767065d067611ec8dafdefe0d8cc8f3e4cc2cbf21e` | 34,688,136 | 1 | 28,093 | 28093000028093 | — (owner config) | PASS |
| FC6 | config | per-tx reserve cap = reserve-1 wei -> preview decision 4 (no decline broadcast) | `0xc6641fe036498f0af486688ff21250374bde5564802fd8fc93c7c94d278ce1ad` | 34,688,152 | 1 | 46,892 | 46892000046892 | — (owner config) | PASS |
| FC7 | config | per-tx reserve cap = reserve exact -> preview decision 0 | `0x3c69c919cbcfbcbe548ac4e09a56192bdb5d8cf1d38a9d51fe65d1fb51fdc164` | 34,688,188 | 1 | 29,780 | 29780000029780 | — (owner config) | PASS |
| S7 | sponsored | per-tx cap exact edge live pass; A budget 2->1 units | `0xcbad216cc5a299f099b57483110f10cb00ec4026ef9a31a897eea06fc8980ba5` | 34,688,208 | 1 | 101,437 | 101437000000000 | 0 | PASS |
| FC8 | config | per-tx reserve cap cleared (restore) | `0x9c24a5f1e14095ef2a1377feab21779ce98dfef49b719ffc1adb68659e0ecf6c` | 34,688,233 | 1 | 24,920 | 24920000024920 | — (owner config) | PASS |
| FC9 | config | freeze B only -> preview B decision 1 / A decision 0 (isolation) | `0x02e76b1c7871b54667b383a279c661fd183686676f98d6f5f9bef34e61b15389` | 34,688,258 | 1 | 48,319 | 48319000048319 | — (owner config) | PASS |
| S9 | sponsored | isolation live: A succeeds while B frozen; A budget exact 0 | `0xed4161e71e2bc675fe6b3f36f7ea9daadeebc523df421ceb867297f9cc9bbdbd` | 34,688,288 | 1 | 96,626 | 96626000000000 | 0 | PASS |
| FC10 | config | unfreeze B -> preview decision 0 — broadcast rejected TX_OVER_SIZE, never landed | local only `0xcc3c449da4c536fec8cb1f88a3263063d729e75054036f3947713db782f34f1b` | — | — | — | — | — | REJECTED_NOT_LANDED |
| FC10 | config | unfreeze B -> preview decision 0 — broadcast rejected TX_OVER_SIZE, never landed | local only `0xcc3c449da4c536fec8cb1f88a3263063d729e75054036f3947713db782f34f1b` | — | — | — | — | — | REJECTED_NOT_LANDED |
| FC10 | config | unfreeze B -> preview decision 0 | `0x68f4d3c08b7a307dd801b3a62164fa4ea06d5c671f54e48ce339a1f62742d780` | 34,688,410 | 1 | 26,537 | 26537000026537 | — (owner config) | PASS |
| S10 | sponsored | per-sender freeze recovery live; B budget exact 0 (fail-closed) | `0xec255d6b46a8c60790379ae5781ad3203748690cf8a761bd604d34fc4cef3765` | 34,688,430 | 1 | 96,626 | 96626000000000 | 0 | PASS |
| FC11 | config | settle M S2 revert consumption A174, reserve 0.00030 (accounting only) | `0x5db19b975a626ff6b0248fbfb59dd3629bce3e1966d4257ebd07dcee784025f0` | 34,688,460 | 1 | 39,540 | 39540000039540 | — (owner config) | PASS |
| FC12 | config | settle M M6 success consumption B6, reserve 0.00015 (accounting only) | `0xed71321ec67172a695388b6970d0d227321a1a1ce0e5f6e91cf63c5608bcaf42` | 34,688,477 | 1 | 39,565 | 39565000039565 | — (owner config) | PASS |
| FC13 | config | operator off; end config == original, budgets 0/0 fail-closed | `0xf920aee45177db1f106de72fcd262fee3299f6d32391d9eff2ed459dab12832c` | 34,688,506 | 1 | 25,968 | 25968000025968 | — (owner config) | PASS |

## Wei reconciliation (exact)

- Locked before F sequence: 204,999,166,489,000,000,000 wei
  (204.999166489 PROS, after the M sequence).
- New sponsored fees: 101,426 + 103,626 + 101,437 + 96,626 + 96,626
  gas × 1 gwei = 499,741,000,000,000 wei (**0.000499741 PROS**).
- Locked after: **204,998,666,748,000,000,000 wei
  (204.998666748 PROS)** = 205 PROS − 0.000227419 (Dec-13 fees)
  − 0.000606092 (M-sequence fees) − 0.000499741 (F-sequence fees);
  cumulative sponsored fees **0.001333252 PROS**, wei-exact.
- Owner config cost (13 landed txs, normal type-2, paid by owner
  wallet A): 545,279,000,545,279 wei
  (**0.000545279000545279 PROS**, includes the 1-wei priority tip
  per gas). The two rejected FC10 attempts cost nothing.
- Reserve is `gasLimit × maxFeePerGas`; settlement charges only
  `gasUsed × effectiveGasPrice` — the sponsor is not overcharged
  for unused gas. Honest split: the sender quota ledger burns the
  full reserve on every approved transaction, success or revert,
  with no refund of the unused part (documented fail-closed
  design); only the locked balance is charged the actual fee, as
  reconciled above.

## Final state (block 34,688,509)

Budgets A/B = 0/0 (fail-closed; preview Decision 9 for both),
registry cap still 10 gwei, locked 204.998666748 PROS, and the
sponsor configuration is restored to the exact original: not
frozen, neither sender frozen, target allowlist off and target not
allowed, per-tx reserve/value caps 0, maxCalls 1, payerData not
allowed, no selector cap, operator/guardian roles off,
protocolCaller zero, senderCallerAllowed true. Nonces: A 201, B 10.

## Honest limits

- 13 sponsored transactions is still not a long sequence: a
  competitor's claimed 15-step run, later claimed as a 46-step
  campaign (competitor claims, not rerun by us), may exercise more
  distinct live transitions. That concession stands.
- Operator for the settle steps was wallet A, also the owner and a
  sponsored sender — role separation is weak in this proof.
- Decline decisions are preview-proven (`checkPayment`), not
  broadcast-proven; only approved sponsored transactions were sent.
- The sponsor preview does not itself enforce the registry cap at
  cap+1 wei (disclosed above; never broadcast).
- Single operator key, no multisig/timelock, no external audit, no
  public ERC-4337 bundler on Atlantic — unchanged by this proof.
- Demo v13 predates this F sequence (and the M sequence counts it
  shows are recording-time); it is a stale recording for native
  counts, not current proof. No demo v14 is uploaded as current.

## Files / re-verify

- `results.json` — machine record derived from the runner journal:
  all 20 attempts (18 landed + 2 rejected), previews, budgets,
  locked balances, receipts summary, incidents, verdict.
- Claims: folded into the existing
  `native-live-locked-reconciliation` claim in
  `evidence/claims.json` (cumulative 13 sponsored txs), recomputed
  offline by `node scripts/verify-claims.mjs`.
