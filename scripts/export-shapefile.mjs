// scripts/export-shapefile.mjs
// Export data/segments.min.json terbaru ke ESRI Shapefile (PolyLine, WGS84 / EPSG:4326)
// Tanpa dependensi eksternal: menghasilkan .shp, .shx, .dbf, .prj, dan .cpg
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INPUT_FILE = path.resolve(__dirname, '../data/segments.min.json');
const OUT_DIR = path.resolve(__dirname, '../data/shapefile');
const BASE_NAME = 'its_roads';

const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

function decodeSegments(packed) {
  const q = packed.q || 1e6;
  const hwList = packed.hw || [];
  const nmList = packed.nm || [];
  const rows = packed.s || [];

  return rows.map((row, idx) => {
    const [hi, ni, len10, lanes, ow, fromNode, toNode, iri10] = row;
    const pts = [];
    let px = 0;
    let py = 0;
    for (let k = 8; k < row.length; k += 2) {
      px += row[k];
      py += row[k + 1];
      pts.push([px / q, py / q]);
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }

    return {
      seg_id: idx,
      name: nmList[ni] ?? '',
      highway: hwList[hi] ?? 'unclassified',
      length_m: +(len10 / 10).toFixed(1),
      lanes: lanes ?? 1,
      oneway: ow ? 1 : 0,
      from_node: fromNode ?? 0,
      to_node: toNode ?? 0,
      iri: +(iri10 / 10).toFixed(2),
      bbox: [minX, minY, maxX, maxY],
      pts
    };
  }).filter(f => f.pts.length >= 2);
}

function writeShpHeader(buf, fileLengthWords, shapeType, bbox) {
  buf.writeInt32BE(9994, 0);               // File Code
  buf.writeInt32BE(fileLengthWords, 24);   // File Length in 16-bit words
  buf.writeInt32LE(1000, 28);              // Version
  buf.writeInt32LE(shapeType, 32);         // Shape Type (3 = PolyLine)
  buf.writeDoubleLE(bbox[0], 36);          // Xmin
  buf.writeDoubleLE(bbox[1], 44);          // Ymin
  buf.writeDoubleLE(bbox[2], 52);          // Xmax
  buf.writeDoubleLE(bbox[3], 60);          // Ymax
}

function buildShpAndShx(features) {
  let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
  let totalShpBytes = 100;

  for (const f of features) {
    const [x0, y0, x1, y1] = f.bbox;
    if (x0 < gMinX) gMinX = x0;
    if (y0 < gMinY) gMinY = y0;
    if (x1 > gMaxX) gMaxX = x1;
    if (y1 > gMaxY) gMaxY = y1;
    // 8 byte record header + 48 byte polyline fixed + 16 byte per point
    totalShpBytes += 8 + 48 + f.pts.length * 16;
  }

  const gBbox = features.length ? [gMinX, gMinY, gMaxX, gMaxY] : [0, 0, 0, 0];
  const shp = Buffer.alloc(totalShpBytes);
  const shx = Buffer.alloc(100 + features.length * 8);

  writeShpHeader(shp, totalShpBytes / 2, 3, gBbox);
  writeShpHeader(shx, shx.length / 2, 3, gBbox);

  let shpOff = 100;
  let shxOff = 100;

  features.forEach((f, idx) => {
    const numPts = f.pts.length;
    const contentBytes = 48 + numPts * 16;
    const contentWords = contentBytes / 2;

    // Index (.shx)
    shx.writeInt32BE(shpOff / 2, shxOff);
    shx.writeInt32BE(contentWords, shxOff + 4);
    shxOff += 8;

    // Record Header (.shp)
    shp.writeInt32BE(idx + 1, shpOff);
    shp.writeInt32BE(contentWords, shpOff + 4);
    shpOff += 8;

    // PolyLine Content
    shp.writeInt32LE(3, shpOff);                // ShapeType = PolyLine
    shp.writeDoubleLE(f.bbox[0], shpOff + 4);   // Xmin
    shp.writeDoubleLE(f.bbox[1], shpOff + 12);  // Ymin
    shp.writeDoubleLE(f.bbox[2], shpOff + 20);  // Xmax
    shp.writeDoubleLE(f.bbox[3], shpOff + 28);  // Ymax
    shp.writeInt32LE(1, shpOff + 36);           // NumParts = 1
    shp.writeInt32LE(numPts, shpOff + 40);      // NumPoints
    shp.writeInt32LE(0, shpOff + 44);           // Parts[0] = 0
    shpOff += 48;

    for (const [x, y] of f.pts) {
      shp.writeDoubleLE(x, shpOff);
      shp.writeDoubleLE(y, shpOff + 8);
      shpOff += 16;
    }
  });

  return { shp, shx };
}

