const DatasetIntegrityRegistry = artifacts.require("DatasetIntegrityRegistry");
const RoadAssetToken = artifacts.require("RoadAssetToken");

module.exports = async function (deployer) {
  const networkId = String(await web3.eth.net.getId());
  const assetDeployment = RoadAssetToken.networks[networkId];

  if (!assetDeployment || !assetDeployment.address ||
      (await web3.eth.getCode(assetDeployment.address)) === "0x") {
    throw new Error("RoadAssetToken must be deployed before DatasetIntegrityRegistry");
  }

  const registryDeployment = DatasetIntegrityRegistry.networks[networkId];
  if (registryDeployment && registryDeployment.address &&
      (await web3.eth.getCode(registryDeployment.address)) !== "0x") {
    const registry = await DatasetIntegrityRegistry.at(registryDeployment.address);
    const linkedAsset = await registry.roadAssetToken();
    let schemaVersion = "0";
    try {
      schemaVersion = (await registry.SCHEMA_VERSION()).toString();
    } catch (error) {
      if (!String(error.message).toLowerCase().includes("revert")) throw error;
    }
    if (linkedAsset.toLowerCase() === assetDeployment.address.toLowerCase() && schemaVersion === "2") {
      return;
    }
  }

  return deployer.deploy(DatasetIntegrityRegistry, assetDeployment.address);
};
