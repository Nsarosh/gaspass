// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockPaymaster - test double for the GasPass detector (8.5.25 S1)
/// @notice Implements ONLY the read interface the detector uses, plus
///         setters so tests can drive every classification and every
///         failure mode. It holds no funds, has no owner-only writes
///         that matter, and cannot be confused with the real paymaster:
///         it has no validateUserOp / postOp / funding ledger.
///         The `shortObservedOverride` lets a test DECOUPLE
///         shortObserved() from expectedDeposit() - getDeposit(), which
///         the real paymaster can never do - that decoupling is exactly
///         what the detector's independent-recomputation check must
///         catch (INCONSISTENT -> UNKNOWN).
contract MockPaymaster {
    int256 public expectedDeposit;
    uint256 public liveDeposit;
    int256 public shortObservedOverride;
    bool public useShortObservedOverride;
    uint256 public FUNDING_DELTA = 0.001 ether;
    uint256 public FUNDING_HALT_BOUND = 0.06 ether;
    bytes32 public boundPolicyId;
    bool public paused;
    address public defender;
    address public streamController;
    address public entryPoint;
    address public registry;

    event StreamPausedFallbackToBase(bytes32 indexed streamId, uint256 amount);
    event StreamStipendExhaustionFallbackToBase(bytes32 indexed streamId, uint256 amount);
    event StreamDebitUnverifiedFallbackToBase(bytes32 indexed streamId, uint256 amount);
    event SpendSettled(
        bytes32 indexed policyId,
        address indexed user,
        bytes32 indexed userOpHash,
        uint8 mode,
        uint256 actualGasCost,
        uint256 streamPortion,
        uint256 basePortion,
        uint256 postOpGasReserveCost
    );

    constructor(address _entryPoint, address _defender) {
        entryPoint = _entryPoint;
        defender = _defender;
        // Point at this contract so both hold code: since 8.5.81 the
        // detector code-checks registry and non-zero streamController
        // (adversarial Finding 8) and rejects codeless pointers.
        streamController = address(this);
        registry = address(this);
        boundPolicyId = bytes32(uint256(0xB0B));
    }

    function getDeposit() public view returns (uint256) {
        return liveDeposit;
    }

    function shortObserved() public view returns (int256) {
        if (useShortObservedOverride) return shortObservedOverride;
        return expectedDeposit - int256(liveDeposit);
    }

    function setLedger(int256 _expected, uint256 _live) external {
        expectedDeposit = _expected;
        liveDeposit = _live;
    }

    function setShortObservedOverride(int256 _short) external {
        shortObservedOverride = _short;
        useShortObservedOverride = true;
    }

    function clearShortObservedOverride() external {
        useShortObservedOverride = false;
    }

    function setPaused(bool _paused) external {
        paused = _paused;
    }

    function setBoundPolicyId(bytes32 _policyId) external {
        boundPolicyId = _policyId;
    }

    function setDefender(address _defender) external {
        defender = _defender;
    }

    function emitPausedFallback(bytes32 streamId, uint256 amount) external {
        emit StreamPausedFallbackToBase(streamId, amount);
    }

    function emitExhaustionFallback(bytes32 streamId, uint256 amount) external {
        emit StreamStipendExhaustionFallbackToBase(streamId, amount);
    }

    function emitUnverifiedFallback(bytes32 streamId, uint256 amount) external {
        emit StreamDebitUnverifiedFallbackToBase(streamId, amount);
    }

    function emitSpendSettled(
        bytes32 policyId,
        address user,
        bytes32 userOpHash,
        uint8 mode,
        uint256 actualGasCost,
        uint256 streamPortion,
        uint256 basePortion,
        uint256 postOpGasReserveCost
    ) external {
        emit SpendSettled(
            policyId, user, userOpHash, mode, actualGasCost, streamPortion, basePortion, postOpGasReserveCost
        );
    }
}

/// @title MockDefender - test double for spendRateWindow() reads
contract MockDefender {
    uint256 public spendRateWindow;

    constructor(uint256 _window) {
        spendRateWindow = _window;
    }

    function setWindow(uint256 _window) external {
        spendRateWindow = _window;
    }
}

/// @title MockCode - an address with code and nothing else (EntryPoint stand-in)
contract MockCode {}

/// @title MockMalformed - returns garbage from every call, to prove the
///         detector fails closed on malformed responses instead of
///         decoding a zero. The fallback returns 4 garbage bytes, so an
///         eth_call "succeeds" but the 32-byte decode must reject it.
contract MockMalformed {
    fallback() external payable {
        assembly {
            mstore(0, 0xdeadbeef)
            return(28, 4)
        }
    }
}
