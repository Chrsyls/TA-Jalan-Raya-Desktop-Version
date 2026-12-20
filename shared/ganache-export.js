export async function resolveRoadAssetEntries(web3, asset, registry, entries, assetOwner) {
  const resolved = [];
  const tokenizations = [];

  for (const entry of entries) {
    let tokenId = await asset.methods.tokenOfSegment(entry.asset_id).call();
    if (tokenId === '0') {
      const transaction = asset.methods.tokenizeSegment(entry.asset_id);
      const [gasEstimate, latestBlock] = await Promise.all([
        transaction.estimateGas({ from: assetOwner }),
        web3.eth.getBlock('latest')
      ]);
      const gas = bufferedGasLimit(gasEstimate, latestBlock.gasLimit);
      const receipt = await transaction.send({ from: assetOwner, gas });
      tokenId = await asset.methods.tokenOfSegment(entry.asset_id).call();
      if (tokenId === '0') throw new Error(`Failed to tokenize road asset ${entry.asset_id}`);
      tokenizations.push({
        asset_id: entry.asset_id,
        token_id: tokenId,
        transaction_hash: receipt.transactionHash,
        block_number: Number(receipt.blockNumber)
      });
    }

    const previousBatch = await registry.methods.batchCount(tokenId).call();
    resolved.push({
      ...entry,
      token_id: tokenId,
      batch_id: (BigInt(previousBatch) + 1n).toString()
    });
  }

  return { resolved, tokenizations };
}

export async function anchorDatasetEntries(web3, asset, registry, entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error('At least one dataset segment is required for blockchain anchoring');
  }
  const assetIds = new Set();
  for (const entry of entries) {
    if (!entry || !/^S-\d{4,}$/.test(entry.asset_id) ||
        !/^0x[0-9a-f]{64}$/i.test(entry.sha256) ||
        !Number.isSafeInteger(entry.row_count) || entry.row_count < 1 ||
        assetIds.has(entry.asset_id)) {
      throw new Error('Dataset contains invalid or duplicate segment hashes');
    }
    assetIds.add(entry.asset_id);
  }

  const accounts = (await web3.eth.getAccounts()).map(account => account.toLowerCase());
  const assetOwner = await asset.methods.owner().call();
  const registryOwner = await registry.methods.owner().call();
  if (!accounts.includes(assetOwner.toLowerCase())) {
    throw new Error('Ganache does not expose the RoadAssetToken owner account');
  }
  if (!accounts.includes(registryOwner.toLowerCase())) {
    throw new Error('Ganache does not expose the DatasetIntegrityRegistry owner account');
  }

  const { resolved, tokenizations } = await resolveRoadAssetEntries(web3, asset, registry, entries, assetOwner);
  const tokenIds = resolved.map(entry => entry.token_id);
  const hashes = resolved.map(entry => entry.sha256);
  const transaction = registry.methods.recordDatasetHashes(tokenIds, hashes);
  const [gasEstimate, latestBlock] = await Promise.all([
    transaction.estimateGas({ from: registryOwner }),
    web3.eth.getBlock('latest')
  ]);
  const gas = bufferedGasLimit(gasEstimate, latestBlock.gasLimit);
  const receipt = await transaction.send({ from: registryOwner, gas });
  if (!receipt.status) {
    throw new Error('Ganache rejected the dataset hash transaction');
  }

  const blockNumber = Number(receipt.blockNumber);
  if (!Number.isSafeInteger(blockNumber) || blockNumber < 0) {
    throw new Error('Ganache returned an invalid dataset hash block number');
  }

  return {
    transaction_hash: receipt.transactionHash,
    block_number: blockNumber,
    segments: resolved,
    tokenizations
  };
}

export function bufferedGasLimit(gasEstimate, blockGasLimit) {
  const estimate = BigInt(gasEstimate);
  const blockLimit = BigInt(blockGasLimit);
  if (estimate < 1n || blockLimit < 1n) {
    throw new RangeError('Gas estimate and block gas limit must be positive integers');
  }

  const paddedLimit = (estimate * 125n + 99n) / 100n;
  if (paddedLimit > blockLimit) {
    throw new Error(`Dataset batch requires ${paddedLimit} gas with safety margin, exceeding Ganache block limit ${blockLimit}`);
  }
  if (paddedLimit > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Calculated transaction gas exceeds the safe integer range');
  }
  return Number(paddedLimit);
}
