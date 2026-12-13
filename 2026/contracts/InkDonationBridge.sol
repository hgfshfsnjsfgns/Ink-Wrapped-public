// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

interface ISpokePool {
    function depositV3(
        address depositor,
        address recipient,
        address inputToken,
        address outputToken,
        uint256 inputAmount,
        uint256 outputAmount,
        uint256 destinationChainId,
        address exclusiveRelayer,
        uint32 quoteTimestamp,
        uint32 fillDeadline,
        uint32 exclusivityParameter,
        bytes calldata message
    ) external payable;
}

interface IWETH {
    function withdraw(uint256 amount) external;
    function balanceOf(address account) external view returns (uint256);
}

/// @title Ink Donation Bridge
/// @notice Holds the Ink Wrapped mint fees and sends all of them to St. Jude Children's Research Hospital,
/// from Ink to Ethereum, through the Across bridge. It has no owner, no withdraw function and no setting.
/// A payment that brings the balance to SEND_AT starts a transfer on its own, and anyone can start one sooner.
/// This contract is not made, run or endorsed by St. Jude.
/// @dev It deliberately has no ERC-1271 signature check, so nobody can sign an Across deposit update that
/// changes the recipient. Unfilled deposits come back here, as ETH or WETH, and leave with the next transfer.
contract InkDonationBridge {
    error NothingToSend();
    error FeeOutOfBounds();
    error OnlySelf();
    error NeedsGas();

    event Sent(uint256 amountWei, uint256 outputWei);
    event AutoSendFailed(uint256 balanceWei);

    /// @notice St. Jude's Ethereum address, as published on https://www.stjude.org/donate/crypto.html
    /// and held by the ENS name nft.stjude.eth.
    address public constant ST_JUDE = 0x92EE2370b56DC32794A6CD72585dC01d4288D314;
    /// @notice Ethereum mainnet, the network where St. Jude uses that address.
    uint256 public constant ETHEREUM = 1;

    /// @notice A payment that brings the balance to this amount sends everything.
    uint256 public constant SEND_AT = 0.02 ether;
    /// @notice Below this, the fee would not pay for a delivery on Ethereum.
    uint256 public constant MIN_SEND = 0.01 ether;
    /// @notice What the Across relayer keeps for the delivery: 0.25%.
    uint256 public constant FEE_BPS = 25;
    /// @notice The most a caller may offer when Ethereum is busy: 1%.
    uint256 public constant MAX_FEE_BPS = 100;

    /// @notice The Across contract on Ink, and the wrapped ETH of both networks.
    ISpokePool public constant ACROSS = ISpokePool(0xeF684C38F94F48775959ECf2012D7E864ffb9dd4);
    IWETH public constant INK_WETH = IWETH(0x4200000000000000000000000000000000000006);
    address public constant ETHEREUM_WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;

    /// @dev Gas a payment must leave for the transfer it starts.
    uint256 private constant SEND_GAS = 300_000;
    /// @dev A delivery not made in this time is cancelled, and Across returns the money here.
    uint32 private constant DELIVERY_TIME = 6 hours;

    /// @notice Everything sent so far, counting again a transfer that came back.
    uint256 public sentWei;

    receive() external payable {
        // Money coming back from Across waits for the next transfer.
        if (msg.sender == address(INK_WETH) || msg.sender == address(ACROSS)) return;
        if (address(this).balance < SEND_AT) return;
        // Wallets estimate the lowest gas that does not revert. Without this check, that would be just enough
        // for the transfer to fail and be caught, so a payment that reaches SEND_AT would never send.
        if (gasleft() < SEND_GAS) revert NeedsGas();
        // A transfer that fails for another reason never blocks a mint: the money waits for the next one.
        try this.sendFromSelf() {} catch { emit AutoSendFailed(address(this).balance); }
    }

    /// @notice Sends everything to St. Jude now. Anyone can call it.
    function flush() external {
        _send(FEE_BPS);
    }

    /// @notice Same, with a higher relayer fee for when Ethereum is busy. Anyone can call it.
    function flushWithFee(uint256 feeBps) external {
        // A fee too low would never be delivered, and would hold the money until it came back.
        if (feeBps < FEE_BPS || feeBps > MAX_FEE_BPS) revert FeeOutOfBounds();
        _send(feeBps);
    }

    /// @dev Lets `receive` catch a failed transfer.
    function sendFromSelf() external {
        if (msg.sender != address(this)) revert OnlySelf();
        _send(FEE_BPS);
    }

    function _send(uint256 feeBps) private {
        uint256 wrapped = INK_WETH.balanceOf(address(this));
        if (wrapped != 0) INK_WETH.withdraw(wrapped);
        uint256 amount = address(this).balance;
        if (amount < MIN_SEND) revert NothingToSend();
        uint256 delivered = amount * (10_000 - feeBps) / 10_000;

        sentWei += amount;
        emit Sent(amount, delivered);
        ACROSS.depositV3{value: amount}(
            address(this), // gets it back if undelivered
            ST_JUDE, // receives the money
            address(INK_WETH),
            ETHEREUM_WETH, // St. Jude receives it as ETH
            amount, // all this contract holds
            delivered, // what St. Jude gets, to the wei
            ETHEREUM,
            address(0), // any relayer can deliver
            uint32(block.timestamp),
            uint32(block.timestamp) + DELIVERY_TIME,
            0,
            ""
        );
    }
}
