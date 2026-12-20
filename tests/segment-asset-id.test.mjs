import assert from 'node:assert/strict';
import { RandomAttackOrchestrator } from '../shared/attack_orchestrator.js';
import { segmentAssetId } from '../shared/net.js';

assert.equal(segmentAssetId(0), 'S-0001');
assert.equal(segmentAssetId(432), 'S-0433');
assert.throws(() => segmentAssetId(-1), RangeError);

const sensor = { i: 0, sid: 'N-001', seg: 'Jalan ITS (service)', seg_idx: 432 };
const orchestrator = new RandomAttackOrchestrator([sensor], { seed: 42 });
orchestrator.recordRow(sensor, [0, 0.5, 1, 0, 20, 0, 0, 1.2, 7, 0.3, 0]);
assert.equal(orchestrator.datasetLogs[0].segment_asset_id, 'S-0433');

console.log('SEGMENT ASSET ID TESTS PASSED');
