import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildSegmentManifest, createDatasetExport, parseDatasetCsv, serializeDatasetCsv } from '../shared/dataset-manifest.js';

const rows = [
  { segment_asset_id: 'S-0433', sensor_id: 'N-001', vibration_g: 0.5 },
  { segment_asset_id: 'S-0002', sensor_id: 'N-002', vibration_g: 0.75 },
  { segment_asset_id: 'S-0433', sensor_id: 'N-003', vibration_g: 0.9 }
];
const manifest = await buildSegmentManifest(rows, 'dataset.csv');

assert.deepEqual(manifest.segments.map(segment => segment.asset_id), ['S-0002', 'S-0433']);
assert.deepEqual(manifest.segments.map(segment => segment.row_count), [1, 2]);
assert.equal(
  manifest.segments[1].sha256,
  `0x${createHash('sha256').update(serializeDatasetCsv([rows[0], rows[2]])).digest('hex')}`
);
assert.deepEqual(parseDatasetCsv(serializeDatasetCsv(rows)), rows);
const exported = await createDatasetExport(serializeDatasetCsv(rows), 'ltpp-dataset-3rows-test.csv');
const exportedManifest = exported.manifest;
assert.equal(exported.rowCount, rows.length);
assert.equal(exported.csvFileName, 'ltpp-dataset-3rows-test.csv');
assert.equal(exported.manifestFileName, 'ltpp-dataset-3rows-test.manifest.json');
assert.equal(exportedManifest.dataset_file, exported.csvFileName);
assert.deepEqual(exportedManifest.segments, manifest.segments);
await assert.rejects(() => createDatasetExport(serializeDatasetCsv(rows), 'dataset.txt'), /\.csv/);
assert.throws(() => parseDatasetCsv('segment_asset_id,sensor_id\n"S-0001","N-001'), /unterminated string/);
await assert.rejects(() => buildSegmentManifest([{ sensor_id: 'N-001' }], 'invalid.csv'), /segment_asset_id/);

console.log('DATASET MANIFEST TESTS PASSED');
