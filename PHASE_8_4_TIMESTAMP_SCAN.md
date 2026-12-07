# Phase 8.4 TIMESTAMP Scan (T2 — ERC-7562)

- **Date:** 2026-12-07
- **Network:** Pharos Atlantic Testnet ONLY (chain ID 688689)
- **Tool:** `scripts/erc7562_timestamp_scan.py` (runs `forge build`, disassembles deployed bytecode with `cast disassemble`, counts TIMESTAMP opcodes per contract, cross-checks against source `block.timestamp` tokens, classifies every occurrence).
- **Command:**
  ```
  export PATH="$HOME/.foundry/bin:$PATH"
  python3 scripts/erc7562_timestamp_scan.py
  ```
- **Result: exit 0 — OK: 35 source occurrence(s) across 7 contracts, all classified; bytecode counts match.**
- **Status key:** Implemented / Locally verified / Partially verified / Not tested / Externally blocked.

## 1. Headline (Locally verified)

The Phase 8.3 stream-accrual TIMESTAMP residue is **gone**. Validation now executes **zero** TIMESTAMPs in the stream controller. The only validation-reachable TIMESTAMP left in the whole system is the legacy 84-byte `paymasterData` path:

| File:line | Function | Disposition |
|---|---|---|
| `contracts/GasPassPaymaster.sol:1400` | `_packValidationData` | VALIDATION-LEGACY-R1 — `validUntil = block.timestamp + uint256(validityWindow)` — legacy 84-byte path ONLY, flag-gated. New 116-byte path executes no TIMESTAMP. Disappears when the flag flips (on-chain owner transaction, prohibited in this phase). |

**Safe-mode compliance is NOT claimed on the basis of this scan.** Static scanning + construction prove validation executes no TIMESTAMP in the stream controller; a live safe-mode bundler verdict (T13) is still required and still BLOCKED (Debug-API endpoint, testnet wallet, PHRS).

## 2. Bytecode TIMESTAMP opcode counts (Locally verified)

| Contract | TIMESTAMP opcodes in deployed bytecode | Offsets |
|---|---|---|
| GasPassNFT | 1 | `00000ac6` |
| GasPassPaymaster | 2 | `00000e32`, `00003495` |
| GasPassRegistry | 9 | `00000770`, `00000de8`, `000010a1`, `00001700`, `00001887`, `00001a65`, `00001e99`, `00002625`, `00002a00` |
| GasStreamController | 6 | `00000493`, `00000977`, `00000a56`, `00001157`, `000011cd`, `000011dd` |
| SelfDefendingController | 5 | `000005fd`, `000007a1`, `00001242`, `000012f5`, `000017f6` |
| SponsorshipReservation | 5 | `00000564`, `0000088b`, `00000d2a`, `00000d3a`, `00000f7f` |
| TrustRegistry | 7 | `0000045f`, `000005aa`, `00000a5f`, `00000db6`, `00000dc6`, `000010b1`, `000010df` |

Cross-check (opcode count vs source token count): NFT 1=1 OK; Paymaster 2=2 OK; Registry 9=9 OK; Stream 6=6 OK; Defender 5=5 OK; Reservation 5=5 OK; Trust 7=7 OK.

## 3. Every source occurrence + classification (35 total)

### 3.1 GasPassNFT (1)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `GasPassNFT.sol:159` | `isExpired()` | EXECUTION/ADVISORY | view; NFT transfer hook + advisory reads; never validation |

### 3.2 GasPassPaymaster (2)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `GasPassPaymaster.sol:918` | `evaluateSponsorship()` | ADVISORY | advisory only; never simulated by a bundler |
| `GasPassPaymaster.sol:1400` | `_packValidationData()` | **VALIDATION-LEGACY-R1** | legacy 84-byte path ONLY, flag-gated; new 116-byte path executes no TIMESTAMP |

### 3.3 GasPassRegistry (9)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `GasPassRegistry.sol:299` | `createPolicy()` | EXECUTION | admin tx; validates policy at creation |
| `GasPassRegistry.sol:326` | `activatePolicy()` | EXECUTION | admin tx; expiry check at activation |
| `GasPassRegistry.sol:387` | `updatePolicy()` | EXECUTION | admin tx; validates updated policy |
| `GasPassRegistry.sol:419` | `authorizeUser()` | EXECUTION | admin tx; rejects expiry in the past |
| `GasPassRegistry.sol:444` | `isAuthorized()` | ADVISORY | time-aware helper; validation uses the stored granted flag |
| `GasPassRegistry.sol:459` | `isPolicyActive()` | ADVISORY | time-aware helper; validation uses `isPolicyActiveStored` |
| `GasPassRegistry.sol:498` | `rollover()` | EXECUTION | permissionless epoch advance (day) |
| `GasPassRegistry.sol:513` | `rolloverWindow()` | EXECUTION | permissionless epoch advance (window) |
| `GasPassRegistry.sol:527` | `rolloverHour()` | EXECUTION | permissionless epoch advance (hour) |

