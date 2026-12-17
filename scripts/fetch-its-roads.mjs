// scripts/fetch-its-roads.mjs
// Mapping ulang jaringan jalan dalam kampus ITS Surabaya +
// Tata ulang persebaran: 40 Sensor LTPP, Billboard (offset tepi jalan + heading), & Zona Roadwork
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

const Q = 1e6; // Quantization factor (1e6 ~ presisi 0.1 meter)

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

function bearingDeg(lon1, lat1, lon2, lat2) {
  const toRad = d => (d * Math.PI) / 180;
  const toDeg = r => (r * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Geser titik tegak lurus dari sumbu jalan (untuk menempatkan billboard di bahu jalan)
function offsetPoint(lon, lat, headingDeg, sideOffsetM) {
  const perpRad = ((headingDeg + 90) * Math.PI) / 180;
  const dEast = Math.sin(perpRad) * sideOffsetM;
  const dNorth = Math.cos(perpRad) * sideOffsetM;
  const dLat = dNorth / 110574;
  const dLon = dEast / (111320 * Math.cos((lat * Math.PI) / 180));
  return [Number((lon + dLon).toFixed(6)), Number((lat + dLat).toFixed(6))];
}

function isInsideITS(lat, lon) {
  return (
    lat >= ITS_BBOX.south &&
    lat <= ITS_BBOX.north &&
    lon >= ITS_BBOX.west &&
    lon <= ITS_BBOX.east
  );
}

// Algoritma Farthest-Point Sampling agar persebaran sensor/billboard/roadwork merata di seluruh ITS
function selectEvenlySpaced(candidates, count, minDistanceM = 55, existing = []) {
  const selected = [];
  const pool = [...candidates];

  // Mulai dari kandidat terpanjang jika belum ada titik referensi
  if (existing.length === 0 && pool.length > 0) {
    selected.push(pool.shift());
  }

  while (selected.length < count && pool.length > 0) {
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      let minDist = Infinity;

      for (const s of selected) {
        const d = haversineM(c.lat, c.lon, s.lat, s.lon);
        if (d < minDist) minDist = d;
      }
      for (const e of existing) {
        const d = haversineM(c.lat, c.lon, e.lat, e.lon);
        if (d < minDist) minDist = d;
      }

      if (minDist >= minDistanceM && minDist > bestScore) {
        bestScore = minDist;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) {
      // Fallback: jika jarak minimum terlalu ketat, longgarkan
      minDistanceM *= 0.75;
      if (minDistanceM < 15) break;
      continue;
    }

    selected.push(pool.splice(bestIdx, 1)[0]);
  }

  return selected;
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

    // Delta-encoding koordinat sesuai decodeSegments() di shared/net.js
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

    const midIdx = Math.floor(pts.length / 2);
    const prevIdx = Math.max(0, midIdx - 1);
    const nextIdx = Math.min(pts.length - 1, midIdx + 1);
    const [lon, lat] = pts[midIdx];
    const heading = Number(bearingDeg(pts[prevIdx][0], pts[prevIdx][1], pts[nextIdx][0], pts[nextIdx][1]).toFixed(1));

    const segIdx = packedSegments.length;
    packedSegments.push([hi, ni, len10, lanes, ow, from, to, iri10, ...xy]);
    metaSegments.push({
      id: segIdx,
      name,
      hw,
      length: lengthM,
      lon,
      lat,
      heading,
      pts
    });
  }

  // Urutkan kandidat berdasarkan panjang segmen (prioritas koridor utama)
  const prioritized = [...metaSegments].sort((a, b) => b.length - a.length);

  // 1. TATA ULANG 40 SENSOR LTPP SECARA MERATA DI SELURUH KAMPUS ITS
  const chosenSensorSegs = selectEvenlySpaced(prioritized, 40, 110);
  const sensors = chosenSensorSegs.map((seg, i) => ({
    i,
    sid: `N-${String(i + 1).padStart(3, '0')}`,
    ltpp_id: `ITS-LTPP-${String(i + 1).padStart(2, '0')}`,
    seg: seg.name,
    seg_idx: seg.id,
    lon: seg.lon,
    lat: seg.lat,
    heading: seg.heading,
    ltpp: {
      iri: Number((1.1 + (i % 7) * 0.18).toFixed(2)),
      pci: Math.max(55, 92 - (i % 6) * 5),
      rutting_mm: Number((2.1 + (i % 5) * 0.7).toFixed(1))
    }
  }));

  // 2. TATA ULANG 12 BILLBOARD DI BAHU JALAN KORIDOR UTAMA (OFFSET 6m DARI AS JALAN)
  const sensorSegIds = new Set(chosenSensorSegs.map(s => s.id));
  const billboardCandidates = prioritized.filter(s => s.length >= 60 && !sensorSegIds.has(s.id));
  const chosenBillboards = selectEvenlySpaced(
    billboardCandidates.length >= 12 ? billboardCandidates : prioritized,
    12,
    110
  );

  const billboardLabels = [
    'ITS SMART CAMPUS',
    'KEEP SPEED <= 30 KM/H',
    'ROADWORK AHEAD',
    'PEDESTRIAN ZONE',
    'DIGITAL TWIN ACTIVE',
    'EV / SHUTTLE LANE'
  ];

  const billboards = chosenBillboards.map((seg, i) => {
    const side = i % 2 === 0 ? 6.5 : -6.5; // Kanan / kiri bahu jalan bergantian
    const [bLon, bLat] = offsetPoint(seg.lon, seg.lat, seg.heading, side);
    return {
      id: `BB-${String(i + 1).padStart(2, '0')}`,
      seg_idx: seg.id,
      seg: seg.name,
      lon: bLon,
      lat: bLat,
      heading: (seg.heading + 180) % 360, // Menghadap arus lalu lintas
      side_offset_m: side,
      label: billboardLabels[i % billboardLabels.length]
    };
  });

  // 3. TATA ULANG 5 ZONA KONSTRUKSI / ROADWORK (JARAK AMAN DARI BILLBOARD)
  const roadworkCandidates = chosenSensorSegs.filter(s => s.length >= 50);
  const chosenRoadworks = selectEvenlySpaced(roadworkCandidates, 5, 160, chosenBillboards);
  const roadworkTypes = [
    'Patching Aspal',
    'Perbaikan Drainase',
    'Pengecatan Marka',
    'Pekerjaan Kabel Utilitas',
    'Overlay Permukaan'
  ];

  const roadworks = chosenRoadworks.map((seg, i) => ({
    id: `RW-${String(i + 1).padStart(2, '0')}`,
    seg_idx: seg.id,
    seg: seg.name,
    lon: seg.lon,
    lat: seg.lat,
    heading: seg.heading,
    type: roadworkTypes[i % roadworkTypes.length],
    speed_limit_kmh: 15,
    lane_closure: 1,
    active: true
  }));

  // Simpan semua hasil ke folder data/
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const packedOutput = { q: Q, hw: hwList, nm: nmList, s: packedSegments };

  fs.writeFileSync(path.join(DATA_DIR, 'segments.min.json'), JSON.stringify(packedOutput), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'sensors.json'), JSON.stringify(sensors, null, 2), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'billboards.json'), JSON.stringify(billboards, null, 2), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'roadworks.json'), JSON.stringify(roadworks, null, 2), 'utf8');

  console.log('Berhasil menata ulang aset Digital Twin di dalam kampus ITS:');
  console.log(`- ${packedSegments.length} segmen jalan -> data/segments.min.json`);
  console.log(`- ${sensors.length} sensor LTPP (merata) -> data/sensors.json`);
  console.log(`- ${billboards.length} billboard (bahu jalan + heading) -> data/billboards.json`);
  console.log(`- ${roadworks.length} zona roadwork -> data/roadworks.json`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});