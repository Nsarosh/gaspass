# Phase 8.5.4 — Complete Setter / Value-Out Path Inventory (P-FREEZE-B v2)

**Status:** DESIGN ONLY. No contract, SDK, script, test, or deployment file was modified.
**Phase:** 8.5.4 (Option B P0 Design Revision). **Date:** 2026-12-08.
**Sources:** Sergeant 2 (`/tmp/854-drafts/S2_SETTER_INVENTORY.md` §§4–9,
`/tmp/854-drafts/S2_SETTER_PART1.md` §§1–3 — reconstructed, with flagged
discrepancies in §9 of this document).
**Headline (corrected).** **105 externally callable functions** across 7 contracts:
**103 strictly state-mutating** (79 implemented + 24 inherited OpenZeppelin v5.7.0)
plus **2 view/pure entry points** (`validatePaymasterUserOp`, `sponsor`) counted in
the 105 but not state-mutating. **48 numbered rows in freeze/gate scope** (50
dispositions including `authorizeUser` and `createStream` in §8). The 8.5.3 "15-row"
table omits 35.

---

## 1. Scope and method (reproducible)

### 1.1 Scope

Every externally callable state-mutating function in the seven contracts that make
up a B unit plus its shared contracts: `GasPassPaymaster`, `SelfDefendingController`,
`SponsorshipReservation`, `GasStreamController`, `GasPassRegistry`, `TrustRegistry`,
`GasPassNFT`. "Externally callable" means reachable by an external call (a
transaction or a cross-contract call) — `external`/`public` functions, including
inherited OpenZeppelin functions. "State-mutating" means the function can write
storage (excludes `view`/`pure` functions, with the two entry-point exceptions
documented in §2.3). Constructors, `receive()`, internal/private functions, and
interface declarations (which declare but do not implement) are excluded — and the
exclusion is itself part of the method, because the 8.5.2 and 8.5.3 inventories both
miscounted by including or excluding these inconsistently.

### 1.2 Reproduction (exact greps — re-run this session, HEAD `d7129ac`)

```bash
cd ~/workspace/pharos-gaspass && git rev-parse --short HEAD   # d7129ac
# Implemented external functions per contract:
grep -n "^    function \|^function " contracts/GasPassPaymaster.sol \
  contracts/SelfDefendingController.sol contracts/SponsorshipReservation.sol \
  contracts/GasStreamController.sol contracts/GasPassRegistry.sol \
  contracts/TrustRegistry.sol contracts/GasPassNFT.sol
# Inherited OZ functions (counted in §2):
grep -n "function transferOwnership\|function acceptOwnership\|function renounceOwnership" \
  lib/openzeppelin-contracts/contracts/access/Ownable2Step.sol \
  lib/openzeppelin-contracts/contracts/access/Ownable.sol
grep -n "function grantRole\|function revokeRole\|function renounceRole" \
  lib/openzeppelin-contracts/contracts/access/AccessControl.sol
grep -n "function safeTransferFrom\|function safeBatchTransferFrom\|function setApprovalForAll" \
  lib/openzeppelin-contracts/contracts/token/ERC1155/ERC1155.sol
# Phantom check (row 15):
grep -rn "setRequiresReservation" contracts/ scripts/   # zero hits
# Pointer-setter check (row 3):
grep -rn "function setPaymaster" contracts/              # only SponsorshipReservation.sol:451
grep -rn "function setRegistry" contracts/               # paymaster :818, reservation :434, defender :630, stream :187
# Zero-allowance check (P-2/P-3/P-4):
grep -n "address(0) is intentionally allowed" contracts/GasPassPaymaster.sol
# OZ version:
grep '"version"' lib/openzeppelin-contracts/package.json  # 5.7.0
```

### 1.3 The "15" is DISPROVEN under every reading

- **Literal reading:** 13 distinct real functions (rows 1, 2, 4–14 excluding the
  phantom row 15). (The S3 draft counted 14 by counting row 3 itself as a distinct
  function; this document uses 13 and flags the convention — §9, D-S3.)
- **Catch-all reading:** row 3's "all pointer setters" adds 4 unnamed pointer
  setters = 17 distinct. (S3 counted 18 by the same row-3 convention.)
- **Row 15 is a phantom:** `setRequiresReservation` has ZERO hits in the repo
  (grep above). The flag lives in the policy struct and is changed via
  `updatePolicy`.
- **Row 3's catch-all hides the blast radii:** the four pointer setters it gestures
  at (`paymaster.setRegistry`, `reservation.setRegistry`, `defender.setRegistry`,
  `stream.setRegistry`) have DIFFERENT blast radii and are distinguished in §3.
- **`defender.setRegistry` is missing in every reading** — the single most
  consequential omission (two blast radii, §3.2 D-1).
- **No reading yields 15.** The old table's count is false under every counting
  convention.

---

## 2. The enumeration — 105 externally callable functions

### 2.1 Implemented state-mutating functions: 79

| Contract | Functions (line) | Count |
|---|---|---|
| `GasPassPaymaster` | `setRegistry` (:818), `setDefender` (:826), `setStreamController` (:835), `setReservation` (:847), `setPolicyAllowed` (:873), `setLegacyPaymasterDataAllowed` (:891), `setGuardian` (:897), `setStream` (:927), `clearStream` (:941), `pause` (:947), `unpause` (:956), `depositToEntryPoint` (:966), `withdrawFromEntryPoint` (:974), `addStake` (:996), `unlockStake` (:1008), `withdrawStake` (:1013), `withdrawNative` (:1020), `postOp` (:1824) | **18** |
| `SelfDefendingController` | `recordAttempt` (:327), `recordFailure` (:351), `markUsed` (:454), `recordSpend` (:482), `pauseAll` (:493), `unpauseAll` (:503), `tripCircuitBreaker` (:517), `resetCircuitBreaker` (:528), `evaluateAndTrip` (:565), `setRegistry` (:630), `setPaymasterCaller` (:639), `setGlobalSpendCap` (:646), `setSpendRateThreshold` (:654), `setSpendRateWindow` (:662), `setMaxAttemptsPerWindow` (:671) | **15** |
| `SponsorshipReservation` | `setRegistry` (:434), `setStreamController` (:442), `setPaymaster` (:451), `setReserver` (:459), `reserve` (:490), `markValidated` (:565), `release` (:578), `releaseAll` (:600), `releaseExpired` (:618), `markFailed` (:634), `settle` (:659) | **11** |
| `GasStreamController` | `setRegistry` (:187), `setSpender` (:203), `createStream` (:218), `pauseStream` (:257), `unpauseStream` (:271), `checkpointStream` (:324), `cancelStream` (:359), `spendFromStream` (:464) | **8** |
| `GasPassRegistry` | `createPolicy` (:342), `activatePolicy` (:364), `pausePolicy` (:380), `revokePolicy` (:392), `updatePolicy` (:417), `authorizeUser` (:453), `revokeAuthorization` (:474), `rollover` (:543), `rolloverWindow` (:556), `rolloverHour` (:572), `recordSpend` (:755), `recordStreamDailySpend` (:794), `setEntitlementToken` (:811) | **13** |
| `TrustRegistry` | `setTrustRules` (:219), `setAllowlisted` (:237), `setDenylisted` (:248), `recordOutcome` (:265), `recordViolation` (:296) | **5** |
| `GasPassNFT` | `setTokenPolicy` (:106), `setTokenExpiry` (:112), `setTokenTransferable` (:120), `setBaseURI` (:127), `pause` (:134), `unpause` (:139), `mintEntitlement` (:185), `burnEntitlement` (:203), `gift` (:225) | **9** |
| **Total implemented mutating** | | **79** |