### 3.4 GasStreamController (6) — the Phase 8.4 change

| File:line | Function | Classification | Note |
|---|---|---|---|
| `GasStreamController.sol:249` | `pauseStream()` | EXECUTION | admin tx; records pause start |
| `GasStreamController.sol:264` | `unpauseStream()` | EXECUTION | admin tx; settles paused duration |
| `GasStreamController.sol:315` | `checkpointStream()` | EXECUTION | Phase 8.4: permissionless checkpoint tx; materialises accrued quota; never validation |
| `GasStreamController.sol:372` | `_materializeCheckpoint()` | EXECUTION | Phase 8.4: internal checkpoint write; called only from `checkpointStream`/`cancelStream` |
| `GasStreamController.sol:482` (×2 tokens) | `_accruedTotal()` | EXECUTION | Phase 8.4: live wall-clock computation; called ONLY from execution-phase `checkpointStream`/`cancelStream` — never from `accruedQuota`/validation |

**What is NOT in this table:** `accruedQuota` executes no TIMESTAMP (stored read only). The R4 residue is gone. In Phase 8.3 the stream controller's `_accruedTotal` was classified `VALIDATION-RESIDUE-R4`; it is now `EXECUTION`.

### 3.5 SelfDefendingController (5)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `SelfDefendingController.sol:327` | `recordFailure()` | EXECUTION | postOp/recording path; minute bucket |
| `SelfDefendingController.sol:402` | `recordSpend()` | EXECUTION | postOp/recording path; minute bucket |
| `SelfDefendingController.sol:512` | `getSpendRate()` | ADVISORY | monitoring view; minute bucket |
| `SelfDefendingController.sol:534` | `getFailureRate()` | ADVISORY | monitoring view; minute bucket |
| `SelfDefendingController.sol:623` | `_trip()` | EXECUTION | circuit-breaker trip; records trip time |

### 3.6 SponsorshipReservation (5)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `SponsorshipReservation.sol:410` (×2) | `reserve()` | EXECUTION | execution tx; expiry + createdAt |
| `SponsorshipReservation.sol:434` | `reserve()` | EXECUTION | execution tx; expiry + createdAt |
| `SponsorshipReservation.sol:489` | `releaseExpired()` | EXECUTION | monitor sweep; absolute expiry |
| `SponsorshipReservation.sol:611` | `isActive()` | ADVISORY | monitor view; absolute expiry |

### 3.7 TrustRegistry (7)

| File:line | Function | Classification | Note |
|---|---|---|---|
| `TrustRegistry.sol:283` | `recordOutcome()` | EXECUTION | recording path; hour bucket |
| `TrustRegistry.sol:312` | `recordViolation()` | EXECUTION | recording path; day bucket |
| `TrustRegistry.sol:342` | `explainTrust()` | ADVISORY | monitoring view; hour/day buckets |
| `TrustRegistry.sol:344` | `explainTrust()` | ADVISORY | monitoring view; hour/day buckets |
| `TrustRegistry.sol:428` | `getSpendThisHour()` | ADVISORY | monitoring view; hour bucket |
| `TrustRegistry.sol:433` | `getFailuresThisHour()` | ADVISORY | monitoring view; hour bucket |
| `TrustRegistry.sol:442` | `getQuotaExhaustionsToday()` | ADVISORY | monitoring view; day bucket |

## 4. Scanner bug fixed in this phase (Locally verified)

**Latent, pre-existing bug:** the scanner disassembled the deployed bytecode INCLUDING the trailing CBOR metadata hash. Metadata bytes are data, not code — a hash byte can mis-decode as an opcode. The paymaster's metadata hash changed with the Phase 8.4 contract edits and produced a phantom third TIMESTAMP (offset `0x56d1`, inside metadata starting at `0x56c5`; real code has 2). The scanner now strips the metadata (last-two-bytes length) before disassembling. This was not caused by the checkpoint contract change — it was exposed by the metadata hash changing. After the fix, bytecode counts match source token counts on all 7 contracts.

## 5. What the scan does NOT establish

- That a safe-mode bundler ACCEPTS the trace (T13, BLOCKED — needs a Debug-API endpoint, testnet wallet, PHRS).
- That the legacy 84-byte path is safe-mode compliant (it is not — it executes TIMESTAMP in validation while the flag is true).
- That no other banned opcode (e.g. NUMBER, BALANCE, GASPRICE) appears in validation — this scan covers TIMESTAMP only; the Phase 8.2/8.3 ERC-7562 remediation design covers the other opcodes (R1–R10).
