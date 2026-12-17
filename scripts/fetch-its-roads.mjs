// scripts/fetch-its-roads.mjs
// Fetch & build road segments (packed format sesuai shared/net.js)
// + 40 LTPP sensor nodes STRICTLY INSIDE ITS Surabaya campus
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

// Bounding box ketat area dalam kampus ITS Sukolilo, Surabaya
const ITS_BBOX = {
  south: -7.2878,
  west: 112.7895,
  north: -7.2748,
  east: 112.8012
};

const ALLOWED_HIGHWAYS = new Set([
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service'
]);

const Q = 1e6; // Quantization factor (1e6 = presisi ~0.1 meter)

function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isInsideITS(lat, lon) {
  return (
    lat >= ITS_BBOX.south &&
    lat <= ITS_BBOX.north &&
    lon >= ITS_BBOX.west &&
    lon <= ITS_BBOX.east
  );
}

function parseOsmXml(xml) {
  const nodes = new Map();
  const nodeRe = /<node\b([^>]*?)\/?\s*>/g;
  let m;
  while ((m = nodeRe.exec(xml)) !== null) {
    const attrs = m[1];
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    const lat = parseFloat(attrs.match(/\blat="([^"]+)"/)?.[1]);
    const lon = parseFloat(attrs.match(/\blon="([^"]+)"/)?.[1]);
    if (id && Number.isFinite(lat) && Number.isFinite(lon)) {
      nodes.set(id, { lat, lon });
    }
  }

  const ways = [];
  const wayRe = /<way\b([^>]*)>([\s\S]*?)<\/way>/g;
  while ((m = wayRe.exec(xml)) !== null) {
    const wayId = m[1].match(/\bid="([^"]+)"/)?.[1];
    const body = m[2];

    const tags = {};
    const tagRe = /<tag\b[^>]*\bk="([^"]+)"[^>]*\bv="([^"]*)"/g;
    let tm;
    while ((tm = tagRe.exec(body)) !== null) {
      tags[tm[1]] = tm[2];
    }

    if (!tags.highway || !ALLOWED_HIGHWAYS.has(tags.highway)) continue;

    const geometry = [];
    const ndRe = /<nd\b[^>]*\bref="([^"]+)"/g;
    let nm;
    while ((nm = ndRe.exec(body)) !== null) {
      const pt = nodes.get(nm[1]);
      if (pt) geometry.push(pt);
    }

    if (geometry.length >= 2) {
      ways.push({ id: Number(wayId) || 0, tags, geometry });
    }
  }

  return ways;
}

