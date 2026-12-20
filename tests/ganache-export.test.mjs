import assert from 'node:assert/strict';
import { anchorDatasetEntries, bufferedGasLimit, resolveRoadAssetEntries } from '../shared/ganache-export.js';

const tokens = new Map([['S-0001', '7']]);
const batches = new Map([['7', '2'], ['8', '0']]);
const minted = [];
const asset = {
  methods: {
    tokenOfSegment: assetId => ({ call: async () => tokens.get(assetId) ?? '0' }),
    tokenizeSegment: assetId => ({
      estimateGas: async ({ from }) => {
        assert.equal(from, 'ganache-owner');
        return 100000;
      },
      send: async ({ from }) => {
        assert.equal(from, 'ganache-owner');
        const tokenId = '8';
        tokens.set(assetId, tokenId);
        minted.push(assetId);
        return { transactionHash: '0xmint', blockNumber: 12 };
      }
    })
  }
};
const registry = {
  methods: {
    batchCount: tokenId => ({ call: async () => batches.get(tokenId) ?? '0' })
  }
};
const entries = [
  { asset_id: 'S-0001', sha256: `0x${'1'.repeat(64)}`, row_count: 2 },
  { asset_id: 'S-0002', sha256: `0x${'2'.repeat(64)}`, row_count: 3 }
];

const web3 = { eth: { getBlock: async () => ({ gasLimit: 6721975 }) } };
const result = await resolveRoadAssetEntries(web3, asset, registry, entries, 'ganache-owner');
assert.deepEqual(minted, ['S-0002']);
assert.deepEqual(result.resolved.map(({ token_id, batch_id }) => [token_id, batch_id]), [['7', '3'], ['8', '1']]);
assert.deepEqual(result.tokenizations, [{
  asset_id: 'S-0002',
  token_id: '8',
  transaction_hash: '0xmint',
  block_number: 12
}]);
assert.equal(bufferedGasLimit(2000000, 6721975), 2500000);
assert.throws(() => bufferedGasLimit(6000000, 6721975), /exceeding Ganache block limit/);

let recorded = null;
const anchorAsset = {
  methods: {
    owner: () => ({ call: async () => 'ganache-owner' }),
    tokenOfSegment: assetId => ({ call: async () => tokens.get(assetId) ?? '0' }),
    tokenizeSegment: assetId => ({
      estimateGas: async () => 100000,
      send: async () => {
        tokens.set(assetId, '9');
        return { transactionHash: '0xmint-for-anchor', blockNumber: 14 };
      }
    })
  }
};
const anchorRegistry = {
  methods: {
    owner: () => ({ call: async () => 'ganache-owner' }),
    batchCount: tokenId => ({ call: async () => batches.get(tokenId) ?? '0' }),
    recordDatasetHashes: (tokenIds, hashes) => ({
      estimateGas: async ({ from }) => {
        assert.equal(from, 'ganache-owner');
        return '2000000';
      },
      send: async ({ from, gas }) => {
        recorded = { tokenIds, hashes, from, gas };
        return { status: true, transactionHash: '0xanchor', blockNumber: 15 };
      }
    })
  }
};
const anchorWeb3 = {
  eth: {
    getAccounts: async () => ['GANACHE-OWNER'],
    getBlock: async () => ({ gasLimit: '6721975' })
  }
};
const anchorResult = await anchorDatasetEntries(anchorWeb3, anchorAsset, anchorRegistry, [entries[0]]);
assert.deepEqual(recorded, {
  tokenIds: ['7'],
  hashes: [entries[0].sha256],
  from: 'ganache-owner',
  gas: 2500000
});
assert.equal(anchorResult.transaction_hash, '0xanchor');
assert.equal(anchorResult.block_number, 15);
assert.deepEqual(anchorResult.segments.map(({ token_id, batch_id }) => [token_id, batch_id]), [['7', '3']]);

console.log('GANACHE EXPORT TESTS PASSED');