Excluded from this count (not state-mutating): paymaster `validatePaymasterUserOp`
(:1261, `external view`), `sponsor` (:1212, `external pure`, always reverts),
`evaluateSponsorship` (:1109, `external view`); defender `checkQuota` (:386) and
`checkRateLimit` (:256) (view); registry `checkEntitlementWithExpiry` (:687) (view);
trust `explainTrust` (:334) and `evaluateTrust` (:389) (view); NFT `_update` (:240,
`internal override` — not externally callable), `supportsInterface` (:274, view).
`receive()` is not a function for this count.

### 2.2 Inherited state-mutating functions: 24 (OpenZeppelin v5.7.0)

| Base contract | Functions | Inherited by | Count |
|---|---|---|---|
| `Ownable2Step` (overrides `Ownable.transferOwnership`) + `Ownable.renounceOwnership` (NOT overridden — verified: no `renounceOwnership` in `Ownable2Step.sol`) | `transferOwnership(address)` (`Ownable2Step.sol:43`), `acceptOwnership()` (`:60`), `renounceOwnership()` (`Ownable.sol:76`) | `GasPassPaymaster`, `SponsorshipReservation`, `GasStreamController` (3 × 3) | **9** |
| `AccessControl` | `grantRole(bytes32,address)` (`:120`), `revokeRole(bytes32,address)` (`:135`), `renounceRole(bytes32,address)` (`:154`) | `SelfDefendingController`, `GasPassRegistry`, `TrustRegistry`, `GasPassNFT` (4 × 3) | **12** |
| `ERC1155` | `setApprovalForAll(address,bool)` (`:89`), `safeTransferFrom(...)` (`:99`), `safeBatchTransferFrom(...)` (`:105`) | `GasPassNFT` (1 × 3) | **3** |
| **Total inherited mutating** | | | **24** |

**`renounceOwnership` — verified live in OZ v5.7.0.** `Ownable2Step.sol` defines
`transferOwnership` (:43, override, `onlyOwner`, sets `_pendingOwner`) and
`acceptOwnership` (:60, requires `pendingOwner() == msg.sender`), and does NOT define
`renounceOwnership`. It is therefore inherited unmodified from `Ownable.sol:76`:
`renounceOwnership() public virtual onlyOwner { _transferOwnership(address(0)); }`.
Consequences: (i) any owner of a paymaster / reservation / stream controller can
brick that unit permanently with one call — `owner()` becomes `address(0)` and every
`onlyOwner` function (setters, withdrawals, pause, `depositToEntryPoint`) becomes
callable by nobody, forever (no recovery: `acceptOwnership` requires a pending owner,
and none can be nominated once the owner is zero); (ii) `transferOwnership` alone does
NOT transfer — it nominates; the pending owner must call `acceptOwnership`; (iii)
`transferOwnership(address(0))` is explicitly allowed in `Ownable2Step` (:43 comment)
— nominating zero cancels a pending transfer but does not itself brick the unit, unlike
`renounceOwnership`. **Falsification test:** F-FREEZE-8 — `renounceOwnership()` as the
timelock while funded → must revert (P-12); then assert `owner() == timelock`. Control
on an unfunded unit: `renounceOwnership()` succeeds and all `onlyOwner` functions
revert thereafter (proving the brick is real, not theoretical). **Residual risk.** The
freeze blocks `renounceOwnership` while funded — but only if the freeze ships in all
three Ownable2Step contracts. The function is inherited, so the freeze check must be
added by overriding `renounceOwnership` in each child contract (or by an equivalent
guard): an implementer who adds the freeze only to the functions written in the child
contracts will miss it. This is the single most likely implementation miss in the whole
table, and the completeness test (§7.6 of the S2 draft) must assert it explicitly per
contract.

### 2.3 How the 105 was derived (and the 103 underneath it)

| Category | Count |
|---|---|
| Implemented state-mutating (§2.1) | 79 |
| Implemented externally callable entry points, non-mutating: `validatePaymasterUserOp` (view), `sponsor` (pure, always reverts) | 2 |
| Inherited state-mutating (§2.2) | 24 |
| **Total externally callable functions** | **105** |
| **Total strictly state-mutating functions** | **103** (79 + 24) |

Per-contract totals (externally callable, including the two entry points on the
paymaster): paymaster 23 (18 + 2 + 3), defender 18 (15 + 0 + 3), reservation 14
(11 + 0 + 3), stream 11 (8 + 0 + 3), registry 16 (13 + 0 + 3), trust 8 (5 + 0 + 3),
NFT 15 (9 + 0 + 6). Sum: 23 + 18 + 14 + 11 + 16 + 8 + 15 = **105**. ✓

---

## 3. The corrected freeze table — all 48 numbered rows

