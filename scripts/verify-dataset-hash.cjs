const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const DatasetIntegrityRegistry = artifacts.require("DatasetIntegrityRegistry");

const parsePositiveInteger = (name, value) => {
  if (!/^[1-9]\d*$/.test(value || "")) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
};

module.exports = async function (callback) {
  try {
    const filePath = process.env.ROADTWIN_DATASET_FILE;
    if (!filePath) {
      throw new Error("Set ROADTWIN_DATASET_FILE to the CSV path before running this command");
    }

    const tokenId = parsePositiveInteger("ROADTWIN_TOKEN_ID", process.env.ROADTWIN_TOKEN_ID || "1");
    const batchId = parsePositiveInteger("ROADTWIN_BATCH_ID", process.env.ROADTWIN_BATCH_ID || "1");
    const resolvedPath = path.resolve(filePath);
    const fileBytes = fs.readFileSync(resolvedPath);
    const computedHash = `0x${crypto.createHash("sha256").update(fileBytes).digest("hex")}`;
    const registry = await DatasetIntegrityRegistry.deployed();
    const [storedHash, matches] = await Promise.all([
      registry.datasetHashes(tokenId, batchId),
      registry.verifyDatasetHash(tokenId, batchId, computedHash)
    ]);

    console.log(JSON.stringify({
      file: resolvedPath,
      bytes: fileBytes.length,
      tokenId,
      batchId,
      computedHash,
      storedHash,
      matches
    }, null, 2));

    if (!matches) {
      throw new Error("CSV hash does not match the hash recorded on Ganache");
    }
    callback();
  } catch (error) {
    callback(error);
  }
};
