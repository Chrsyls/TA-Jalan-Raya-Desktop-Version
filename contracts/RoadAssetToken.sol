// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC721/ERC721.sol";

contract RoadAssetToken is ERC721, Ownable {
    uint256 private nextTokenId = 1;
    mapping(string => uint256) private tokenIdBySegment;

    event SegmentTokenized(string segmentId, uint256 indexed tokenId, address indexed owner);

    constructor() ERC721("Road Twin Road Segment", "RTRS") Ownable(msg.sender) {}

    function tokenizeSegment(string calldata segmentId) external onlyOwner returns (uint256 tokenId) {
        require(bytes(segmentId).length > 0, "Segment ID is required");
        require(tokenIdBySegment[segmentId] == 0, "Segment already tokenized");

        tokenId = nextTokenId++;
        tokenIdBySegment[segmentId] = tokenId;
        _safeMint(msg.sender, tokenId);

        emit SegmentTokenized(segmentId, tokenId, msg.sender);
    }

    function tokenOfSegment(string calldata segmentId) external view returns (uint256) {
        return tokenIdBySegment[segmentId];
    }
}