**Disposition key.** FROZEN = reverts while `FROZEN_p` holds (§4), for every caller
including the timelock (the timelock's power is the DELAY, not an exemption).
GATED = permitted only under the stated condition. EXEMPT = not in this table
(see §7). Direction-sensitive rows state both directions. Unfreeze: `D_p == 0 AND
R_p == 0 AND paused` (§4); after unfreezing, re-funding re-verifies pointer
agreement and parameter equality — the unfreeze does not bypass B-FUND.

### 3.1 Paymaster — 16 rows (P-1…P-16)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| P-1 | `setRegistry(address)` (:818) | `onlyOwner` | `registry` pointer | **FROZEN** | Re-points policy/quota truth: validation reads policy, budget, entitlement from `registry`. Attack: point at an attacker registry returning a permissive policy → unlimited sponsorship against `D_p`. |
| P-2 | `setDefender(address)` (:826) | `onlyOwner` | `defender` pointer | **FROZEN** | Re-points the backstop (or 0 = no defender — explicitly allowed by the shipped comment). Attack: set defender to 0 → validation SKIPS the cap (`:1668`ff only checks when `defender != 0`) and the trip; set to an attacker defender whose `checkGlobalCaps` always returns true. |
| P-3 | `setStreamController(address)` (:835) | `onlyOwner` | `streamController` pointer | **FROZEN** | Re-points stream truth (0 = streams disabled, explicitly allowed). Attack: point at an attacker controller whose `accruedQuota` is infinite → stream-backed ops validate against phantom quota. |
| P-4 | `setReservation(address)` (:847) | `onlyOwner` | `reservation` pointer | **FROZEN** | Re-points reservation truth (0 = reservation layer disabled, explicitly allowed). Attack: point at an attacker reservation whose `hasValidReservation` always returns true → mandatory-reservation policies admit unreserved ops (D-1 defeated). |
| P-5 | `setPolicyAllowed(bytes32,bool)` (:873) | `onlyOwner` | `allowedPolicies[p]` | **FROZEN** for `p == POLICY_ID` while funded; **reverts always** for `p != POLICY_ID` (allowlisting a policy bound to another paymaster can never succeed: the shipped code already reverts `WrongPaymasterBound` for `allowed == true`, and `allowed == false` for a foreign id is a no-op denial) | The paymaster's own admission gate (8.5-CRIT-2). Attack: allowlist a second policy → it spends `D_p`. |
| P-6 | `setLegacyPaymasterDataAllowed(bool)` (:891) | `onlyOwner` | `legacyPaymasterDataAllowed` | **FROZEN in the `false → true` direction only; `true → false` SUCCEEDS** (safe direction) | Re-enabling legacy 84-byte `paymasterAndData` re-opens the TIMESTAMP validation path for legacy ops. Disabling it can only shrink the attack surface. |
| P-7 | `setGuardian(address)` (:897) | `onlyOwner` | `guardian` | **FROZEN** | Hands the pause power (liveness halt) to a new address while funded. Attack: set guardian to the attacker → `pause()` halts the policy at will (availability grief). Zero is allowed by the code (clears the guardian) — clearing while funded is still FROZEN, because it removes the emergency-pause capability mid-life. |
| P-8 | `setStream(bytes32,address,bytes32)` (:927) | `onlyOwner` | `streamOf[p][user]` | **FROZEN** | Re-routes which stream a (policy, user) draws quota from. Attack: link the victim's (policy, user) to an attacker-controlled stream with large accrued quota → ops validate against quota the sponsor never granted. (Old table missed it — Y-9.) |
| P-9 | `clearStream(bytes32,address)` (:941) | `onlyOwner` | `streamOf[p][user]` | **FROZEN** | Removes quota routing. Attack: unlink a victim's stream mid-life → their ops fall back to base-only and fail, or unlink-then-relink games reroute settlement. In-flight ops are pinned in context (R-1), so the damage is to future validations — still frozen, because the link is accounting state. (Old table missed it — Y-9.) |
| P-10 | `transferOwnership(address)` (inherited, `Ownable2Step.sol:43`) | `onlyOwner` | `_pendingOwner` | **FROZEN** | Nominates a new owner — moves ownership away from the timelock post-funding. Attack: nominate an EOA, have it accept (P-11's target), all future owner actions escape the 24 h delay. |
| P-11 | `acceptOwnership()` (inherited, `Ownable2Step.sol:60`) | pending owner only | `owner`, `_pendingOwner` | **FROZEN** | Completes a transfer nominated pre-funding. Attack: a transfer nominated (accidentally or maliciously) before funding is accepted while funded, moving the unit to an EOA mid-life. |
| P-12 | `renounceOwnership()` (inherited, `Ownable.sol:76` — NOT overridden by `Ownable2Step`, §2.2) | `onlyOwner` | `owner` → `address(0)` | **FROZEN** | Bricks the unit permanently (§2.2). The freeze must be added by overriding the function in the child contract (inherited functions are the likeliest implementation miss). |
| P-13 | `unlockStake()` (:1008) | `onlyOwner` | EntryPoint stake unlock | **FROZEN** | Begins the unstake delay for the stake (V-2's precondition). Attack: unlock while funded → after the delay, `withdrawStake` can move the stake (0.1–1.0 PHRS, comparable to the float) to an arbitrary address. |
| P-14 | `withdrawFromEntryPoint(address,uint256)` (:974) | `onlyOwner` | EntryPoint deposit `D_p` | **GATED** (combined gate + B-CUSTODY; §6, V-1) | The hot-path deposit withdrawal. Gate: GATE-HOT (0)+(1) on live state; custody: recipient derived live from the registry as `sponsor(p)`, the `to` parameter removed (signature change). Full drain goes through the separate timelock-only `drainToSponsor()` — the hot path keeps the gate with NO exemption. |
| P-15 | `withdrawStake(address)` (:1013) | `onlyOwner` | EntryPoint stake | **GATED** (custody + timelock-only drain; V-2) | OMITTED from Withdrawal §2.1 (BX-6). Rule: stake withdrawal permitted only via the timelocked drain procedure (paused + `R_p == 0` + timelock caller + `to == sponsor(p)`), after `unlockStake()` through the frozen path (P-13). The stake is NOT part of `D_p`, so the combined gate's conjuncts do not bound it — it needs its own rule. |
| P-16 | `withdrawNative(address,uint256)` (:1020) | `onlyOwner` | Paymaster native balance `B` | **GATED** (custody + balance; V-3) | OMITTED from Withdrawal §2.1 (BX-6). Rule: `to == sponsor(p)` (custody) + `amount ≤ B` (the native balance is not `D_p`, so the gate is the balance check + custody). Normally ~0 (funding forwards to the EntryPoint), but any mistaken direct transfer (`receive()`) sits here. |

**Paymaster group — attack / invariant / formal / falsification / residual.**
*Attack (pointer re-point, P-1–P-4).* Fund `U_p`; call `pm_p.setRegistry(attackerRegistry)`
(or `setDefender(0)`, `setReservation(attackerRes)`); the next validation reads truth
from the attacker's contract and admits ops the policy never authorised. *Invariant
(I-POINTER).* While `FROZEN_p` holds, every pointer the unit reads truth from is the
pointer that passed B-FUND at funding time. *Formal reasoning.* Each pointer is read
on the validation path (`registry` for policy/budget/entitlement, `defender` for caps,
`reservation` for mandatory-reservation and quota deduction, `streamController` for
stream quota); changing any of them changes the validation predicate without changing
the deposit. Freezing all four (plus the defender's and stream's own registry pointers,
D-1/S-1) closes the class. *Falsification:* F-FREEZE-4/5/6/7/8 plus direct-pointer tests
(fund, call each of P-1…P-4 with an attacker address → revert; assert subsequent
validations still read the original contracts). *Residual.* The freeze binds the
owner/admin role, not the timelock's proposer/executor: a shared timelock owning all
units can still change every unit's parameters — subject to the freeze (only via
drain+pause). Isolation holds against users/per-policy faults, NOT against the shared
operator (Theorem B-2 must carry it).

### 3.2 Defender — 9 rows (D-1…D-9)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| D-1 | `setRegistry(address)` (`SelfDefendingController.sol:630`) | `DEFAULT_ADMIN_ROLE` | `registry` pointer | **FROZEN** | THE missing setter (X-17/N5, re-verified). Two blast radii: (1) `checkGlobalCaps` reads `registry.getTotalSpent()` (`:470-474`) — an attacker registry returning 0 makes the cap never bind; (2) `_requirePolicyPaymasterOrAdmin` reads `registry.getPolicyPaymaster(policyId)` (`:714-722`) — an attacker registry returns an attacker paymaster, so an arbitrary caller passes the gate and can fabricate `recordSpend` entries (inflate `S_p` to trip the breaker — availability grief — or hide real spend). F-DEF-REG-1. |
| D-2 | `setPaymasterCaller(address,bool)` (:639) | `DEFAULT_ADMIN_ROLE` | `_authorizedPaymasterCallers` | **FROZEN** | Gates `markUsed` (replay marking). Defence-in-depth only today (`markUsed` is a no-op path) — but if replay marking is ever made load-bearing, the freeze becomes load-bearing too. |
| D-3 | `setGlobalSpendCap(uint256)` (:646) | `DEFAULT_ADMIN_ROLE` | `globalSpendCap` | **FROZEN** (plus shape checks: non-zero) | The cap itself. Setting it to 0 disables the cap (`checkGlobalCaps` returns true immediately); raising it lets settled spend eat the float. |
| D-4 | `setSpendRateThreshold(uint256)` (:654) | `DEFAULT_ADMIN_ROLE` | `spendRateThreshold` | **FROZEN** (plus shape checks: non-zero, ≤ derived max) | The trip threshold. Setting it to 0 turns the trip off (`evaluateAndTrip` no-ops); raising it above `⌊4C/5W⌋` delays the trip past the design point. |
| D-5 | `setSpendRateWindow(uint256)` (:662) | `DEFAULT_ADMIN_ROLE` | `spendRateWindow` | **FROZEN** (plus shape checks: 600–86400, % 60) | The trip window. Changing it redefines the rate the threshold is compared against — and, via `getSpendRate`'s `W/60 + 1` bucket count, the trip math itself. |
| D-6 | `setMaxAttemptsPerWindow(uint256)` (:671) | `DEFAULT_ADMIN_ROLE` | `maxAttemptsPerWindow` | **FROZEN** | The validation-attempt rate limit. Setting it to 0 disables the cap (attempts still counted, never capped — shipped comment); raising it admits more validation attempts per window (grief/DoS surface on the bundler path). |
| D-7 | `grantRole(bytes32,address)` (inherited, `AccessControl.sol:120`) | role admin (`DEFAULT_ADMIN_ROLE`) | role assignments | **FROZEN** | Granting `GUARDIAN_ROLE` hands pause/trip power to an arbitrary address; granting `DEFAULT_ADMIN_ROLE` hands full admin. The defender's constructor grants admin to the deployer (`:239`) — the role-transfer-to-timelock step is the same gap as ownership. |
| D-8 | `revokeRole(bytes32,address)` (inherited, `:135`) | role admin | role assignments | **FROZEN** | Revoking `GUARDIAN_ROLE` removes the emergency-pause capability mid-life; revoking `DEFAULT_ADMIN_ROLE` from the timelock bricks admin control. Both directions matter — revocation is not a safe direction here. |
| D-9 | `renounceRole(bytes32,address)` (inherited, `:154`) | the role holder (self) | role assignments | **Direction-sensitive: FROZEN for `DEFAULT_ADMIN_ROLE`; SUCCEEDS for `GUARDIAN_ROLE` when the caller renounces their OWN guardian role** (safe direction — a guardian giving up pause power can only reduce the attack surface) | `renounceRole` is caller-gated by the role itself, not by the admin — so the freeze key must be evaluated per-role, not per-function: the check is "is the renounced role `DEFAULT_ADMIN_ROLE` and is the unit funded" (revert) vs "is it a non-admin role renounced by its holder" (permit). An implementer who freezes the whole function blocks the safe direction; one who exempts it permits the brick. |

**Defender group — residual.** `checkGlobalCaps` reads the REGISTRY's GLOBAL total
(`registry.getTotalSpent()`), a cross-policy channel that survives into B unless
explicitly retired (BX-14): the design claims registry figures are "never an input to
a defender decision" (B-SETTLED) while the shipped call site still reads them. The
freeze does not close BX-14 — the call site's fate must be decided (retire the global
read, or restate B-SETTLED). Also: the defender's `_totalSpent` is per-instance (one
policy per defender under B), so per-instance == per-policy.