async function fetchWays() {
  const bboxParam = `${ITS_BBOX.west},${ITS_BBOX.south},${ITS_BBOX.east},${ITS_BBOX.north}`;
  const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${bboxParam}`;
  console.log(`Mengambil data jalan ITS dari OSM API v0.6: ${url} ...`);

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'road-twin-desktop/1.0 (ITS Surabaya Academic Research)'
    }
  });
  if (!res.ok) {
    throw new Error(`OSM API v0.6 gagal: HTTP ${res.status}`);
  }
  const xml = await res.text();
  return parseOsmXml(xml);
}

async function main() {
  const ways = await fetchWays();
  console.log(`Ditemukan ${ways.length} way jalan raya di dalam bounding box ITS.`);

  const hwList = [];
  const hwMap = new Map();
  const getHwIdx = hw => {
    // Map 'service' ke 'unclassified' agar kompatibel dengan SPEED di shared/net.js
    const norm = hw === 'service' ? 'unclassified' : hw;
    if (!hwMap.has(norm)) {
      hwMap.set(norm, hwList.length);
      hwList.push(norm);
    }
    return hwMap.get(norm);
  };

  const nmList = [];
  const nmMap = new Map();
  const getNmIdx = name => {
    if (!nmMap.has(name)) {
      nmMap.set(name, nmList.length);
      nmList.push(name);
    }
    return nmMap.get(name);
  };

  const nodeIdMap = new Map();
  let nextNodeId = 1;
  const getNodeId = (lon, lat) => {
    const key = `${Math.round(lon * 1e5)}_${Math.round(lat * 1e5)}`;
    if (!nodeIdMap.has(key)) nodeIdMap.set(key, nextNodeId++);
    return nodeIdMap.get(key);
  };

  const packedSegments = [];
  const metaSegments = [];

  for (const way of ways) {
    const hw = way.tags?.highway || 'unclassified';
    const name = way.tags?.name || `Jalan ITS (${hw})`;
    const lanes = Math.max(1, parseInt(way.tags?.lanes || (hw === 'service' ? '1' : '2'), 10) || 2);
    const ow = way.tags?.oneway === 'yes' ? 1 : 0;

    const pts = way.geometry
      .filter(p => isInsideITS(p.lat, p.lon))
      .map(p => [Number(p.lon.toFixed(6)), Number(p.lat.toFixed(6))]);

    if (pts.length < 2) continue;

    let lengthM = 0;
    for (let i = 1; i < pts.length; i++) {
      lengthM += haversineM(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]);
    }
    if (lengthM < 25) continue;

    const hi = getHwIdx(hw);
    const ni = getNmIdx(name);
    const len10 = Math.round(lengthM * 10);
    const from = getNodeId(pts[0][0], pts[0][1]);
    const to = getNodeId(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    const iri10 = Math.round((1.1 + (packedSegments.length % 7) * 0.18) * 10);

    // Delta-encoding koordinat [x0, y0, dx1, dy1, dx2, dy2, ...] sesuai decodeSegments()
    const xy = [];
    let prevX = 0;
    let prevY = 0;
    for (const [lon, lat] of pts) {
      const qx = Math.round(lon * Q);
      const qy = Math.round(lat * Q);
      xy.push(qx - prevX, qy - prevY);
      prevX = qx;
      prevY = qy;
    }

    const segIdx = packedSegments.length;
    packedSegments.push([hi, ni, len10, lanes, ow, from, to, iri10, ...xy]);
    metaSegments.push({
      id: segIdx,
      name,
      length: lengthM,
      pts
    });
  }

  const packedOutput = {
    q: Q,
    hw: hwList,
    nm: nmList,
    s: packedSegments
  };

  // Pilih 40 segmen terpanjang untuk 40 sensor LTPP di dalam kampus ITS
  const byPriority = [...metaSegments].sort((a, b) => b.length - a.length);
  const targetSensors = Math.min(40, byPriority.length);

  const sensors = [];
  for (let i = 0; i < targetSensors; i++) {
    const seg = byPriority[i];
    const midIdx = Math.floor(seg.pts.length / 2);
    const [lon, lat] = seg.pts[midIdx];
    const sid = `N-${String(i + 1).padStart(3, '0')}`;

    sensors.push({
      i,
      sid,
      ltpp_id: `ITS-LTPP-${String(i + 1).padStart(2, '0')}`,
      seg: seg.name,
      seg_idx: seg.id,
      lon,
      lat,
      ltpp: {
        iri: Number((1.1 + (i % 7) * 0.18).toFixed(2)),
        pci: Math.max(55, 92 - (i % 6) * 5),
        rutting_mm: Number((2.1 + (i % 5) * 0.7).toFixed(1))
      }
    });
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const segPath = path.join(DATA_DIR, 'segments.min.json');
  const senPath = path.join(DATA_DIR, 'sensors.json');

  fs.writeFileSync(segPath, JSON.stringify(packedOutput), 'utf8');
  fs.writeFileSync(senPath, JSON.stringify(sensors, null, 2), 'utf8');

  console.log('Berhasil!');
  console.log(`- ${packedSegments.length} segmen jalan (packed format) disimpan ke: ${segPath}`);
  console.log(`- ${sensors.length} node sensor LTPP disimpan ke: ${senPath}`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});