function buildDbf(features) {
  const fields = [
    { name: 'SEG_ID',    type: 'N', len: 8,  dec: 0, get: f => f.seg_id },
    { name: 'NAME',      type: 'C', len: 64, dec: 0, get: f => f.name },
    { name: 'HIGHWAY',   type: 'C', len: 20, dec: 0, get: f => f.highway },
    { name: 'LENGTH_M',  type: 'N', len: 10, dec: 1, get: f => f.length_m },
    { name: 'LANES',     type: 'N', len: 4,  dec: 0, get: f => f.lanes },
    { name: 'ONEWAY',    type: 'N', len: 2,  dec: 0, get: f => f.oneway },
    { name: 'FROM_NODE', type: 'N', len: 8,  dec: 0, get: f => f.from_node },
    { name: 'TO_NODE',   type: 'N', len: 8,  dec: 0, get: f => f.to_node },
    { name: 'IRI',       type: 'N', len: 6,  dec: 2, get: f => f.iri }
  ];

  const headerLen = 32 + fields.length * 32 + 1;
  const recordLen = 1 + fields.reduce((s, fld) => s + fld.len, 0);
  const totalLen = headerLen + features.length * recordLen + 1;
  const dbf = Buffer.alloc(totalLen, 0x00);

  const now = new Date();
  dbf.writeUInt8(0x03, 0);                        // dBASE III+
  dbf.writeUInt8(now.getFullYear() - 1900, 1);
  dbf.writeUInt8(now.getMonth() + 1, 2);
  dbf.writeUInt8(now.getDate(), 3);
  dbf.writeUInt32LE(features.length, 4);
  dbf.writeUInt16LE(headerLen, 8);
  dbf.writeUInt16LE(recordLen, 10);

  let off = 32;
  for (const fld of fields) {
    dbf.write(fld.name.slice(0, 10), off, 'ascii');
    dbf.write(fld.type, off + 11, 'ascii');
    dbf.writeUInt8(fld.len, off + 16);
    dbf.writeUInt8(fld.dec, off + 17);
    off += 32;
  }
  dbf.writeUInt8(0x0d, off); // Header terminator
  off += 1;

  for (const f of features) {
    dbf.writeUInt8(0x20, off); // Active record marker
    off += 1;
    for (const fld of fields) {
      const raw = fld.get(f);
      let str;
      if (fld.type === 'N') {
        const num = Number.isFinite(Number(raw)) ? Number(raw) : 0;
        str = num.toFixed(fld.dec).padStart(fld.len, ' ').slice(-fld.len);
        dbf.write(str, off, fld.len, 'ascii');
      } else {
        const bufVal = Buffer.from(String(raw ?? ''), 'utf8');
        dbf.fill(0x20, off, off + fld.len);
        bufVal.copy(dbf, off, 0, Math.min(bufVal.length, fld.len));
      }
      off += fld.len;
    }
  }

  dbf.writeUInt8(0x1a, off); // EOF
  return dbf;
}

function main() {
  if (!fs.existsSync(INPUT_FILE)) {
    throw new Error(`File tidak ditemukan: ${INPUT_FILE}`);
  }
  const packed = JSON.parse(fs.readFileSync(INPUT_FILE, 'utf8'));
  const features = decodeSegments(packed);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { shp, shx } = buildShpAndShx(features);
  const dbf = buildDbf(features);

  const outBase = path.join(OUT_DIR, BASE_NAME);
  fs.writeFileSync(`${outBase}.shp`, shp);
  fs.writeFileSync(`${outBase}.shx`, shx);
  fs.writeFileSync(`${outBase}.dbf`, dbf);
  fs.writeFileSync(`${outBase}.prj`, WGS84_PRJ, 'ascii');
  fs.writeFileSync(`${outBase}.cpg`, 'UTF-8', 'ascii');

  console.log(`Berhasil mengekspor ${features.length} ruas jalan ke Shapefile:`);
  console.log(`- ${outBase}.shp`);
  console.log(`- ${outBase}.shx`);
  console.log(`- ${outBase}.dbf`);
  console.log(`- ${outBase}.prj (EPSG:4326 / WGS 84)`);
  console.log(`- ${outBase}.cpg (UTF-8)`);
}

main();