### 3.3 Reservation — 7 rows (R-1…R-7)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| R-1 | `setRegistry(address)` (`SponsorshipReservation.sol:434`) | `onlyOwner` | `registry` pointer | **FROZEN** | Re-points quota/budget reads (`_checkBudgetAndDaily`, `_availableForReservation` read policy/quota from the registry). Attack: attacker registry returning infinite quota → reservations commit spend the policy cannot cover. |
| R-2 | `setStreamController(address)` (:442) | `onlyOwner` | `streamController` pointer | **FROZEN** | Re-points stream truth for reservation-time stream checks (`_checkStreamOwnership`, settle's cancelled-stream check). Attack: attacker controller → reservations against phantom streams. |
| R-3 | `setPaymaster(address)` (:451) | `onlyOwner` | `paymaster` (the `onlyPaymaster` slot for `settle`) | **FROZEN** | The single stored paymaster that may call `settle()` (`:659`). Attack: re-point at an attacker paymaster → it settles (consumes/frees) `p`'s reservations at will — the B-TOP proof ("a single `onlyPaymaster` slot cannot authorise two paymasters") holds only while this pointer is frozen. |
| R-4 | `setReserver(address,bool)` (:459) | `onlyOwner` | `reservers` mapping | **FROZEN** | Controls who may `reserve()` / `markValidated()` / `markFailed()` / `release()`. Attack: authorise an attacker reserver → it `markFailed`s others' live reservations (availability grief) and locks float (10/user). Cross-policy if the same relayer is authorised on all units (shared-reserver qualification). |
| R-5 | `transferOwnership(address)` (inherited, `Ownable2Step.sol:43`) | `onlyOwner` | `_pendingOwner` | **FROZEN** | Same as P-10, per contract: moves the reservation contract's ownership away from the timelock. The reservation owner controls all four pointer/reserver setters above — owning it is owning the ledger. |
| R-6 | `acceptOwnership()` (inherited, `:60`) | pending owner only | `owner`, `_pendingOwner` | **FROZEN** | Same as P-11, per contract. |
| R-7 | `renounceOwnership()` (inherited, `Ownable.sol:76`) | `onlyOwner` | `owner` → `address(0)` | **FROZEN** | Same as P-12, per contract: bricks the reservation contract — no owner can ever `setPaymaster`/`setReserver` again, and `reserve()`/`settle()` keep working only through the already-wired pointers (the ledger becomes unadministrable). Must be overridden in the child to add the freeze check (§2.2). |

**Reservation group — residual.** The shared-reserver qualification: in practice ONE
relayer/SDK is authorised as reserver on ALL `res_p`. A compromised shared reserver can
`markFailed` across EVERY policy. The freeze binds the role per unit; it does not split
the role per policy. Theorem B-2 must carry the shared-reserver qualification (B-12).

### 3.4 Stream — 7 rows (S-1…S-7)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| S-1 | `setRegistry(address)` (`GasStreamController.sol:187`) | `onlyOwner` | `registry` pointer + `authorizedSpenders` side effect | **FROZEN** | Same omission class as D-1, plus a side effect the other pointer setters lack: re-setting the registry AUTO-AUTHORISES the new registry as a spender AND REVOKES the old one (`:187-202`). Attack: point at an attacker registry → it is authorised to call `spendFromStream` (`:464`), draining stream quota bypassing paymaster accounting (`recordSpend` is never called for a direct `spendFromStream` — the 8.5-MED-3 shape). |
| S-2 | `setSpender(address,bool)` (:203) | `onlyOwner` | `authorizedSpenders` mapping | **FROZEN both directions** while funded | Authorises/revokes who may call `spendFromStream`. Attack (grant): authorise an attacker spender → it drains stream quota directly. Attack (revoke): revoke the paymaster mid-life → the paymaster's `_debitStream` reverts → `postOp` reverts → the reverted-`postOp` drain (B-DRAIN's motivating case) on every subsequent op. Both directions are live attacks, so both freeze. |
| S-3 | `transferOwnership(address)` (inherited, `Ownable2Step.sol:43`) | `onlyOwner` | `_pendingOwner` | **FROZEN** | Same as P-10, per contract. |
| S-4 | `acceptOwnership()` (inherited, `:60`) | pending owner only | `owner`, `_pendingOwner` | **FROZEN** | Same as P-11, per contract. |
| S-5 | `renounceOwnership()` (inherited, `Ownable.sol:76`) | `onlyOwner` | `owner` → `address(0)` | **FROZEN** | Same as P-12, per contract: bricks the stream controller — streams can never be created/paused/cancelled again (existing streams keep accruing against a controller nobody administers). Must be overridden in the child (§2.2). |
| S-6 | `pauseStream(bytes32)` (:257) | `onlyOwner` | `Stream.paused`, `pausedAt` | **GATED (M7, §8.1)** — reverts while `liveByStream > 0`; succeeds when no live reservations reference the stream | Pausing a stream with live reservations creates the pause-variant drain: an op validated against the stream settles into `StreamDebitFailed` and its spend is recorded in NEITHER ledger. |
| S-7 | `cancelStream(bytes32)` (:359) | `onlyOwner` | `Stream.cancelled` (+ checkpoint materialisation) | **GATED (M7, §8.1)** — reverts while `liveByStream > 0`; succeeds when none (an op validated BEFORE cancellation then reverts at settlement, T-16 — safe exactly because M7 guarantees no in-flight op exists) | Cancellation is terminal and forfeits remaining accrued quota. Cancelling under live reservations strands their quota (the same drain shape as S-6, terminal instead of reversible). |

