import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Web3 from 'web3';
import { buildSegmentManifest, parseDatasetCsv } from '../shared/dataset-manifest.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rpc = new Web3(new Web3.providers.HttpProvider('http://127.0.0.1:7545', { timeout: 5000 }));

function readArtifact(name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'build', 'contracts', `${name}.json`), 'utf8'));
}

async function main() {
  const datasetFile = process.env.ROADTWIN_DATASET_FILE;
  const manifestFile = process.env.ROADTWIN_MANIFEST_FILE;
  if (!datasetFile || !manifestFile) {
    throw new Error('Set ROADTWIN_DATASET_FILE and ROADTWIN_MANIFEST_FILE before verification');
  }

  const csvPath = path.resolve(datasetFile);
  const manifestPath = path.resolve(manifestFile);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
      manifest.schema_version !== 1 || manifest.hash_algorithm !== 'SHA-256' ||
      manifest.hash_input_format !== 'UTF-8 CSV subset with header; rows retain export order' ||
      !Array.isArray(manifest.segments) || !manifest.segments.length) {
    throw new Error('Unsupported or invalid dataset manifest');
  }
  if (manifest.anchoring_status === 'failed') {
    const reason = typeof manifest.anchoring_error === 'string' ? manifest.anchoring_error : 'No successful transaction was recorded';
    throw new Error(`Manifest records failed blockchain anchoring: ${reason}. Export the dataset again after resolving the issue`);
  }
  if (!/^0x[0-9a-f]{64}$/i.test(manifest.transaction_hash) ||
      !Number.isSafeInteger(Number(manifest.block_number)) || Number(manifest.block_number) < 0) {
    throw new Error('Manifest does not contain a valid blockchain transaction receipt');
  }
  if (manifest.segments.some(segment => !segment || typeof segment.asset_id !== 'string')) {
    throw new Error('Manifest contains invalid segment records');
  }
  const assetIds = manifest.segments.map(segment => segment.asset_id);
  if (new Set(assetIds).size !== assetIds.length ||
      manifest.segments.some(segment =>
        !/^S-\d{4,}$/.test(segment.asset_id) ||
        !Number.isSafeInteger(segment.row_count) || segment.row_count < 1 ||
        !/^0x[0-9a-f]{64}$/i.test(segment.sha256) ||
        !/^[1-9]\d*$/.test(String(segment.token_id)) ||
        !/^[1-9]\d*$/.test(String(segment.batch_id)))) {
    throw new Error('Manifest contains invalid or duplicate segment records');
  }
  const tokenizations = manifest.tokenizations ?? [];
  if (!Array.isArray(tokenizations) ||
      tokenizations.some(item => !item || typeof item.asset_id !== 'string') ||
      new Set(tokenizations.map(item => item.asset_id)).size !== tokenizations.length ||
      tokenizations.some(item =>
        !/^S-\d{4,}$/.test(item.asset_id) ||
        !/^[1-9]\d*$/.test(String(item.token_id)) ||
        !/^0x[0-9a-f]{64}$/i.test(item.transaction_hash) ||
        !Number.isSafeInteger(Number(item.block_number)) || Number(item.block_number) < 0)) {
    throw new Error('Manifest contains invalid or duplicate tokenization records');
  }

  const rows = parseDatasetCsv(fs.readFileSync(csvPath, 'utf8'));
  const recomputed = await buildSegmentManifest(rows, manifest.dataset_file);
  const recomputedByAsset = new Map(recomputed.segments.map(segment => [segment.asset_id, segment]));
  const networkId = String(await rpc.eth.net.getId());
  const chainId = Number(await rpc.eth.getChainId());
  if (networkId !== '5777' || chainId !== 1337) {
    throw new Error(`Unexpected Ganache network (network ID ${networkId}, chain ID ${chainId})`);
  }

  const assetArtifact = readArtifact('RoadAssetToken');
  const registryArtifact = readArtifact('DatasetIntegrityRegistry');
  const assetAddress = assetArtifact.networks?.[networkId]?.address;
  const registryAddress = registryArtifact.networks?.[networkId]?.address;
  if (!assetAddress || !registryAddress) {
    throw new Error('Contract deployments for Ganache were not found; run npm run contract:deploy');
  }

  const asset = new rpc.eth.Contract(assetArtifact.abi, assetAddress);
  const registry = new rpc.eth.Contract(registryArtifact.abi, registryAddress);
  const receipt = await rpc.eth.getTransactionReceipt(manifest.transaction_hash);
  const receiptMatches = !!receipt && receipt.status &&
    receipt.to?.toLowerCase() === registryAddress.toLowerCase() &&
    Number(receipt.blockNumber) === Number(manifest.block_number);
  const tokenizationResults = await Promise.all(tokenizations.map(async expected => {
    const tokenReceipt = await rpc.eth.getTransactionReceipt(expected.transaction_hash);
    const tokenReceiptMatches = !!tokenReceipt && tokenReceipt.status &&
      tokenReceipt.to?.toLowerCase() === assetAddress.toLowerCase() &&
      Number(tokenReceipt.blockNumber) === Number(expected.block_number);
    const events = tokenReceiptMatches
      ? (await asset.getPastEvents('SegmentTokenized', {
        fromBlock: tokenReceipt.blockNumber,
        toBlock: tokenReceipt.blockNumber
      })).filter(event => event.transactionHash.toLowerCase() === expected.transaction_hash.toLowerCase())
      : [];
    const eventMatches = events.length === 1 &&
      events[0].returnValues.segmentId === expected.asset_id &&
      String(events[0].returnValues.tokenId) === String(expected.token_id);
    return {
      asset_id: expected.asset_id,
      receipt_matches: tokenReceiptMatches,
      event_matches: eventMatches,
      matches: tokenReceiptMatches && eventMatches
    };
  }));
  const tokenizationsMatch = tokenizationResults.every(item => item.matches);
  const recordedEvents = receiptMatches
    ? (await registry.getPastEvents('DatasetHashRecorded', {
      fromBlock: receipt.blockNumber,
      toBlock: receipt.blockNumber
    })).filter(event => event.transactionHash.toLowerCase() === manifest.transaction_hash.toLowerCase())
    : [];
  const receiptEventMatches = recordedEvents.length === manifest.segments.length &&
    manifest.segments.every(expected => recordedEvents.some(event =>
      String(event.returnValues.tokenId) === String(expected.token_id) &&
      String(event.returnValues.batchId) === String(expected.batch_id) &&
      event.returnValues.datasetHash.toLowerCase() === expected.sha256.toLowerCase()
    ));

  const segments = await Promise.all(manifest.segments.map(async expected => {
    const actual = recomputedByAsset.get(expected.asset_id);
    const csvMatches = !!actual &&
      actual.row_count === expected.row_count &&
      actual.sha256.toLowerCase() === String(expected.sha256).toLowerCase();
    const tokenId = await asset.methods.tokenOfSegment(expected.asset_id).call();
    const tokenMatches = tokenId !== '0' && tokenId === String(expected.token_id);
    const onChainMatches = tokenMatches && await registry.methods.verifyDatasetHash(
      expected.token_id,
      expected.batch_id,
      expected.sha256
    ).call();

    return {
      asset_id: expected.asset_id,
      csv_matches: csvMatches,
      on_chain_matches: !!onChainMatches,
      matches: csvMatches && !!onChainMatches
    };
  }));
  const matches = receiptMatches && receiptEventMatches && tokenizationsMatch &&
    segments.length === recomputed.segments.length &&
    segments.every(segment => segment.matches);

  console.log(JSON.stringify({
    file: csvPath,
    manifest: manifestPath,
    transaction_hash: manifest.transaction_hash,
    block_number: manifest.block_number,
    receipt_matches: receiptMatches,
    receipt_events_match: receiptEventMatches,
    tokenizations_match: tokenizationsMatch,
    tokenizations: tokenizationResults,
    segments,
    matches
  }, null, 2));
  if (!matches) process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
