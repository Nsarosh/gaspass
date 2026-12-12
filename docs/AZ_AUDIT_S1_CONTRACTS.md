# A-Z Audit S1 — Contracts / Security

Base: `58da9ea`. Branch `az-audit-s1-contracts`. Scope: all 18
production Solidity files (paymaster, lib, registry, defender,
reservation, ScopedAuthorization, QuotaEngine, stream controller,
NFT, TrustRegistry, policy lib, native willPay/sponsor), deploy/ops
scripts, EIP-170 sizes, and the known residuals. No deploy, spend,
transaction, email, or form submission was performed.

Method: external-function authorization inventory, dangerous-pattern
scan (`delegatecall`/`selfdestruct`/`tx.origin`/assembly/`unchecked`/
low-level calls), multiplication/overflow review, role-semantics
comparison across contracts, script broadcast-surface review, size
gate. Every fix below was pinned by a failing-first test
(`tests/security/AzAuditS1Contracts.t.sol`, 5 tests, all red before
the fix).

## Findings fixed

### F1 (Medium) — Native guardian could unfreeze
`GasPassWillPayPolicy.setFrozen/setUserFrozen` and
`GasPassNativeSponsor.setFrozen/setSenderFrozen` let a guardian both
freeze AND unfreeze. That contradicts the established GasPass role
semantics — `GasPassPaymaster` F-GUARD-1 ("a guardian can pause but
cannot unpause — a compromised guardian must not undo an
owner-placed pause") and `SelfDefendingController.unpauseAll`
(admin-only) — and `GasPassNativeSponsor`'s own "guardian only
freezes" role note. A compromised guardian key could lift an owner
freeze during an incident. Fix: guardian-or-owner may freeze; only
the owner may unfreeze (`NotOwner` otherwise). One existing test
that unfreezed as guardian was migrated to the owner.

### F2 (Medium) — Stream accrual overflow bricked checkpoint AND cancel
`GasStreamController._accruedTotal` computed
`accrualRatePerSecond * elapsed` with checked arithmetic. A stream
whose rate × elapsed overflows uint256 (pathological owner-set
rate) panicked in `checkpointStream` — and in `cancelStream`, which
materialises the checkpoint first — so the stream could not even be
cancelled. The result is capped at `cap` anyway, so the
multiplication now saturates: `rate > cap / elapsed` returns `cap`
(exactly `min(cap, rate*elapsed)`), with an `elapsed == 0` guard.
The old fuzz test that pinned the panic was rewritten to pin
saturation + cancellability. Controller bytecode changed, so the
S3F1 codehash pin was recomputed for the forge-rig registry
(`0x5615…72f`) via `scripts/recompute-controller-pin.mjs` and both
pin constants (paymaster + lib) plus the two pin-asserting tests
were updated in the same change. The pin remains rehearsal-only:
production must still recompute it from the exact production
deployment (existing documented procedure, unchanged).

### F3 (Medium) — Local-only scripts had no chain guard
`DeployDetectorMocks` and `DeployRealPaymaster` ("LOCAL ONLY" /
"Local only" in their headers), plus the I1 realised-side rig
`S2WireUnit` (wires a unit and sends 5 ether to the sender account)
and `S2SubmitUserOp` (submits a sponsored UserOp through the
canonical EntryPoint), had no chain-id check. An accidental
`--broadcast` against Atlantic (688689) would have deployed mocks /
a real paymaster bound to a mock EntryPoint, wired+funded a unit
with real testnet funds, or submitted a sponsored op. All four now
revert `LocalOnlyScript(chainId)` on any chain other than local
anvil (31337), before env reads or broadcast. Production deploy
scripts were already gated (`NetworkSafetyGateLive` /
`GasPassDeployBase`, Atlantic 688689 + EntryPoint/SenderCreator
codehash identity) and are untouched.

### F4 (Low) — EIP-170 size gate omitted the native sponsor
`scripts/check-contract-sizes.mjs` listed 11 contracts but not
`GasPassNativeSponsor` (8,559 B, registration-ready deployable).
Added; gate now covers 12 contracts.

## Verified, no change (selection)

- Access control: every state-changing external function across
  registry/defender/reservation/QuotaEngine/TrustRegistry/stream/
  NFT/scoped-auth is role-, sponsor-, paymaster-, reserver-, or
  consumer-gated as documented; permissionless entry points are the
  documented fail-closed ones (rollover, checkpoint, releaseExpired,
  evaluateAndTrip, scoped-grant registration with EIP-712
  verification, quota releaseExpired).
- Reentrancy: value-moving paymaster functions are `nonReentrant`;
  the only low-level value call is owner-gated `withdrawNative` to
  the fixed custody address; no `delegatecall`/`selfdestruct`/
  `tx.origin` in production contracts; assembly is confined to the
  documented size-driven pointer/pin checks with verified selectors.
- Accounting I1 / stipends / R-23: validation/postOp stipend caps,
  funding-ledger two-sided halt, stream-bounds latch, bundle-proof
  cap, and fallback quota debit read as documented; no new
  divergence found in this pass.
- ScopedAuthorization: OZ EIP712 + ECDSA (malleability-reverting),
  nonce consumption before the registry read, scope-subset and
  per-operation target/selector enforcement, revoke/pre-revoke/
  cancelNonce kill switches all present. Limitation stands: sponsor
  must be an EOA (no ERC-1271).
- Sizes (fresh build): GasPassPaymasterLib 24,498 B (margin 78 B),
  GasPassPaymaster 24,281 B (295 B), QuotaEngine 23,678 B (898 B) —
  all within EIP-170, margins thin and already disclosed. This
  change does not grow paymaster/lib (pin constant only); stream
  controller 6,578 B.

## Known residuals — unchanged, honestly stated

MED-1 B-1:1 accepted (compromised sponsor bounded to its own
policy's deposit); QuotaEngine fully-configured case advisory-only
(stipend deadlock, owner decision); D-9 stranded 0.0406286
ether/unit; legacy unit streams OFF / OPEN-but-unarmed; timelock
undeployed, single-operator interim; no public ERC-4337 bundler on
Atlantic (mock-only label stands); native willPay caller model and
funding remain organizer-gated; `int256(uint256)` funding-ledger
casts are safe only because totals are bounded by real ether
supply (unreachable overflow, noted not fixed); caller-supplied
`validUntil` anchor can be far-future when no expiry clamps it —
inclusion-time re-validation bounds sponsor exposure to the caps
then in force.