**Stream group — residual.** M7's enforcement site is new code (§8.1): the stream
controller holds no reference to the reservation contract today, so the gate cannot be
written as specified until that reference ships. Until then S-6/S-7 are
GATED-as-specified, not gated-in-code.

### 3.5 Registry — 5 rows (G-1…G-5)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| G-1 | `updatePolicy(bytes32,SponsorshipPolicy)` (`GasPassRegistry.sol:417`) | sponsor-or-admin (sponsor-change admin-only; loosening requires PAUSED) | the whole policy struct | **GATED — field-level gates, §5** (the field table there is exhaustive) | One call can raise `maxGasPerTx` (invalidating `W′`/`H_p`/`C_p` with no re-derivation), re-point the paymaster or sponsor with `D_p > 0`, add allowlist targets, or turn `requiresReservation` off. The §5 table gates each field by direction while `FROZEN_p` holds; the enforcement site is `updatePolicy` itself. |
| G-2 | `setEntitlementToken(address)` (:811) | `DEFAULT_ADMIN_ROLE` | `entitlementToken` (shared — affects every token-gated policy) | **FROZEN while ANY token-gated policy is funded** (freeze key generalised: `fundedPolicyCount > 0` for token-gated policies — see §4) | Changing the NFT contract re-points the entitlement gate for every policy with a non-zero `entitlementTokenId`: a different token's holders can suddenly spend live funds. |
| G-3 | `grantRole(bytes32,address)` (inherited, `AccessControl.sol:120`) | role admin | role assignments (shared) | **FROZEN while any policy is funded** | Granting `DEFAULT_ADMIN_ROLE` hands the shared registry to an arbitrary address — it can then `updatePolicy` ANY policy. |
| G-4 | `revokeRole(bytes32,address)` (inherited, `:135`) | role admin | role assignments (shared) | **FROZEN while any policy is funded** | Revoking the timelock's admin role bricks shared administration; every revocation while funded is frozen because the admin set is the trust root for all policies. |
| G-5 | `renounceRole(bytes32,address)` (inherited, `:154`) | the role holder (self) | role assignments (shared) | **Direction-sensitive, as D-9:** FROZEN for `DEFAULT_ADMIN_ROLE`; SUCCEEDS for a non-admin role renounced by its own holder | Same per-role reasoning as D-9, applied to the shared contract: the freeze key is per-role, not per-function. |

**Registry group — residual.** The shared-operator qualification in full force: parameter
isolation holds against users, sponsors of OTHER policies, and per-policy owners — and
does NOT hold against the shared registry admin or the shared timelock owner. That is the
deployment's trust model and must be stated in Theorem B-2, not discovered later.

### 3.6 NFT — 4 rows (N-1…N-4)

| ID | Function (line) | Access | State affected | Disposition | Reason |
|---|---|---|---|---|---|
| N-1 | `setTokenPolicy(uint256,bytes32)` (`GasPassNFT.sol:106`) | `DEFAULT_ADMIN_ROLE` | `policyOf[tokenId]` | **FROZEN while `D_{policyOf(tokenId)} > 0`** (per-token freeze key — the token's CURRENT policy's deposit, §4) | Re-points which policy a token gates. Attack: re-point a token held by the attacker at a funded policy → the attacker's token now gates spending from `D_p`. |
| N-2 | `setTokenExpiry(uint256,uint256)` (:112) | `DEFAULT_ADMIN_ROLE` | token expiry | **Direction-sensitive: shortening SUCCEEDS; extending or removing (0) REVERTS while funded** | Extending a token's life extends the entitlement window over live funds; shortening can only shrink it. |
| N-3 | `setTokenTransferable(uint256,bool)` (:120) | `DEFAULT_ADMIN_ROLE` | token transferability | **Direction-sensitive: `true → false` (soulbinding) SUCCEEDS; `false → true` REVERTS while funded** | Making a token transferable lets the entitlement change hands over live funds; soulbinding it can only restrict the holder set. |
| N-4 | `mintEntitlement(address,uint256,uint256)` (:185) | `MINTER_ROLE` | token balances | **GATED (§8.2 count cap)** — reverts when minting would push the entitled count for the policy above `U_p` | Minting creates new entitled holders, i.e. new concurrent users against the float sized for `U_p`. |

**NFT group — residual.** `setBaseURI` (:127) is EXEMPT (§7): it changes metadata, not
entitlement — but a metadata change that misleads holders about which policy a token
gates is a social, not on-chain, risk; the runbook should treat URI changes as
announcement-worthy. `gift` (:225) and `burnEntitlement` (:203) are EXEMPT as
holder-level transfers/burns (they move tokens between holders, they do not change the
gate or the count above `U_p` — a burn can only reduce the entitled count; a gift moves
one entitlement from one holder to another without increasing the count).

---

## 4. Freeze key — `FROZEN_p ⟺ D_p > 0 OR R_p > 0` (replaces `E_p > 0`)

The old key (`E_p > 0`, Withdrawal §6) is meaningless under B-SLIM: there is no
escrow ledger, so `E_p ≡ 0` and the key never fires — the old freeze would never
engage even on a fully funded unit (D-S4). The corrected key:

```
FROZEN_p  ⟺  D_p > 0  OR  R_p > 0
```

where `D_p = entryPoint.balanceOf(pm_p)` (live) and `R_p =
res_p.reservedByPolicy(p)` in wei (live). The `R_p > 0` disjunct is load-bearing: a
unit drained to `D_p == 0` with live reservations still holds claims on future
funding, and re-pointing its sponsor, paymaster, or pointers under live reservations
re-points those claims. **Falsification test:** F-FREEZE-9 — drain `D_p` to 0, leave
`R_p > 0`, then `def_p.setRegistry(attacker)` must still revert (this is the test
that distinguishes the corrected key from a `D_p`-only key).

**Unfreeze condition.** A setter unfreezes only when `D_p == 0 AND R_p == 0 AND
paused` — i.e. the unit is being decommissioned or migrated, not operated.
Unfreezing is itself a timelock operation.

**Exact read chains per contract** (each freeze check reads live values at execution
time — single-transaction atomicity, no TOCTOU inside one transaction; across
transactions the gate re-reads):

