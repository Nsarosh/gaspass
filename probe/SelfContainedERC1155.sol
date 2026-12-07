// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SelfContainedERC1155
/// @notice Minimal, dependency-free ERC-1155 implementation that compiles under
///         `evm_version = "paris"` (zero PUSH0, zero MCOPY, zero Cancun-only
///         opcodes). Fallback candidate if OpenZeppelin v5.7.0 ERC-1155 cannot
///         be used on Atlantic (see ERC1155_COMPATIBILITY_REPORT.md §5).
/// @dev SCOPE: this is a PROBE / fallback candidate, NOT a production contract.
///      It implements the ERC-1155 core faithfully (balances, approvals,
///      safe transfers with the ERC1155Receiver acceptance check, batch
///      operations, ERC-165) and NOTHING else: no access control, no pausing,
///      no expiry, no soulbound flag — those are GasPassNFT-layer concerns
///      that would be re-added on top if this fallback were ever adopted.
///      Anyone can mint/burn here by design (probe only).
///
///      Functions intentionally kept minimal so the Paris build stays
///      auditable by eye: no libraries, no assembly, no inline Yul.
interface IERC1155ReceiverMinimal {
    function onERC1155Received(address operator, address from, uint256 id, uint256 value, bytes calldata data)
        external
        returns (bytes4);

    function onERC1155BatchReceived(
        address operator,
        address from,
        uint256[] calldata ids,
        uint256[] calldata values,
        bytes calldata data
    ) external returns (bytes4);
}

