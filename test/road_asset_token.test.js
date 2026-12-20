const RoadAssetToken = artifacts.require("RoadAssetToken");

async function expectRevert(promise, reason) {
  let error;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  assert.isDefined(error, "Expected transaction to revert");
  if (reason) assert.include(error.message, reason);
}

contract("RoadAssetToken", accounts => {
  let token;

  beforeEach(async () => {
    token = await RoadAssetToken.new({ from: accounts[0] });
  });

  it("mints one token for a segment ID and records its owner", async () => {
    const receipt = await token.tokenizeSegment("S-0001", { from: accounts[0] });

    assert.equal((await token.tokenOfSegment("S-0001")).toString(), "1");
    assert.equal(await token.ownerOf(1), accounts[0]);
    assert.equal(receipt.logs.find(log => log.event === "SegmentTokenized").args.segmentId, "S-0001");
  });

  it("rejects duplicate segment IDs", async () => {
    await token.tokenizeSegment("S-0001", { from: accounts[0] });
    await expectRevert(
      token.tokenizeSegment("S-0001", { from: accounts[0] }),
      "Segment already tokenized"
    );
  });

  it("allows only the contract owner to tokenize a segment", async () => {
    await expectRevert(token.tokenizeSegment("S-0002", { from: accounts[1] }), "revert");
  });
});