| Contract | `D_p` read chain | `R_p` read chain | New state required |
|---|---|---|---|
| Paymaster | `entryPoint.balanceOf(address(this))` (own getter `getDeposit()`, `:1030`) | `reservation.reservedByPolicy(p)` via stored `reservation` pointer; if `reservation == address(0)`, the read FAILS CLOSED (treat as frozen — a unit with `requiresReservation == true` and no reservation contract is miswired, and validation already reverts for it) | None for the key itself. `policyId` is needed to name `p`: the paymaster's bound policy is its allowlist — the freeze check uses the `policyId` argument of the setter where present (`setStream`, `setPolicyAllowed`), and the unit's single policy otherwise. |
| Defender | `registry.getPolicyPaymaster(p)` → `entryPoint.balanceOf(pm)` (defender stores `registry`; the EntryPoint address is read from the paymaster or a stored pointer) | `pm.reservation()` → `reservedByPolicy(p)` | **Immutable `policyId`** on the defender (new state): the defender serves one policy but stores no `policyId` today — without it, it cannot name `p` in the read chain. |
| Reservation | stored `paymaster` → `entryPoint.balanceOf(pm)` | `_reservedByPolicy[p]` (internal wei sum — already exists) | **None for `R_p` (wei).** For the live COUNT (reset/M7): new `totalLiveReservations` counter (§8.1) — the wei sum answers "`R_p > 0`", the count answers "how many live reservations exist". |
| Stream | `registry.getPolicyPaymaster(p)` → `entryPoint.balanceOf(pm)` (stream stores `registry`) | via a reservation pointer the stream DOES NOT HAVE (BX-13/B-16) | **Immutable `policyId`** on the stream controller (new state) AND **a `reservation` pointer** on the stream controller (new state — the M7 enforcement site, §8.1). Without the pointer, the stream cannot read `R_p` at all, and its freeze checks must fail closed (treat as frozen) until the pointer ships. |
| Registry (shared) | per-policy `p`: `getPolicyPaymaster(p)` → `entryPoint.balanceOf(pm)` | per-policy `p`: `pm.reservation()` → `reservedByPolicy(p)` | **`fundedPolicyCount`** (new state): the shared contract's role/token freezes (G-2, G-3, G-4, G-5) key on "any policy funded", which requires a maintained count — the registry cannot enumerate policies on-chain, so the count must be maintained by increment/decrement on funding/drain events, not computed. |
| NFT (shared) | per-token: `policyOf(tokenId)` → `p` → registry → `entryPoint.balanceOf(pm)` | per-token: `policyOf(tokenId)` → `p` → reservation → `reservedByPolicy(p)` | **Immutable `registry` pointer** on the NFT (new state): the NFT stores no registry pointer today — without it, it cannot resolve `policyOf(tokenId)` to a deposit at all, and N-1/N-2/N-3 must fail closed (treat as frozen) until the pointer ships. |
| TrustRegistry | — (exempt, §7) | — | None. |

**New state summary (for the implementation plan):** immutable `policyId` on defender
and stream; `totalLiveReservations` (reservation); `liveCountByStream` + reservation
pointer (stream, §8.1); immutable `registry` pointer (NFT); `fundedPolicyCount`
(registry); `D_ref` + `resetCap()` (defender). Each is specified with its maintenance
obligation; none is implemented. If any is omitted, the corresponding freeze check
cannot be written as specified.

**Freeze-key residual.** The key reads live values through stored pointers: if a
pointer is ALREADY attacker-controlled (pre-funding miswire), the read chain itself
lies. That is why the key is the SECOND line (the first is B-FUND at funding) — the
freeze assumes the pointers were correct at funding and prevents them changing
afterwards; it cannot repair a miswire that predates funding.

---

## 5. `updatePolicy` field-level gate table (G-1, exhaustive)

While `FROZEN_p` holds, `updatePolicy` enforces per-field, direction-sensitive gates.
The enforcement site is `updatePolicy` itself (`GasPassRegistry.sol:417`).

| Field | Loosening (reverts while funded) | Tightening (permitted while funded) |
|---|---|---|
| `maxSpendPerTx` (gas cap) | Raise | Lower |
| `maxGasPerTx` / gas limits | Raise | Lower |
| `sponsor` | Change (any) | — (no tightening direction; change requires `D_p == 0`) |
| `paymaster` | Change (any) | — (requires `D_p == 0`) |
| `entitlementTokenId` / entitlement re-pointing | Change (any) | — (requires `D_p == 0`) |
| `targets` / allowlisted selectors | Add a target/selector | Remove a target/selector |
| `requiresReservation` | `true → false` | `false → true` |
| `maxUsers` (`U_p`) | Raise | Lower (only if the live count still fits — see §8.2) |
| `window` (`W_p`) | Change (any — redefines the rate math) | — (requires `D_p == 0`) |
| `cap` / `threshold` (defender params, via Configure) | Raise cap / raise threshold | Lower cap / lower threshold (only with re-derivation) |

**Attack (pre-fix).** Fund to exactly `H_MIN_FLOAT_p` under gas limits `G`; pause;
`updatePolicy` raising `maxGasPerTx` (loosening, allowed while paused); re-activate;
reserve/settle a reverting op at the new limits → the float (sized for `W′_old`) can
go negative. **Post-fix.** The raise reverts while funded (the pause alone no longer
suffices — the unit must be drained first). **Invariant (I-UPDATE).** While
`FROZEN_p` holds, no `updatePolicy` call can increase `WORST_p`, `W′_p`, `H_p`, the
spendable set (targets/selectors/users), the policy's lifetime, or the set of
addresses that can receive the deposit. Every loosening direction reverts; every
tightening direction is permitted. **Falsification tests:** F-UPD-1–F-UPD-12
(TEST_MATRIX.md §4.2).

---

## 6. Value-out paths V-1–V-7 (summary — full treatment in ACCOUNTING_MODEL §4)

| ID | Path | Gate | Custody |
|---|---|---|---|
| V-1 | `withdrawFromEntryPoint` (P-14) | GATE-HOT (0)+(1) | `sponsor(p)`, `to` parameter removed |
| V-2 | `withdrawStake` (P-15) | Timelock-only drain (paused + `R_p == 0` + timelock + `to == sponsor(p)`), after `unlockStake()` through the frozen path (P-13) | `sponsor(p)` |
| V-3 | `withdrawNative` (P-16) | Custody + balance (`amount ≤ B`) | `sponsor(p)` |
| V-4 | `withdrawEscrow` | GATE-HOT (0)+(2) | `sponsor(p)` |
| V-5 | `creditEscrowFromFloat` | GATE-HOT (0)+(1) (internal reclassification; moves neither IN nor OUT per Y-3) | N/A (internal) |
| V-6 | `drainToSponsor()` | Strictly stronger preconditions (timelock + paused + `R_p == 0` + atomic `E_p := 0` + B-DRAIN re-baseline to zero) — the ONLY path bypassing GATE-HOT | `sponsor(p)` |
| V-7 | `unlockStake` (P-13) | FROZEN while funded (the precondition of V-2) | N/A |

**M7 enforcement site (named).** The pause/cancel lock (§8.1) is enforced in
`pauseStream` / `cancelStream` in `GasStreamController` (`:257`, `:359`), reading
`liveByStream` from the reservation contract via the NEW stream→reservation pointer.

---

## 7. EXEMPT — functions outside the freeze scope, and why

