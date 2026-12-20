const fs = require("node:fs");
const path = require("node:path");
const RoadAssetToken = artifacts.require("RoadAssetToken");
const { segmentAssetId } = require("../shared/segment-asset-id.cjs");

module.exports = async function (deployer, network, accounts) {
  const dataDir = path.resolve(__dirname, "..", "data");
  const sensors = JSON.parse(fs.readFileSync(path.join(dataDir, "sensors.json"), "utf8"));
  const packedSegments = JSON.parse(fs.readFileSync(path.join(dataDir, "segments.min.json"), "utf8"));
  const invalidSensors = sensors.filter(sensor =>
    !Number.isInteger(sensor.seg_idx) ||
    sensor.seg_idx < 0 ||
    sensor.seg_idx >= packedSegments.s.length
  );
  if (invalidSensors.length) {
    throw new Error(`${invalidSensors.length} sensor(s) reference invalid road segments`);
  }

  const networkId = String(await web3.eth.net.getId());
  const deployment = RoadAssetToken.networks[networkId];
  if (!deployment || !deployment.address || (await web3.eth.getCode(deployment.address)) === "0x") {
    throw new Error("RoadAssetToken must be deployed before tokenizing sensor-linked segments");
  }

  const asset = await RoadAssetToken.at(deployment.address);
  const segmentIndexes = [...new Set(sensors.map(sensor => sensor.seg_idx))].sort((a, b) => a - b);
  let created = 0;

  for (const segmentIndex of segmentIndexes) {
    const assetId = segmentAssetId(segmentIndex);
    if ((await asset.tokenOfSegment(assetId)).toString() !== "0") continue;
    await asset.tokenizeSegment(assetId, { from: accounts[0] });
    created++;
  }

  console.log(`Registered ${segmentIndexes.length} sensor-linked segment asset(s); created ${created} new token(s).`);
};
