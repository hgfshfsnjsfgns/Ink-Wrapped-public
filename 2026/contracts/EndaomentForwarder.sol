// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

interface IERC20Min {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

interface IWETHMin {
    function withdraw(uint256 amount) external;
    function balanceOf(address account) external view returns (uint256);
}

/// @dev Endaoment Entity (Org or Fund). Its base token is USDC.
interface IEndaomentEntity {
    function baseToken() external view returns (address);
    function reconcileBalance() external;
}

interface IPriceFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

/// @dev Uniswap SwapRouter02. It wraps the ETH it receives when the input token is WETH.
interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }
    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

/// @title Endaoment Forwarder
/// @notice Gives everything it receives to one nonprofit on Endaoment: ETH is swapped to USDC on Uniswap, at no
/// worse than 2% under the Chainlink price, then the USDC goes to the nonprofit's Endaoment contract and is
/// credited to it. It has no owner and every address is fixed at deployment: the funds can only go to that nonprofit.
/// @dev Across calls `handleV3AcrossMessage` when a transfer from the Ink Donation Bridge lands. If the donation
/// fails then (a stale price, a thin pool), the funds stay here and anyone can call `donate` later.
contract EndaomentForwarder {
    error InvalidSetup();
    error OnlySpokePool();
    error StalePrice();
    error NothingToDonate();
    error Busy();

    event Donated(uint256 ethInWei, uint256 usdcOut);
    event DonationDeferred();

    uint24 public constant POOL_FEE = 500;
    uint256 public constant MAX_SLIPPAGE_BPS = 200;
    uint256 public constant MAX_PRICE_AGE = 1 hours;

    /// @notice The nonprofit's Endaoment contract.
    address public immutable entity;
    IERC20Min public immutable usdc;
    IWETHMin public immutable weth;
    ISwapRouter02 public immutable router;
    IPriceFeed public immutable ethUsd;
    address public immutable spokePool;

    /// @notice Totals given so far.
    uint256 public swappedWei;
    uint256 public donatedUsdc;
    bool private busy;

    constructor(address org, IWETHMin wrapped, ISwapRouter02 swapRouter, IPriceFeed feed, address pool) {
        if (org == address(0) || pool == address(0) || feed.decimals() != 8) revert InvalidSetup();
        entity = org;
        usdc = IERC20Min(IEndaomentEntity(org).baseToken());
        weth = wrapped;
        router = swapRouter;
        ethUsd = feed;
        spokePool = pool;
    }

    receive() external payable {}

    /// @notice Across hands over the bridged WETH, then calls this.
    function handleV3AcrossMessage(address, uint256, address, bytes calldata) external {
        if (msg.sender != spokePool) revert OnlySpokePool();
        // The transfer always lands. If the donation cannot happen now, the funds wait here.
        try this.donate() {} catch { emit DonationDeferred(); }
    }

    /// @notice Gives everything held here to the nonprofit. Anyone can call it.
    function donate() external returns (uint256 usdcOut) {
        if (busy) revert Busy();
        busy = true;
        uint256 wrapped = weth.balanceOf(address(this));
        if (wrapped != 0) weth.withdraw(wrapped);
        uint256 amount = address(this).balance;
        if (amount != 0) {
            (, int256 answer,, uint256 updatedAt,) = ethUsd.latestRoundData();
            if (answer <= 0 || updatedAt + MAX_PRICE_AGE < block.timestamp) revert StalePrice();
            // 18 decimals of ETH times 8 of the price gives 26; USDC has 6.
            uint256 floor = amount * uint256(answer) / 1e20 * (10_000 - MAX_SLIPPAGE_BPS) / 10_000;
            router.exactInputSingle{value: amount}(ISwapRouter02.ExactInputSingleParams({
                tokenIn: address(weth), tokenOut: address(usdc), fee: POOL_FEE, recipient: address(this),
                amountIn: amount, amountOutMinimum: floor, sqrtPriceLimitX96: 0
            }));
            swappedWei += amount;
        }
        usdcOut = usdc.balanceOf(address(this));
        if (usdcOut == 0) revert NothingToDonate();
        donatedUsdc += usdcOut;
        if (!usdc.transfer(entity, usdcOut)) revert NothingToDonate();
        // Credits the USDC to the nonprofit, minus Endaoment's fee.
        IEndaomentEntity(entity).reconcileBalance();
        emit Donated(amount, usdcOut);
        busy = false;
    }
}