| Function(s) | Why exempt (not frozen) |
|---|---|
| `pm_p.pause()` / `unpause()`; `def_p.pauseAll()` / `unpauseAll()`; `def_p.tripCircuitBreaker()` / `resetCircuitBreaker()`; `registry.pausePolicy()` / `revokePolicy()` / `activatePolicy()`; `nft.pause()` / `unpause()` | Emergency and lifecycle controls whose use while funded is the point (freezing them would make recovery impossible). `resetCircuitBreaker` re-enabling a tripped backstop is admin-only/timelock-mediated, and the B-DRAIN halt (which lives in validation, not the breaker) is unaffected by it. |
| `pm_p.validatePaymasterUserOp`, `pm_p.postOp`, `def_p.recordSpend` / `recordAttempt` / `recordFailure`, `def_p.checkQuota` / `checkRateLimit` (view), `def_p.evaluateAndTrip`, `res_p.reserve` / `markValidated` / `release` / `releaseAll` / `releaseExpired` / `markFailed` / `settle`, `stream_p.spendFromStream` / `checkpointStream`, `registry.recordSpend` / `recordStreamDailySpend` / `rollover*`, `trust_p.recordOutcome` / `recordViolation` | Operational (hot-path) functions: they ARE the sponsored-spend path, bounded per-operation by `W′` and by the admission gates — freezing them would halt sponsorship itself. `evaluateAndTrip()` is permissionless and can TRIP any policy's breaker (data-driven, fail-closed) or REFRESH its staleness timestamp (the B-STALE evasion, BX-11 — sibling work); the freeze table does not cover it because it is operational, not configuration — but the permissionless call surface is a cross-policy call surface the design does not discuss. |
| `pm_p.depositToEntryPoint`, `pm_p.addStake` | Value-IN. Depositing adds funds (gated by the funding gate, not by the freeze). `addStake`: a malicious owner adding stake with a huge `unstakeDelaySec` only LOCKS the stake longer — fail-closed for the attacker (**D-S5: the EntryPoint non-decreasing-delay premise was NOT re-verified this session** — the exemption is carried as stated, not independently confirmed). |
| `registry.createPolicy`, `registry.revokeAuthorization`, `registry.authorizeUser` (see §8.2), `nft.burnEntitlement`, `nft.gift`, `nft.setBaseURI`, `stream_p.unpauseStream`, `stream_p.checkpointStream` | Lifecycle / holder-level / read-adjacent: `createPolicy` creates an unfunded DRAFT (sponsors nothing until funded + activated + allowlisted); `revokeAuthorization` and `burnEntitlement` can only shrink the user/holder set; `gift` moves one entitlement between holders without increasing the count; `setBaseURI` changes metadata, not entitlement (§3.6 residual); `unpauseStream` resumes a paused stream (the pause itself is the gated act, §8.1); `checkpointStream` is permissionless and can only make truly-accrued quota visible sooner (recomputed absolutely from stored state — never creates quota). |
| `trust_p.setTrustRules` / `setAllowlisted` / `setDenylisted`, `trust_p.grantRole` / `revokeRole` / `renounceRole` | EXEMPT ONLY because trust is not wired into the paymaster (B12 — `TrustRegistry` is populated for the SDK/dashboard; configuring rules does not change paymaster behaviour). If trust is ever wired in, the exemption is VOID and all three (plus the trust roles) move to FROZEN. The wiring change must carry that reclassification explicitly. |
| `nft.safeTransferFrom` / `safeBatchTransferFrom` / `setApprovalForAll` (inherited ERC1155) | Holder-level token movements (standard ERC1155). They move entitlements between holders; they do not change the gate (`policyOf`), the expiry, or the entitled count above `U_p`. (Flagged: if entitlement tokens are ever made non-transferable-by-default at the gate level, this exemption must be revisited — `setTokenTransferable` (N-3) is the configuration-level control.) |

---

## 8. Gated-but-not-frozen subsections

### 8.1 M7 — pause/cancel lock (BX-13/B-16; enforcement site named in §6)

**The site.** `pauseStream` / `cancelStream` in `GasStreamController` (`:257`, `:359`)
— the check lives THERE, reading `liveByStream` from the reservation contract via the
NEW stream→reservation pointer (§4). The stream controller holds no reference to the
reservation contract today (zero hits for `liveByStream`; `pauseStream`/`cancelStream`
check only existence/cancelled/paused) — the reference is new state, and the gate
cannot be written until it ships (B-16: NOT PROVEN until then).

**The check.** `pauseStream(streamId)` / `cancelStream(streamId)` revert while
`liveCountByStream[streamId] > 0`, where `liveCountByStream` is a new counter
maintained by the RESERVATION contract (incremented on `reserve()` with a `streamId`,
decremented on every terminal transition — settle, release, releaseAll, releaseExpired,
markFailed — mirroring the BX-15 decrement set for `capCommitted_p`, so the two
counters share one transition table and cannot drift apart in opposite directions).
**Attack (pause-variant drain, pre-fix).** Validate an op against a live stream;
`pauseStream(streamId)`; the op is included; `postOp`'s `_debitStream` reverts
`StreamIsPaused` → `StreamDebitFailed` → the spend is recorded in NEITHER ledger (the
EntryPoint retries `postOp` once; the retry reverts again) — the deposit was charged,
the ledgers show nothing. **Invariant (I-M7).** No stream with a live reservation can
be paused or cancelled. **Formal reasoning.** M7 guarantees no in-flight op exists at
pause/cancel time, so the only ops that can settle against the stream afterwards are
ops validated AFTER the pause/cancel — which are authorised base-only (validation reads
the paused/cancelled state) and settle base-only. **Falsification test:** F-M7-1/2/3.
**Residual risk.** The counter's maintenance shares BX-15's strand-vs-double-count
risk: if a terminal transition forgets the decrement, `liveCountByStream` strands high
and the stream can never be paused/cancelled (fail-closed availability loss); if it
double-decrements, checked arithmetic reverts (fail-closed) unless the implementation
saturates (silent over-admission — forbidden: the decrement must use checked
arithmetic). The transition table for `capCommitted_p` (BX-15) and for
`liveCountByStream` must be written once, together, and tested by the same tests.

### 8.2 Count caps — `U_p` enforcement (NOT PROVEN)

`authorizeUser` (`GasPassRegistry.sol:453`) and `mintEntitlement`
(`GasPassNFT.sol:185`, row N-4) are GATED by the live count: each reverts when
admitting one more user/holder would push the live authorised / entitled count for the
policy above `U_p`. The counters are new state; the expiry-sweep interaction is
specified but unmeasured: a user whose authorisation EXPIRES still counts until a
sweep — conservative (over-counts, fails closed on admissions). The sweep itself is
unspecified (a permissionless `sweepExpiredAuthorizations` is the natural shape — NOT
specified here, flagged for the coordinator). **Attack (uncapped `U_p`).** A sponsor
authorises 100 users: the Branch-B `δ_race` bound becomes `(10×100−1) × WORST ≈ 1.3`
ether, potentially exceeding `C_p` entirely — the fallback bound is monitor-only, not
on-chain. **Invariant (I-COUNT-CAP).** The live authorised/entitled count per policy
never exceeds `U_p`. **Formal reasoning.** The count is the denominator of the
`δ_race` bound and of the float sizing (`H_p = (10U_p+1)·W′_p`); capping it on-chain
is what makes those bounds on-chain guarantees rather than monitor alerts.
**Falsification test:** F-CAP-1 (`authorizeUser` pushing the count above `U_p` →
revert); F-CAP-2 (`mintEntitlement` pushing the entitled count above `U_p` → revert).
**Residual risk — NOT PROVEN.** The counters are new state and the expiry-sweep
interaction is unmeasured. Until the counters ship and the sweep is specified, `U_p`
is a recorded parameter only, and every bound that depends on it (Branch-B `δ_race`,
`H_p` sizing) inherits that status.

### 8.3 `createStream` — conditional exemption (coordinator must pick a branch)

