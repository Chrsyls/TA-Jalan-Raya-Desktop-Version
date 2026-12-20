const RoadAssetToken = artifacts.require("RoadAssetToken");

module.exports = async function (deployer) {
  const networkId = String(await web3.eth.net.getId());
  const existing = RoadAssetToken.networks[networkId];

  if (existing && existing.address && (await web3.eth.getCode(existing.address)) !== "0x") {
    return;
  }

  return deployer.deploy(RoadAssetToken);
};
