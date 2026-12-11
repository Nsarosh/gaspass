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
///      2. `willPay(PaymentContext) returns (bool)` itself is documented
///         ONLY in this repo's research report
///         (`reports/ORIGINAL_CAPABILITY_GAP_RESEARCH.md`, Candidate D),
///         which names it the protocol interface with selector
///         `0x1e0cf379`. That selector was re-derived locally from the
///         tuple expansion below and matches exactly:
///         `cast sig "willPay((uint256,address,uint64,uint64,uint256,
///         uint256,(address,uint256,bytes)[],bytes))"` -> `0x1e0cf379`.
///         No primary Pharos source for `willPay` is in this repo, and
///         older repo docs that call "willPay" GasPass-only terminology
///         predate that research. This interface is therefore
///         ABI-compatible *with the documented-in-repo shape*; it is NOT
///         a claim that Pharos has published or endorsed this interface,
///         and registration/funding remain organizer-gated (see
///         `docs/NATIVE_WILLPAY_ADAPTER.md`).
///      3. `checkPayment` is the ChallengeSponsor preview shape:
///         `checkPayment(PaymentContext) -> (uint8 decision,
///         uint256 reserveWei, uint256 remainingWei)`. Decision codes
///         0 Approved / 8 GasLimitTooHigh / 9 InsufficientBudget are the
///         only codes observed live; every other code an implementation
///         returns is a local extension and must be labelled as such.
///      4. Mutability assumption: `willPay` is state-changing (it
///         consumes the reserve upfront, mirroring the observed native
///         semantics where the reserve is kept even if the target call
///         reverts), while `checkPayment` is a pure preview (`view`).
///         If the protocol instead expects a view-only `willPay`, this
///         assumption must be corrected with the organizers before any
///         registration — it is not verified live.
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
/// @notice Read-only SponsorRegistry views evidenced in-repo.
/// @dev Only the views actually called by
///      `evidence/challenge-sponsor/scripts/step0-readonly.mjs` against
///      SponsorRegistry `0x6971878d08a820dcd2ac83a879752788ade4f6c5` are
///      declared here. No registration, deposit, or withdrawal function
///      is declared, because none is documented in this repo — inventing
///      one would fabricate a protocol ABI. Organizer confirmation of
///      the registration/funding ABI is a hard gate before any live use.
interface ISponsorRegistryView {
    function lockedBalanceOf(address payer) external view returns (uint256);
    function maxGasPriceOf(address payer) external view returns (uint256);
    function withdrawalOf(address payer) external view returns (uint256, uint256);
    function getWithdrawDelayBlocks() external view returns (uint256);
}
