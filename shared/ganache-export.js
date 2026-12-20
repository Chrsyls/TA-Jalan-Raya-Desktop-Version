export async function resolveRoadAssetEntries(asset, registry, entries, assetOwner) {
  const resolved = [];
  const tokenizations = [];

  for (const entry of entries) {
    let tokenId = await asset.methods.tokenOfSegment(entry.asset_id).call();
    if (tokenId === '0') {
      const receipt = await asset.methods.tokenizeSegment(entry.asset_id).send({ from: assetOwner });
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
