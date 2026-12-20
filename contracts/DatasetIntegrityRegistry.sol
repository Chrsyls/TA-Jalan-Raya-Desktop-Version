// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";

interface IRoadAssetToken {
    function ownerOf(uint256 tokenId) external view returns (address);
}

contract DatasetIntegrityRegistry is Ownable {
    uint256 public constant SCHEMA_VERSION = 2;
    IRoadAssetToken public immutable roadAssetToken;
    mapping(uint256 => uint256) public batchCount;
    mapping(uint256 => mapping(uint256 => bytes32)) public datasetHashes;

    event DatasetHashRecorded(
        uint256 indexed tokenId,
        uint256 indexed batchId,
        bytes32 datasetHash,
        address indexed recorder
    );

    constructor(address roadAssetTokenAddress) Ownable(msg.sender) {
        require(roadAssetTokenAddress != address(0), "Road asset contract is required");
        roadAssetToken = IRoadAssetToken(roadAssetTokenAddress);
    }

    function recordDatasetHash(uint256 tokenId, bytes32 datasetHash)
        external
        onlyOwner
        returns (uint256 batchId)
    {
        return _recordDatasetHash(tokenId, datasetHash);
    }

    function recordDatasetHashes(uint256[] calldata tokenIds, bytes32[] calldata hashes)
        external
        onlyOwner
    {
        require(tokenIds.length > 0, "Dataset hashes are required");
        require(tokenIds.length == hashes.length, "Token and hash counts differ");

        for (uint256 i = 0; i < tokenIds.length; i++) {
            _recordDatasetHash(tokenIds[i], hashes[i]);
        }
    }

    function _recordDatasetHash(uint256 tokenId, bytes32 datasetHash)
        private
        returns (uint256 batchId)
    {
        roadAssetToken.ownerOf(tokenId);
        require(datasetHash != bytes32(0), "Dataset hash is required");

        batchId = ++batchCount[tokenId];
        datasetHashes[tokenId][batchId] = datasetHash;

        emit DatasetHashRecorded(tokenId, batchId, datasetHash, msg.sender);
    }

    function verifyDatasetHash(uint256 tokenId, uint256 batchId, bytes32 candidateHash)
        external
        view
        returns (bool)
    {
        return candidateHash != bytes32(0) && datasetHashes[tokenId][batchId] == candidateHash;
    }
}
