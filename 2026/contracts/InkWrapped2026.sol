// SPDX-License-Identifier: MIT
pragma solidity 0.8.35;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title Ink Wrapped 2026
/// @notice Each mint sends its whole payment to the donation wallet, in the same transaction.
/// The donation wallet is fixed at deployment: the InkDonationBridge, which carries every payment to
/// St. Jude Children's Research Hospital on its own. The owner can hand over in two steps and replace or remove the attestor,
/// which opens or closes the mint. Nobody can change the price, the donation wallet, a minted token or its metadata.
contract InkWrapped2026 is ERC721, Ownable2Step {
    /// @dev Everything one wallet gave for one recap. Its NFTs all show the same card.
    struct Gift {
        bytes32 snapshot;
        address minter;
        uint96 count;
        uint256 firstTokenId;
        uint256 paidWei;
        string cid;
    }

    error InvalidSnapshot();
    error InvalidAttestation();
    error InvalidQuantity();
    error PriceNotMet();
    error PaymentFailed();
    error DonationWalletRequired();
    error OwnerRequired();

    /// @notice One payment, for `quantity` NFTs numbered from `firstTokenId`.
    event DonationPaid(uint256 indexed firstTokenId, uint256 quantity, address indexed minter, address indexed wallet, uint256 amountWei);
    event AttestorChanged(address indexed attestor);

    /// @notice The least a mint gives for each NFT. Anyone can give more.
    uint256 public constant PRICE = 0.001 ether;
    /// @notice The most NFTs one payment can mint. Each costs about 47,300 gas: 300 stay under the 16.7 million
    /// gas an Ink transaction may use. The gift itself has no limit.
    uint256 public constant MAX_PER_MINT = 300;
    /// @notice Where every payment goes. It cannot be changed.
    /// Kept in storage rather than immutable so the runtime code, and its published hash, is the same
    /// for every deployment. Nothing ever writes it again.
    address payable public donationWallet;

    bytes32 private constant DOMAIN_TYPE = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant NAME_HASH = keccak256("Ink Wrapped 2026");
    bytes32 private constant VERSION_HASH = keccak256("1");
    bytes32 private constant MINT_TYPE = keccak256("MintApproval(address minter,bytes32 snapshotId,string cid)");

    /// @notice Key that confirms a recap belongs to its wallet. The zero address closes the mint.
    address public attestor;
    uint256 public totalSupply;
    uint256 public raisedWei;
    string public contractURI;
    mapping(bytes32 key => Gift gift) private gifts;
    mapping(uint256 tokenId => bytes32 key) private giftKey;

    /// @param collectionURI Collection metadata, ERC-7572.
    constructor(address payable donation, address admin, address issuer, string memory collectionURI)
        ERC721("Ink Wrapped 2026", "INKW26") Ownable(admin)
    {
        if (donation == address(0)) revert DonationWalletRequired();
        if (issuer == address(0)) revert InvalidAttestation();
        donationWallet = donation;
        attestor = issuer;
        contractURI = collectionURI;
        emit AttestorChanged(issuer);
    }

    /// @notice Mints 1 to 300 NFTs of a recap. The same wallet can come back and mint more.
    /// @param cid IPFS identifier of the token metadata, covered by the attestation. The first mint of a recap
    /// settles it: later mints show the same card, whatever they pass.
    function mint(bytes32 snapshot, uint256 quantity, string calldata cid, bytes calldata attestation) external payable returns (uint256 firstTokenId) {
        if (quantity == 0 || quantity > MAX_PER_MINT) revert InvalidQuantity();
        if (msg.value < PRICE * quantity) revert PriceNotMet();
        if (snapshot == bytes32(0)) revert InvalidSnapshot();
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPE, NAME_HASH, VERSION_HASH, block.chainid, address(this)));
        bytes32 approval = keccak256(abi.encode(MINT_TYPE, msg.sender, snapshot, keccak256(bytes(cid))));
        if (ECDSA.recoverCalldata(MessageHashUtils.toTypedDataHash(domain, approval), attestation) != attestor) {
            revert InvalidAttestation();
        }

        firstTokenId = totalSupply + 1;
        totalSupply += quantity;
        raisedWei += msg.value;
        bytes32 key = keccak256(abi.encode(msg.sender, snapshot));
        Gift storage gift = gifts[key];
        if (gift.count == 0) {
            gift.snapshot = snapshot;
            gift.minter = msg.sender;
            gift.firstTokenId = firstTokenId;
            gift.cid = cid;
        }
        gift.count += uint96(quantity);
        gift.paidWei += msg.value;
        for (uint256 i = 0; i < quantity; i++) {
            giftKey[firstTokenId + i] = key;
            _mint(msg.sender, firstTokenId + i);
        }

        // Everything is recorded before the only external call.
        address wallet = donationWallet;
        emit DonationPaid(firstTokenId, quantity, msg.sender, wallet, msg.value);
        (bool paid,) = wallet.call{value: msg.value}("");
        if (!paid) revert PaymentFailed();
    }

    /// @notice What a wallet minted and gave for a recap, all its mints together. Zeros when there is none.
    function giftOf(address minter, bytes32 snapshot) external view returns (uint256 firstTokenId, uint256 count, uint256 paidWei) {
        Gift storage gift = gifts[keccak256(abi.encode(minter, snapshot))];
        return (gift.firstTokenId, gift.count, gift.paidWei);
    }

    function recapOf(uint256 tokenId) external view returns (bytes32 snapshot, address minter) {
        Gift storage gift = gifts[giftKey[tokenId]];
        return (gift.snapshot, gift.minter);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat("ipfs://", gifts[giftKey[tokenId]].cid);
    }

    function setAttestor(address issuer) external onlyOwner {
        attestor = issuer;
        emit AttestorChanged(issuer);
    }

    /// @dev Someone must always be able to close the mint.
    function renounceOwnership() public pure override {
        revert OwnerRequired();
    }
}
