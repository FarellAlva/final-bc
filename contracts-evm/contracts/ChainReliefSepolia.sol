// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/access/Ownable.sol";

/// @title ChainRelief on Sepolia
/// @notice Accepts SepoliaETH donations for ChainRelief campaigns and stores anchors of the
///         PBFT ledger. The ChainRelief gateway reads both events and records them in the ledger.
///         There is deliberately no withdraw: payouts stay on Solana under the 5-of-7 vote.
contract ChainReliefSepolia is Ownable {
    event Donated(uint64 indexed campaignId, address indexed donor, uint256 amount, bytes32 noteHash);
    event Anchored(uint64 height, bytes32 blockHash, address indexed anchoredBy);

    error ZeroAmount();
    error HeightNotIncreasing(uint64 last);

    uint64 public lastHeight;
    bytes32 public lastBlockHash;
    uint64 public lastAnchoredAt;

    constructor() Ownable(msg.sender) {}

    /// @param noteHash SHA-256 of the donor alias, so no name is stored on chain.
    function donate(uint64 campaignId, bytes32 noteHash) external payable {
        if (msg.value == 0) revert ZeroAmount();
        emit Donated(campaignId, msg.sender, msg.value, noteHash);
    }

    /// @notice Stores the quorum ledger's block hash at `height`. Heights must increase.
    function anchor(uint64 height, bytes32 blockHash) external onlyOwner {
        if (lastAnchoredAt != 0 && height <= lastHeight) revert HeightNotIncreasing(lastHeight);
        lastHeight = height;
        lastBlockHash = blockHash;
        lastAnchoredAt = uint64(block.timestamp);
        emit Anchored(height, blockHash, msg.sender);
    }

    function latestAnchor() external view returns (uint64 height, bytes32 blockHash, uint64 timestamp) {
        return (lastHeight, lastBlockHash, lastAnchoredAt);
    }
}