contract SelfContainedERC1155 {
    // ------------------------------------------------------------------------
    // Events (ERC-1155 standard)
    // ------------------------------------------------------------------------
    event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value);
    event TransferBatch(
        address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values
    );
    event ApprovalForAll(address indexed account, address indexed operator, bool approved);
    event URI(string value, uint256 indexed id);

    // ------------------------------------------------------------------------
    // Errors (subset of the OZ ERC-1155 error set, same selectors where named)
    // ------------------------------------------------------------------------
    error ERC1155InvalidReceiver(address receiver);
    error ERC1155InvalidSender(address sender);
    error ERC1155MissingApprovalForAll(address operator, address owner);
    error ERC1155InsufficientBalance(address sender, uint256 balance, uint256 needed, uint256 tokenId);
    error ERC1155InvalidArrayLength(uint256 idsLength, uint256 valuesLength);

    // ------------------------------------------------------------------------
    // State
    // ------------------------------------------------------------------------
    mapping(uint256 => mapping(address => uint256)) private _balances;
    mapping(address => mapping(address => bool)) private _operatorApprovals;

    string private _uri;

    constructor(string memory uri_) {
        _uri = uri_;
    }

    // ------------------------------------------------------------------------
    // Reads
    // ------------------------------------------------------------------------
    function uri(uint256) public view returns (string memory) {
        return _uri;
    }

    function balanceOf(address account, uint256 id) public view returns (uint256) {
        return _balances[id][account];
    }

    function balanceOfBatch(address[] calldata accounts, uint256[] calldata ids)
        public
        view
        returns (uint256[] memory)
    {
        if (accounts.length != ids.length) revert ERC1155InvalidArrayLength(ids.length, accounts.length);
        uint256[] memory batchBalances = new uint256[](accounts.length);
        for (uint256 i = 0; i < accounts.length; i++) {
            batchBalances[i] = balanceOf(accounts[i], ids[i]);
        }
        return batchBalances;
    }

    function isApprovedForAll(address account, address operator) public view returns (bool) {
        return _operatorApprovals[account][operator];
    }

    function supportsInterface(bytes4 interfaceId) public pure returns (bool) {
        // 0x01ffc9a7 = ERC-165; 0xd9b67a26 = ERC-1155.
        return interfaceId == 0x01ffc9a7 || interfaceId == 0xd9b67a26;
    }

    // ------------------------------------------------------------------------
    // Approvals
    // ------------------------------------------------------------------------
    function setApprovalForAll(address operator, bool approved) public {
        _operatorApprovals[msg.sender][operator] = approved;
        emit ApprovalForAll(msg.sender, operator, approved);
    }

    // ------------------------------------------------------------------------
    // Mint / burn (probe-open: anyone may call)
    // ------------------------------------------------------------------------
    function mint(address to, uint256 id, uint256 amount) external {
        _update(address(0), to, _asSingletonArray(id), _asSingletonArray(amount));
    }

    function mintBatch(address to, uint256[] calldata ids, uint256[] calldata amounts) external {
        _update(address(0), to, ids, amounts);
    }

    function burn(address from, uint256 id, uint256 amount) external {
        _update(from, address(0), _asSingletonArray(id), _asSingletonArray(amount));
    }

    // ------------------------------------------------------------------------
    // Transfers
    // ------------------------------------------------------------------------
    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata data) public {
        if (to == address(0)) revert ERC1155InvalidReceiver(address(0));
        if (from != msg.sender && !isApprovedForAll(from, msg.sender)) {
            revert ERC1155MissingApprovalForAll(msg.sender, from);
        }
        _update(from, to, _asSingletonArray(id), _asSingletonArray(amount));
        // Acceptance check, per the standard (only when `to` is a contract).
        if (to.code.length > 0) {
            bytes4 response =
                IERC1155ReceiverMinimal(to).onERC1155Received(msg.sender, from, id, amount, data);
            if (response != IERC1155ReceiverMinimal.onERC1155Received.selector) {
                revert ERC1155InvalidReceiver(to);
            }
        }
    }

    function safeBatchTransferFrom(
        address from,
        address to,
        uint256[] calldata ids,
        uint256[] calldata amounts,
        bytes calldata data
    ) public {
        if (to == address(0)) revert ERC1155InvalidReceiver(address(0));
        if (from != msg.sender && !isApprovedForAll(from, msg.sender)) {
            revert ERC1155MissingApprovalForAll(msg.sender, from);
        }
        _update(from, to, ids, amounts);
        if (to.code.length > 0) {
            bytes4 response =
                IERC1155ReceiverMinimal(to).onERC1155BatchReceived(msg.sender, from, ids, amounts, data);
            if (response != IERC1155ReceiverMinimal.onERC1155BatchReceived.selector) {
                revert ERC1155InvalidReceiver(to);
            }
        }
    }

    // ------------------------------------------------------------------------
    // Internal
    // ------------------------------------------------------------------------
    function _update(address from, address to, uint256[] memory ids, uint256[] memory values) internal {
        if (ids.length != values.length) revert ERC1155InvalidArrayLength(ids.length, values.length);
        address operator = msg.sender;
        for (uint256 i = 0; i < ids.length; i++) {
            uint256 id = ids[i];
            uint256 value = values[i];
            if (from == address(0)) {
                // Mint.
                _balances[id][to] += value;
            } else if (to == address(0)) {
                // Burn.
                uint256 fromBalance = _balances[id][from];
                if (fromBalance < value) {
                    revert ERC1155InsufficientBalance(from, fromBalance, value, id);
                }
                unchecked {
                    _balances[id][from] = fromBalance - value;
                }
            } else {
                // Transfer.
                uint256 fromBalance = _balances[id][from];
                if (fromBalance < value) {
                    revert ERC1155InsufficientBalance(from, fromBalance, value, id);
                }
                unchecked {
                    _balances[id][from] = fromBalance - value;
                    _balances[id][to] += value;
                }
            }
        }
        if (ids.length == 1) {
            emit TransferSingle(operator, from, to, ids[0], values[0]);
        } else {
            emit TransferBatch(operator, from, to, ids, values);
        }
    }

    function _asSingletonArray(uint256 element) internal pure returns (uint256[] memory) {
        uint256[] memory array = new uint256[](1);
        array[0] = element;
        return array;
    }
}
