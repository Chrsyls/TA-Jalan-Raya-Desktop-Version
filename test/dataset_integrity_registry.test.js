const DatasetIntegrityRegistry = artifacts.require("DatasetIntegrityRegistry");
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

contract("DatasetIntegrityRegistry", accounts => {
  let asset;
  let registry;
  const fileHash = `0x${"a".repeat(64)}`;

  beforeEach(async () => {
    asset = await RoadAssetToken.new({ from: accounts[0] });
    await asset.tokenizeSegment("S-0001", { from: accounts[0] });
    registry = await DatasetIntegrityRegistry.new(asset.address, { from: accounts[0] });
  });

  it("records and verifies a dataset hash for a tokenized segment", async () => {
    const receipt = await registry.recordDatasetHash(1, fileHash, { from: accounts[0] });

    assert.equal((await registry.batchCount(1)).toString(), "1");
    assert.equal(await registry.datasetHashes(1, 1), fileHash);
    assert.equal(await registry.verifyDatasetHash(1, 1, fileHash), true);
    assert.equal(await registry.verifyDatasetHash(1, 1, `0x${"b".repeat(64)}`), false);
    assert.equal(receipt.logs.find(log => log.event === "DatasetHashRecorded").args.batchId.toString(), "1");
  });

  it("records hashes for multiple segment assets in one transaction", async () => {
    await asset.tokenizeSegment("S-0002", { from: accounts[0] });
    const secondHash = `0x${"b".repeat(64)}`;

    const receipt = await registry.recordDatasetHashes([1, 2], [fileHash, secondHash], { from: accounts[0] });

    assert.equal(receipt.logs.filter(log => log.event === "DatasetHashRecorded").length, 2);
    assert.equal(await registry.verifyDatasetHash(1, 1, fileHash), true);
    assert.equal(await registry.verifyDatasetHash(2, 1, secondHash), true);
  });

  it("reverts the whole batch when one token is invalid", async () => {
    await asset.tokenizeSegment("S-0002", { from: accounts[0] });

    await expectRevert(
      registry.recordDatasetHashes([1, 999], [fileHash, fileHash], { from: accounts[0] }),
      "revert"
    );
    assert.equal((await registry.batchCount(1)).toString(), "0");
  });

  it("rejects hashes for unknown assets and empty hashes", async () => {
    await expectRevert(registry.recordDatasetHash(999, fileHash, { from: accounts[0] }), "revert");
    await expectRevert(registry.recordDatasetHash(1, `0x${"0".repeat(64)}`, { from: accounts[0] }), "Dataset hash is required");
  });

  it("allows only the registry owner to record a hash", async () => {
    await expectRevert(registry.recordDatasetHash(1, fileHash, { from: accounts[1] }), "revert");
  });
});