`createStream` (`GasStreamController.sol:218`) creates a stream (a new quota source)
for a (policy, user). **Branch 1 (reserve-time float gate ships): EXEMPT.** A new
stream's quota is bounded at reserve time by the float gate, so creating it while
funded cannot over-commit the float. **Branch 2 (no reserve-time float gate): FROZEN
while funded.** Without the gate, a new stream is new spendable quota against a float
sized without it. **The coordinator must pick one branch.** This document does not
pick: the 48 numbered rows exclude `createStream` for exactly that reason (D-S2), and
its disposition here is the 49th disposition in the draft (with `authorizeUser`, the
50th). **Attack (Branch 2, unfrozen).** Fund a unit with the float sized for its
existing streams; `createStream` a large new stream for a colluding user; the user
reserves against the new stream's quota, which the float was never sized for.
**Invariant (I-CREATE).** In either branch, no stream's quota can be reserved beyond
the float's sizing. **Falsification test:** under Branch 1, create a stream while
funded → succeeds, and a reserve against it beyond the float gate reverts at reserve
time; under Branch 2, create a stream while funded → reverts. **Residual risk.** The
branch choice interacts with BX-16 (no reserve-time cap admission check): Branch 1
depends on the reserve-time float gate shipping, which is itself sibling work (B-10).
If neither ships, the honest disposition is Branch 2 (frozen).

---

## 9. Flagged discrepancies (recovery vs surviving sections — read before relying)

- **D-S1 — the 105 total: strict state-mutating count is 103, not 105.** Re-running
  the Appendix A greps gives **79 implemented state-mutating** (§2.1) and **24
  inherited** (§2.2) = **103**. The headline "105" reproduces exactly if — and only
  if — the two `IPaymasterV07` entry points are counted as "externally callable"
  although they do not mutate state: `validatePaymasterUserOp` (`GasPassPaymaster.sol:1261`,
  `external view`) and `sponsor` (`:1212`, `external pure`, always reverts
  `DirectSponsorshipNotSupported`). This document keeps 105 as the headline total
  but counts the two entry points in a separate column (§2.3) labelled as view/pure,
  so the arithmetic is auditable: 79 mutating + 2 entry + 24 inherited = 105. The
  48-row freeze table is unaffected by this choice (neither entry point is in the
  freeze scope). **Earlier 8.5.4 deliverables that stated "105 state-mutating (81
  implemented)" have been corrected in this package to the 103/105 form.**
- **D-S2 — the 48: this document dispositions 50 functions, 48 numbered.** The
  candidate universe in §3 is 50 functions (the 48 numbered rows plus `authorizeUser`
  and `createStream`, dispositioned in §8.2/§8.3). If the reader counts §8's
  dispositions, the total is 50; if it counts numbered rows only, it is 48. Either
  reading is defensible; the choice is recorded here, not assumed. The "35 omitted
  by the 15-row table" arithmetic (§1.3) is consistent under the 48 reading
  (48 − 13 = 35).
- **D-S3 — old-table distinct count: 13 literal, 17 catch-all (not 14/18).** The S3
  draft said "at most 14 distinct real functions" (literal) and "14 rows + 4 = 18"
  (catch-all). Re-counting: the literal distinct real functions are **13** (rows 1,
  2, 4–14 excluding the phantom row 15); the catch-all reading adds 4 unnamed pointer
  setters = **17** distinct. The S3 counts row 3 itself as a distinct function in
  both readings. The substance is identical (no reading yields 15;
  `defender.setRegistry` is missing in every reading); only the counting convention
  differs by one. This document uses 13/17 and flags the convention.
- **D-S4 — `E_p` in the old freeze key is vacuous under B-SLIM.** The old table keys
  on `E_p > 0`. Under B-SLIM there is no escrow ledger, so `E_p ≡ 0` and the key
  never fires — the old freeze would never engage even on a fully funded unit. This
  is a further defect of the old table beyond the miscount, and it is why §4 replaces
  the key (not merely the rows).
- **D-S5 — `addStake` exemption NOT re-verified.** The exemption rests on the ground
  that "the EntryPoint requires the [unstake] delay to be non-decreasing, and a huge
  delay only LOCKS the stake longer". The EntryPoint (`StakeManager`) source was not
  re-read this session (it lives in `sdk/node_modules/@account-abstraction/contracts/`);
  the exemption is carried as stated in §7, marked NOT RE-VERIFIED. Do not cite it
  as independently confirmed.
- **D-C1 (from the CONFIGURE recovery) — the B-14 gap claim in the surviving
  S2_CONFIGURE §§7.1/§9 is STALE (superseded this phase).** Sergeant 1 this phase
  (S1_GAS.md §4) PROVED the penalty-identity gap resolved: splitting
  `F = F_preamble + F_epilogue`, the identity closes exactly (closure 0) on all 7
  variants with `F_preamble = 1,257–1,261` gas. B-14 is RESOLVED (GAS_METHODOLOGY
  §4). What REMAINS provisional is the fixture itself: `ADDON_GAS`/`W′_p`/`H_p`
  still await test 19B re-run **on the B binary** (B-17).
- **D-C2 — stale pre-B-07 constants in the 8.5.3 docs.** Defender §0 and Withdrawal
  §0 state `W′ = 0.001309 ether`, `H_MIN_FLOAT = 0.01309 ether` (pre-B-07 values).
  This package uses the B-07 recompute throughout (`W′_p = 0.0013106`,
  `H_p = 0.0406286`, `H_MIN_FLOAT_p = 0.013106`); the 8.5.3 docs' figures are
  superseded, not contradictory in substance.
- **D-C3 — `δ_race` unit change.** Defender §8 states the fallback bound as
  `δ_race ≤ (10·U_p − 1) × WORST`. The CONFIGURE reconstruction (§2.2) states it
  as `δ_race_p := (10·U_p − 1) × W′_p`. Since `W′_p > WORST_p` by construction,
  the §2.2 form is strictly more conservative; it is adopted in this package
  (ACCOUNTING_MODEL §3.3) deliberately and the change is flagged, not hidden.
- **D-C4 — `feeCeiling_p` has no home in the shipped struct.** No field in
  `SponsorshipPolicy` (or any contract) stores a per-policy fee ceiling. It is
  specified as a NEW configuration parameter recorded in the deployment record and
  snapshotted in `D_ref`, with its storage location left as an implementation
  decision. The formulas are exact; the storage is NOT PROVEN to exist.
- **D-C5 — §5.2 clause 7 is a reconstruction, not a sourced clause.** The surviving
  S2_CONFIGURE §8 names §5.2 clauses 9 (timelock owner), 10 (parameter equality),
  and 11 (`D0_after ≥ D_ref`) and §7.4 names clause 1 (pointerAgreement). Clauses
  2–8 are reconstructed to make the list complete and are labelled as such; the §8
  test IDs (which cite clauses 9–11 and 1) are unaffected.

**Verdict (§3, as specified): CONDITIONAL PASS as specified.** The freeze TABLE is a
complete, implementable specification — every one of the 48 numbered rows (plus the
§8 dispositions) has a disposition, a freeze key, and a falsification test. The
conditions are: (1) the freeze checks + the new state in §4/§8 ship as specified
(none exists in code today — P-FREEZE-B is 100% new code, so every §7 test currently
FAILS against the shipped contracts, which is itself the falsification of any claim
that a freeze already exists); (2) the coordinator picks the `createStream` branch
(§8.3); (3) the count-cap counters are built and measured (§8.2); (4) the B-03
value-out work (BX-4/BX-5) lands with the `drainToSponsor()` separation
(ACCOUNTING_MODEL §4.5). Nothing here authorises implementation.
