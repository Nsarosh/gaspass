// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISponsor
/// @notice Registration-ready native-sponsor interface for the Pharos
///         sponsored-transaction path (type 0x53), Gap 4 (2026-12-12).
///
/// @dev PROVENANCE / HONESTY BOUNDARIES (read first):
///      1. The `PaymentContext` tuple shape below is taken verbatim from
///         this repo's live ChallengeSponsor evidence scripts
///         (`evidence/challenge-sponsor/scripts/step0-readonly.mjs` and
///         `execute-sponsored.mjs`), which called the deployed
///         ChallengeSponsor `checkPayment` read-only at a stated block
///         and recorded Decision 0/8/9 boundary outcomes
///         (`evidence/challenge-sponsor/`, `evidence/native-willpay-adapter/`).
///      2. `willPay(PaymentContext) returns (bool)` (selector
///         `0x1e0cf379`, re-derived locally from the tuple expansion)
///         is now confirmed by a primary organizer source: the
///         starter kit (code-tsao/pharos-sponsored-tx-challenge-
///         starter-kit v0.20.0) `ISponsor.sol` declares exactly this
///         8-field context and selector for Atlantic v0.19.0, and the
///         organizer's 2026-12-12 email directed GasPass to wire the
///         SponsorRegistry lifecycle per that kit. Funding/allowlist
///         decisions remain organizer-gated (see
///         `docs/NATIVE_WILLPAY_ADAPTER.md`).
///      3. `checkPayment` is the ChallengeSponsor preview shape:
///         `checkPayment(PaymentContext) -> (uint8 decision,
///         uint256 reserveWei, uint256 remainingWei)`. Decision codes
///         0 Approved / 8 GasLimitTooHigh / 9 InsufficientBudget are the
///         only codes observed live; every other code an implementation
///         returns is a local extension and must be labelled as such.
///      4. Mutability: `willPay` is state-changing (starter-kit
///         ISponsor declares it non-view; writes persist only on a
///         canonical `true` return, and survive a target revert),
///         while `checkPayment` is a GasPass/ChallengeSponsor preview
///         (`view`), not part of the starter-kit interface. The node
///         calls `willPay` as the recovered sender
///         (`ctx.sender == msg.sender` is the trust anchor).
interface ISponsor {
    /// @notice One call inside a sponsored transaction.
    /// @param to Target address.
    /// @param value Native value carried by the call (sender-funded;
    ///        sponsorship covers gas, not value — implementations may
    ///        cap it by policy).
    /// @param data Calldata; first 4 bytes are the selector when present.
    struct Call {
        address to;
        uint256 value;
        bytes data;
    }

    /// @notice The 8-field payment context, exactly as evidenced.
    /// @param chainId Chain the transaction is for (688689 on Atlantic).
    /// @param sender Sponsored account whose budget is charged.
    /// @param nonce Sender transaction nonce (replay key).
    /// @param gasLimit Declared gas limit; Pharos charges by limit.
    /// @param maxFeePerGas Fee cap; reserve = gasLimit * maxFeePerGas.
    /// @param effectivePriorityFeePerGas Priority fee component.
    /// @param calls Calls to execute (one or more).
    /// @param payerData Opaque payer data; semantics unverified in-repo,
    ///        so implementations must fail closed unless configured.
    struct PaymentContext {
        uint256 chainId;
        address sender;
        uint64 nonce;
        uint64 gasLimit;
        uint256 maxFeePerGas;
        uint256 effectivePriorityFeePerGas;
        Call[] calls;
        bytes payerData;
    }

    /// @notice Protocol entry point: decide and, on approval, consume
    ///         the reserve for this context.
    /// @dev Returns false (never reverts) on any policy rejection, so a
    ///      node/protocol caller always gets a boolean answer. On true,
    ///      the full reserve has been deducted upfront and is kept even
    ///      if execution later reverts (observed native semantics).
    /// @return approved True iff the sponsor will pay for this context.
    function willPay(PaymentContext calldata ctx) external returns (bool approved);

    /// @notice Read-only preview with ChallengeSponsor parity shape.
    /// @return decision 0 Approved / 8 GasLimitTooHigh /
    ///         9 InsufficientBudget (observed parity); other codes are
    ///         implementation-local extensions.
    /// @return reserveWei gasLimit * maxFeePerGas (saturating).
    /// @return remainingWei Sender's remaining budget at preview time.
    function checkPayment(PaymentContext calldata ctx)
        external
        view
        returns (uint8 decision, uint256 reserveWei, uint256 remainingWei);
}

/// @title ISponsorRegistryView
/// @notice Read-only SponsorRegistry views.
/// @dev Views were first evidenced in-repo by
///      `evidence/challenge-sponsor/scripts/step0-readonly.mjs` against
///      SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5`,
///      and match the organizer starter kit
///      (code-tsao/pharos-sponsored-tx-challenge-starter-kit v0.20.0,
///      `tracks/01-policy-contract/contracts/ISponsor.sol`).
interface ISponsorRegistryView {
    function lockedBalanceOf(address payer) external view returns (uint256);
    function maxGasPriceOf(address payer) external view returns (uint256);
    function withdrawalOf(address payer) external view returns (uint256 amount, uint256 readyBlock);
    function getWithdrawDelayBlocks() external view returns (uint256);
}

/// @title ISponsorRegistry
/// @notice SponsorRegistry lifecycle ABI (organizer starter kit
///         v0.20.0 + `docs/SPONSOR_POLICY_NOTES.md`, confirmed by
///         organizer email 2026-12-12 asking GasPass to wire
///         setMaxGasPrice / withdraw / claim / receive).
/// @dev KEY SEMANTIC: every mutating call is keyed by `msg.sender` —
///      the payer itself. A contract payer must therefore call these
///      from its own address (owner-gated wrappers on the sponsor);
///      an owner EOA calling the registry directly would configure
///      the EOA as payer, not the sponsor contract. Only `lockFor`
///      can fund another payer (the Track 1 organizer-funding path).
///      Semantics per starter kit:
///      - `setMaxGasPrice`: set this payer's gas-price cap BEFORE
///        locking; raising it also raises the water level (locked
///        balance must cover max-tx-per-block x max-gas-limit x cap;
///        ~200 PROS at 10 gwei, ~400 PROS at 20 gwei on Atlantic).
///        A sponsored tx whose maxFeePerGas exceeds the cap is
///        rejected before inclusion.
///      - `lock` / `lockFor`: lock native funds for self / a payer.
///      - `withdraw(amount)`: FULL exit only — amount must equal the
///        whole locked balance; sponsorship stops while pending.
///      - `claim`: after `getWithdrawDelayBlocks()` blocks (256 on
///        Atlantic) the registry pays the pending amount to the payer
///        contract, which therefore needs a payable `receive()`.
interface ISponsorRegistry is ISponsorRegistryView {
    function lock() external payable;
    function lockFor(address payer) external payable;
    function setMaxGasPrice(uint256 maxGasPrice) external;
    function withdraw(uint256 amount) external;
    function claim() external;
}
