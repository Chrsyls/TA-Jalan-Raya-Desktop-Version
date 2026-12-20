export function serializeDatasetCsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const lines = rows.map(row => headers.map(header => JSON.stringify(row[header] ?? '')).join(','));
  return [headers.join(','), ...lines].join('\n');
}

export function parseDatasetCsv(csv) {
  const lines = String(csv).split(/\r?\n/);
  const headerLine = lines.shift();
  if (!headerLine) throw new Error('Dataset CSV is empty');
  const headers = headerLine.split(',');
  if (new Set(headers).size !== headers.length) throw new Error('Dataset CSV has duplicate columns');

  return lines.filter(line => line.length > 0).map((line, rowIndex) => {
    const cells = [];
    let cell = '';
    let inString = false;
    for (let i = 0; i < line.length; i++) {
      const character = line[i];
      if (inString && character === '\\') {
        cell += character + (line[++i] ?? '');
      } else if (character === '"') {
        inString = !inString;
        cell += character;
      } else if (character === ',' && !inString) {
        cells.push(cell);
        cell = '';
      } else {
        cell += character;
      }
    }
    if (inString) throw new Error(`Dataset CSV row ${rowIndex + 2} has an unterminated string`);
    cells.push(cell);
    if (cells.length !== headers.length) {
      throw new Error(`Dataset CSV row ${rowIndex + 2} has ${cells.length} cells; expected ${headers.length}`);
    }

    return Object.fromEntries(headers.map((header, index) => {
      try {
        return [header, JSON.parse(cells[index])];
      } catch (error) {
        throw new Error(`Dataset CSV row ${rowIndex + 2}, column ${header} is invalid: ${error.message}`);
      }
    }));
  });
}

export async function buildSegmentManifest(rows, datasetFile) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Cannot build a manifest for an empty dataset');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto SHA-256 is unavailable');
  }

  const groups = new Map();
  for (const row of rows) {
    const assetId = row.segment_asset_id;
    if (typeof assetId !== 'string' || !/^S-\d{4,}$/.test(assetId)) {
      throw new Error('Every sensor row must have a valid segment_asset_id');
    }
    if (!groups.has(assetId)) groups.set(assetId, []);
    groups.get(assetId).push(row);
  }

  const segments = await Promise.all([...groups.entries()]
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(async ([assetId, segmentRows]) => {
      const csv = serializeDatasetCsv(segmentRows);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(csv));
      const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      return {
        asset_id: assetId,
        row_count: segmentRows.length,
        sha256: `0x${hash}`
      };
    }));

  return {
    schema_version: 1,
    hash_algorithm: 'SHA-256',
    hash_input_format: 'UTF-8 CSV subset with header; rows retain export order',
    dataset_file: datasetFile,
    created_at: new Date().toISOString(),
    segments
  };
}

export async function createDatasetExport(csv, datasetFile) {
  if (!/\.csv$/i.test(datasetFile)) {
    throw new Error('Dataset filename must end with .csv');
  }

  const rows = parseDatasetCsv(csv);
  const manifest = await buildSegmentManifest(rows, datasetFile);
  return {
    rowCount: rows.length,
    csvFileName: datasetFile,
    manifestFileName: datasetFile.replace(/\.csv$/i, '.manifest.json'),
    manifest
  };
}
