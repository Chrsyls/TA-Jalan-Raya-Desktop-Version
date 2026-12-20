import assert from 'node:assert/strict';
import { bufferedGasLimit, resolveRoadAssetEntries } from '../shared/ganache-export.js';

const tokens = new Map([['S-0001', '7']]);
const batches = new Map([['7', '2'], ['8', '0']]);
const minted = [];
const asset = {
  methods: {
    tokenOfSegment: assetId => ({ call: async () => tokens.get(assetId) ?? '0' }),
    tokenizeSegment: assetId => ({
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

const result = await resolveRoadAssetEntries(asset, registry, entries, 'ganache-owner');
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

console.log('GANACHE EXPORT TESTS PASSED');
