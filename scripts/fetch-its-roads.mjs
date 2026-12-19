// scripts/fetch-its-roads.mjs
// Mapping ulang jaringan jalan dalam kampus ITS Surabaya +
// Tata ulang persebaran 40 Sensor LTPP dengan variasi lengkap (iri, nhpci, skor_R, peringkat, kondisi_01, tata_guna_lahan),
// 12 Billboard (status sewa, harga, revenue, crypto-ready), & 5 Zona Roadwork
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

// Bounding box area kampus ITS Sukolilo + Perumdos ITS + koridor penuh Jl. Raya ITS & Jl. Arief Rahman Hakim
const ITS_BBOX = {
  south: -7.2916,
  west: 112.7892,
  north: -7.2738,
  east: 112.8025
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
  'service',
  'road'
]);

const NON_VEHICLE_HIGHWAYS = new Set([
  'footway',
  'steps',
  'cycleway',
  'path',
  'corridor',
  'bridleway'
]);

// Daftar nama jalan luar kampus yang dihapus
const EXCLUDED_ROAD_PATTERNS = [
  /kejaw[ae]n\s+putih\s+tambak/i,
  /kejawan\s+gebang/i,
  /kh\.?\s*ahmad\s+dahlan/i,
  /keputih/i,
  /puri\s+sukolilo/i,
  /sukolilo\s+(barat|dian|regency|park|indah)/i,
  /rsgm/i,
  /hang\s+tuah/i,
  /wisma\s+permai/i,
  /tegal\s+mulyorejo/i,
  /mulyorejo/i,
  /kalisari/i,
  /kertajaya\s+indah\s+(timur|regency)/i,
  /^jalan\s+hidrodinamika$/i,
  /gebang\s+lor/i,
  /gebang\s+wetan/i
];

// Whitelist jalan utama & jalan internal ITS agar tidak pernah terpotong filter pinggir
const KEEP_ITS_ROAD_RE = /^(jalan\s+(raya\s+its|teknik|its|ilmu|despro|t\.?\s*komputer|bundaran\s+robotika)|bundaran\s+its|main\s*spine)/i;
const RAYA_ITS_RE = /jalan\s+raya\s+its|bundaran\s+its/i;
const ARH_NAME_RE = /arief\s+rahman\s+hakim/i;
const Q = 1e6;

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

function offsetPoint(lon, lat, headingDeg, sideOffsetM) {
  const perpRad = ((headingDeg + 90) * Math.PI) / 180;
  const dEast = Math.sin(perpRad) * sideOffsetM;
  const dNorth = Math.cos(perpRad) * sideOffsetM;
  const dLat = dNorth / 110574;
  const dLon = dEast / (111320 * Math.cos((lat * Math.PI) / 180));
  return [Number((lon + dLon).toFixed(6)), Number((lat + dLat).toFixed(6))];
}

// Hash deterministik (0..1) agar profil LTPP variatif namun konsisten tiap kali generate
function detRand01(seed) {
  let h = Math.imul((seed + 1) >>> 0, 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// Tentukan tata guna lahan realistis berdasarkan posisi & nama jalan kampus ITS
function inferLandUse(seg, idx) {
  const nm = String(seg.name || '').toLowerCase();
  if (/mesin|industri|elektro|kimia|kelautan|hidrodinamika|komputer|material|kapal/.test(nm)) return 'industri';
  if (/bundaran|danau|lansekap|robotika|taman|stadion|rektorat/.test(nm)) return 'rekreasi';
  if (/perumdos|permukiman|arsitektur|sipil|lingkungan|ilmu/.test(nm)) return 'permukiman';
  const zones = ['permukiman', 'industri', 'rekreasi', 'pertanian'];
  return zones[idx % zones.length];
}

function speedLimitForHighway(hw) {
  if (hw === 'primary' || hw === 'primary_link') return 50;
  if (hw === 'secondary' || hw === 'secondary_link') return 40;
  if (hw === 'tertiary' || hw === 'tertiary_link') return 35;
  return 25;
}

// Bangun 40 profil LTPP yang realistis (Baik, Sedang, Rusak Ringan, Rusak Berat) + ranking 1..40
function buildLtppSensors(chosenSensorSegs) {
  // Sebaran 40 segmen: 10 Baik, 12 Sedang, 10 Rusak Ringan, 8 Rusak Berat (diacak deterministik)
  const bands = [
    ...Array(10).fill([0.85, 1.45]),
    ...Array(12).fill([1.50, 2.15]),
    ...Array(10).fill([2.22, 2.95]),
    ...Array(8).fill([3.05, 3.65])
  ];

  // Shuffle deterministik pada urutan band agar sebaran kondisi merata di seluruh kampus
  for (let i = bands.length - 1; i > 0; i--) {
    const j = Math.floor(detRand01(i * 31 + 17) * (i + 1));
    [bands[i], bands[j]] = [bands[j], bands[i]];
  }

  const hwFactor = { primary: 1.0, secondary: 0.85, tertiary: 0.72, unclassified: 0.58, residential: 0.52, living_street: 0.45 };

  const rawSensors = chosenSensorSegs.map((seg, i) => {
    const [lo, hi] = bands[i % bands.length];
    const r1 = detRand01(i * 97 + seg.id * 13 + 5);
    const r2 = detRand01(i * 53 + seg.id * 29 + 11);

    const iri = Number((lo + (hi - lo) * r1).toFixed(2));
    const iriNorm = Math.max(0, Math.min(1, (iri - 0.7) / 3.0));

    const pci = Math.round(Math.max(25, Math.min(96, 98 - iriNorm * 68 + (r2 - 0.5) * 6)));
    const nhpci = Math.max(2, Math.min(10, Math.round(10 - iriNorm * 7.5 + (r2 - 0.5) * 0.8)));
    const rutting_mm = Number((1.6 + iriNorm * 11.8 + r2 * 1.4).toFixed(1));
    const kondisi_01 = iri < 1.5 ? 'Baik' : iri < 2.2 ? 'Sedang' : iri < 3.0 ? 'Rusak Ringan' : 'Rusak Berat';
    const tata_guna_lahan = inferLandUse(seg, i);
    const batas_kecepatan_kmh = speedLimitForHighway(seg.hw);

    const roadWeight = hwFactor[seg.hw] ?? 0.58;
    const rutNorm = Math.min(1, rutting_mm / 15);
    const nhpciRisk = (10 - nhpci) / 8;
    const skor_R = Number(
      Math.max(0.08, Math.min(0.98, 0.48 * iriNorm + 0.24 * nhpciRisk + 0.16 * rutNorm + 0.12 * roadWeight)).toFixed(3)
    );

    return {
      i,
      sid: `N-${String(i + 1).padStart(3, '0')}`,
      ltpp_id: `ITS-LTPP-${String(i + 1).padStart(2, '0')}`,
      seg: seg.name,
      seg_idx: seg.id,
      lon: seg.lon,
      lat: seg.lat,
      heading: seg.heading,
      r: 35,
      ltpp: {
        iri,
        pci,
        rutting_mm,
        nhpci,
        kondisi_01,
        skor_R,
        peringkat: 0,
        tata_guna_lahan,
        batas_kecepatan_kmh
      }
    };
  });

  // Urutkan peringkat 1..40 berdasarkan skor_R tertinggi (prioritas perbaikan tertinggi = Rank #1)
  const order = rawSensors
    .map((s, idx) => ({ idx, skor: s.ltpp.skor_R, iri: s.ltpp.iri }))
    .sort((a, b) => (b.skor - a.skor) || (b.iri - a.iri));
  order.forEach((item, rankIdx) => {
    rawSensors[item.idx].ltpp.peringkat = rankIdx + 1;
  });

  return rawSensors;
}

// Bangun garis batas selatan tepat sepanjang sisi selatan Jalan Arief Rahman Hakim dari data OSM
function buildArhSouthBoundary(ways) {
  const buckets = new Map();
  const binSize = 0.0002;

  for (const way of ways) {
    if (!way.tags?.name || !ARH_NAME_RE.test(way.tags.name)) continue;
    for (const pt of way.geometry) {
      if (pt.lon < ITS_BBOX.west || pt.lon > ITS_BBOX.east) continue;
      if (pt.lat < ITS_BBOX.south || pt.lat > ITS_BBOX.north) continue;
      const bin = Math.round(pt.lon / binSize);
      const prev = buckets.get(bin);
      if (!prev || pt.lat < prev.lat) {
        buckets.set(bin, { lon: pt.lon, lat: pt.lat });
      }
    }
  }

  const pts = [...buckets.values()].sort((a, b) => a.lon - b.lon);
  if (!pts.length) {
    return lon => -7.29035 + (lon - 112.7900) * -0.075;
  }

  return lon => {
    if (lon <= pts[0].lon) return pts[0].lat;
    if (lon >= pts[pts.length - 1].lon) return pts[pts.length - 1].lat;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (lon >= a.lon && lon <= b.lon) {
        const t = (lon - a.lon) / Math.max(1e-9, b.lon - a.lon);
        return a.lat + (b.lat - a.lat) * t;
      }
    }
    return pts[pts.length - 1].lat;
  };
}

// Bangun garis batas utara tepat sepanjang sisi utara koridor Jalan Raya ITS
function buildRayaItsNorthBoundary(ways) {
  const buckets = new Map();
  const binSize = 0.00025;

  for (const way of ways) {
    const isRayaIts = Boolean(way.tags?.name && /jalan\s+raya\s+its/i.test(way.tags.name));
    if (!isRayaIts) continue;
    for (const pt of way.geometry) {
      if (pt.lon < 112.7902 || pt.lon > ITS_BBOX.east) continue;
      if (pt.lat < -7.2775 || pt.lat > ITS_BBOX.north) continue;
      const bin = Math.round(pt.lon / binSize);
      const prev = buckets.get(bin);
      if (!prev || pt.lat > prev.lat) {
        buckets.set(bin, { lon: pt.lon, lat: pt.lat });
      }
    }
  }

  const pts = [...buckets.values()].sort((a, b) => a.lon - b.lon);
  if (!pts.length) {
    return lon => -7.27565 + (lon - 112.7902) * 0.215;
  }

  return lon => {
    if (lon <= pts[0].lon) return pts[0].lat;
    if (lon >= pts[pts.length - 1].lon) return pts[pts.length - 1].lat;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (lon >= a.lon && lon <= b.lon) {
        const t = (lon - a.lon) / Math.max(1e-9, b.lon - a.lon);
        return a.lat + (b.lat - a.lat) * t;
      }
    }
    return pts[pts.length - 1].lat;
  };
}

// Zona luar kampus yang harus dibuang (termasuk segmen tanpa nama di pinggir peta)
function isExcludedZone(lat, lon, tags = {}, arhLatAt = null, northLatAt = null) {
  const name = tags?.name || '';
  const isArh = Boolean(name && ARH_NAME_RE.test(name));
  const isRayaIts = Boolean(name && RAYA_ITS_RE.test(name));
  const isRoundabout = tags?.junction === 'roundabout';

  // 0. Kertajaya Indah Regency & bundaran kecilnya di selatan Bundaran ITS
  if (lon < 112.79055 && lat < -7.27968 && lat > -7.2855) return true;

  // 1. Batas selatan Jl. Arief Rahman Hakim berlaku ketat untuk semua jalan non-ARH
  if (!isArh && arhLatAt) {
    const arhLat = arhLatAt(lon);
    if (lat < arhLat - 0.00004) return true;
  }

  // 2. Batas utara Jl. Raya ITS: hapus cabang buntu ke utara & akses ke Jl. Kalisari Damen / Pasar Krempyeng
  if (!isRayaIts && northLatAt && lon >= 112.7902) {
    const maxNorthLat = northLatAt(lon);
    const tol = isRoundabout ? 0.00035 : 0.00007;
    if (lat > maxNorthLat + tol) return true;
  }

  const isProtectedItsRoad = Boolean(
    (name && KEEP_ITS_ROAD_RE.test(name)) ||
    isRoundabout
  );

  // Jalan internal ITS yang masuk whitelist tidak dipotong oleh zona permukiman luar
  if (isProtectedItsRoad) {
    if (lon > 112.8022 && lat > -7.2765) return true;
    return false;
  }

  // 3. Timur laut: blok permukiman Kejawan/Kejawen Putih Tambak
  if (lon > 112.79965 && lat > -7.2793) return true;

  // 4. Barat: jalan perumahan Blok P / XVIII di sebelah barat Jalan Raya ITS
  if (lon < 112.78975 && lat > -7.27935) return true;

  // 5. Barat tengah: potongan jalan buntu di luar tepi barat
  if (lon < 112.7901 && lat < -7.28415 && lat > -7.2896) return true;

  // 6. Tenggara: blok permukiman Keputih, Kejawan Gebang, Jl. Hidrodinamika luar, & Jl. KH. Ahmad Dahlan
  if (lat < -7.2870 && lon > 112.79775) return true;
  if (lat < -7.28445 && lat >= -7.2870) {
    const seLonLimit = lat > -7.2862
      ? 112.80025 + ((lat - (-7.28445)) / (-7.2862 - (-7.28445))) * (112.79976 - 112.80025)
      : 112.79955;
    if (lon > seLonLimit) return true;
  }

  return false;
}

function isInsideITS(lat, lon, tags = {}, arhLatAt = null, northLatAt = null) {
  if (
    lat < ITS_BBOX.south ||
    lat > ITS_BBOX.north ||
    lon < ITS_BBOX.west ||
    lon > ITS_BBOX.east
  ) {
    return false;
  }
  return !isExcludedZone(lat, lon, tags, arhLatAt, northLatAt);
}

function selectEvenlySpaced(candidates, count, minDistanceM = 55, existing = []) {
  const selected = [];
  const pool = [...candidates];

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
      minDistanceM *= 0.75;
      if (minDistanceM < 15) break;
      continue;
    }

    selected.push(pool.splice(bestIdx, 1)[0]);
  }

  return selected;
}

function isDriveableWay(tags) {
  const hw = tags?.highway;
  if (!hw) return false;

  const isRoundabout = tags.junction === 'roundabout';
  const isProtectedIts = Boolean(tags.name && KEEP_ITS_ROAD_RE.test(tags.name));

  // Buang jalan luar kampus berdasarkan nama (kecuali bundaran utama koridor ITS)
  if (!isRoundabout && !isProtectedIts && tags.name && EXCLUDED_ROAD_PATTERNS.some(re => re.test(tags.name))) {
    return false;
  }

  if (ALLOWED_HIGHWAYS.has(hw)) return true;

  // Sertakan Main Spine ITS / jalan kampus utama & jembatan dalam kampus
  const isMainSpine = Boolean(tags.name && /main\s*spine|jembatan|bridge/i.test(tags.name));
  const isBridge = Boolean(tags.bridge && tags.bridge !== 'no');
  if (isMainSpine && !NON_VEHICLE_HIGHWAYS.has(hw)) return true;
  if (isBridge && !NON_VEHICLE_HIGHWAYS.has(hw)) return true;
  return false;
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
      nodes.set(id, { id, lat, lon });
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

    if (!isDriveableWay(tags)) continue;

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
  console.log(`Mengambil data jalan ITS dari OSM API v0.6...`);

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

// Sambung otomatis celah pendek (<= 10 m) pada ujung jalan buntu / gerbang di dalam kampus
function stitchNearbyDeadEnds(rawPacked, rawMeta, nodeCoords, getHwIdx, getNmIdx, arhLatAt, northLatAt) {
  const adj = new Map();
  const addAdj = (u, v) => {
    if (!adj.has(u)) adj.set(u, new Set());
    if (!adj.has(v)) adj.set(v, new Set());
    adj.get(u).add(v);
    adj.get(v).add(u);
  };
  for (const seg of rawPacked) addAdj(seg[5], seg[6]);

  const isWithinHops = (start, target, maxHops = 3) => {
    if (start === target) return true;
    const seen = new Set([start]);
    let frontier = [start];
    for (let h = 0; h < maxHops && frontier.length; h++) {
      const next = [];
      for (const u of frontier) {
        for (const v of adj.get(u) || []) {
          if (v === target) return true;
          if (!seen.has(v)) {
            seen.add(v);
            next.push(v);
          }
        }
      }
      frontier = next;
    }
    return false;
  };

  const allNodes = [...nodeCoords.entries()];
  const hi = getHwIdx('unclassified');
  const ni = getNmIdx('Jalan ITS (connector)');
  let stitched = 0;

  for (const [u, posU] of allNodes) {
    const degU = adj.get(u)?.size || 0;
    if (degU !== 1) continue;
    if (arhLatAt && posU.lat < arhLatAt(posU.lon) + 0.00012) continue;
    if (northLatAt && posU.lon >= 112.7902 && posU.lat > northLatAt(posU.lon) - 0.00005) continue;

    let bestV = null;
    let bestPos = null;
    let bestDist = 10.5;

    for (const [v, posV] of allNodes) {
      if (v === u) continue;
      if (Math.abs(posU.lat - posV.lat) > 0.00012 || Math.abs(posU.lon - posV.lon) > 0.00012) continue;
      const d = haversineM(posU.lat, posU.lon, posV.lat, posV.lon);
      if (d < 0.8 || d >= bestDist) continue;
      if (isWithinHops(u, v, 3)) continue;
      bestDist = d;
      bestV = v;
      bestPos = posV;
    }

    if (bestV !== null) {
      const pts = [[posU.lon, posU.lat], [bestPos.lon, bestPos.lat]];
      const qx0 = Math.round(pts[0][0] * Q), qy0 = Math.round(pts[0][1] * Q);
      const qx1 = Math.round(pts[1][0] * Q), qy1 = Math.round(pts[1][1] * Q);
      const xy = [qx0, qy0, qx1 - qx0, qy1 - qy0];
      const len10 = Math.max(10, Math.round(bestDist * 10));
      const iri10 = 13;
      const heading = Number(bearingDeg(pts[0][0], pts[0][1], pts[1][0], pts[1][1]).toFixed(1));

      rawPacked.push([hi, ni, len10, 1, 0, u, bestV, iri10, ...xy]);
      rawMeta.push({
        id: rawMeta.length,
        name: 'Jalan ITS (connector)',
        hw: 'unclassified',
        isBridge: false,
        length: bestDist,
        lon: (pts[0][0] + pts[1][0]) / 2,
        lat: (pts[0][1] + pts[1][1]) / 2,
        heading,
        pts
      });
      addAdj(u, bestV);
      stitched++;
    }
  }

  return stitched;
}

// Pangkas cabang buntu (dead-end stub) yang menjorok ke utara di koridor Jl. Raya ITS & sekitar Bundaran ITS
function pruneNorthernBoundaryStubs(rawPacked, rawMeta, northLatAt) {
  const removed = new Set();
  let totalRemoved = 0;

  for (let pass = 0; pass < 6; pass++) {
    const deg = new Map();
    for (let i = 0; i < rawPacked.length; i++) {
      if (removed.has(i)) continue;
      const u = rawPacked[i][5], v = rawPacked[i][6];
      deg.set(u, (deg.get(u) || 0) + 1);
      deg.set(v, (deg.get(v) || 0) + 1);
    }

    let removedThisPass = 0;
    for (let i = 0; i < rawPacked.length; i++) {
      if (removed.has(i)) continue;
      const u = rawPacked[i][5], v = rawPacked[i][6];
      const du = deg.get(u) || 0, dv = deg.get(v) || 0;
      if (du !== 1 && dv !== 1) continue;

      const meta = rawMeta[i];
      const pts = meta.pts;
      if (!pts || pts.length < 2) continue;

      let tip, base;
      if (du === 1 && dv > 1) {
        tip = pts[0];
        base = pts[pts.length - 1];
      } else if (dv === 1 && du > 1) {
        tip = pts[pts.length - 1];
        base = pts[0];
      } else {
        tip = pts[0][1] >= pts[pts.length - 1][1] ? pts[0] : pts[pts.length - 1];
        base = tip === pts[0] ? pts[pts.length - 1] : pts[0];
      }

      const northRef = northLatAt ? northLatAt(tip[0]) : -7.2756;
      const inNorthCorridor = tip[1] >= northRef - 0.00065;
      const nearBundaran = tip[0] < 112.7935 && tip[1] > -7.2802;
      if (!inNorthCorridor && !nearBundaran) continue;

      const pointsNorth = tip[1] > base[1] + 0.00003;
      const tipAboveNorth = tip[1] > northRef - 0.00003;
      const isShortBundaranStub = nearBundaran && meta.length < 25;

      if ((pointsNorth && meta.length < 180) || (tipAboveNorth && meta.length < 180) || isShortBundaranStub) {
        removed.add(i);
        removedThisPass++;
        totalRemoved++;
      }
    }

    if (!removedThisPass) break;
  }

  if (!totalRemoved) return { packed: rawPacked, meta: rawMeta, pruned: 0 };

  const packed = [];
  const meta = [];
  for (let i = 0; i < rawPacked.length; i++) {
    if (removed.has(i)) continue;
    packed.push(rawPacked[i]);
    meta.push({ ...rawMeta[i], id: packed.length - 1 });
  }
  return { packed, meta, pruned: totalRemoved };
}

// Hapus potongan/fragmen jalan kecil yang terisolasi dari jaringan utama kampus ITS
function filterConnectedMainNetwork(rawPacked, rawMeta) {
  const adj = new Map();
  const addEdge = (u, v, segIdx) => {
    if (!adj.has(u)) adj.set(u, []);
    if (!adj.has(v)) adj.set(v, []);
    adj.get(u).push({ to: v, segIdx });
    adj.get(v).push({ to: u, segIdx });
  };

  for (let i = 0; i < rawPacked.length; i++) {
    const from = rawPacked[i][5];
    const to = rawPacked[i][6];
    addEdge(from, to, i);
  }

  const visitedNodes = new Set();
  const components = [];

  for (const startNode of adj.keys()) {
    if (visitedNodes.has(startNode)) continue;
    const queue = [startNode];
    visitedNodes.add(startNode);
    const segSet = new Set();

    while (queue.length) {
      const u = queue.shift();
      for (const edge of adj.get(u) || []) {
        segSet.add(edge.segIdx);
        if (!visitedNodes.has(edge.to)) {
          visitedNodes.add(edge.to);
          queue.push(edge.to);
        }
      }
    }

    let totalLen = 0;
    for (const idx of segSet) totalLen += rawMeta[idx].length;
    components.push({ segs: segSet, totalLen });
  }

  components.sort((a, b) => b.segs.size - a.segs.size);
  if (!components.length) return { packed: rawPacked, meta: rawMeta, dropped: 0 };

  const keepIndices = new Set();
  components.forEach((comp, idx) => {
    if (idx === 0 || (comp.segs.size >= 8 && comp.totalLen >= 400)) {
      for (const sIdx of comp.segs) keepIndices.add(sIdx);
    }
  });

  const packed = [];
  const meta = [];
  for (let i = 0; i < rawPacked.length; i++) {
    if (!keepIndices.has(i)) continue;
    const newId = packed.length;
    packed.push(rawPacked[i]);
    meta.push({ ...rawMeta[i], id: newId });
  }

  return { packed, meta, dropped: rawPacked.length - packed.length };
}

async function main() {
  const ways = await fetchWays();
  console.log(`Ditemukan ${ways.length} way jalan & jembatan di area ITS.`);

  const arhLatAt = buildArhSouthBoundary(ways);
  const northLatAt = buildRayaItsNorthBoundary(ways);

  const nodeUseCount = new Map();
  for (const way of ways) {
    const seenInWay = new Set();
    for (const pt of way.geometry) {
      if (seenInWay.has(pt.id)) continue;
      seenInWay.add(pt.id);
      nodeUseCount.set(pt.id, (nodeUseCount.get(pt.id) || 0) + 1);
    }
  }

  const hwList = [];
  const hwMap = new Map();
  const getHwIdx = hw => {
    const norm = (hw === 'service' || hw === 'road' || hw === 'pedestrian') ? 'unclassified' : hw;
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
  const nodeCoords = new Map();
  let nextNodeId = 1;
  const getNodeId = (lon, lat) => {
    const key = `${Math.round(lon * 1e5)}_${Math.round(lat * 1e5)}`;
    if (!nodeIdMap.has(key)) {
      const nid = nextNodeId++;
      nodeIdMap.set(key, nid);
      nodeCoords.set(nid, { lon, lat });
    }
    return nodeIdMap.get(key);
  };

  const rawPacked = [];
  const rawMeta = [];

  for (const way of ways) {
    const hw = way.tags?.highway || 'unclassified';
    const isBridge = Boolean(way.tags?.bridge && way.tags.bridge !== 'no');
    const isArhWay = Boolean(way.tags?.name && ARH_NAME_RE.test(way.tags.name));
    const isRayaItsWay = Boolean(way.tags?.name && RAYA_ITS_RE.test(way.tags.name));
    const isRoundabout = way.tags?.junction === 'roundabout';
    const baseName = way.tags?.name || (isBridge ? 'Jembatan ITS' : `Jalan ITS (${hw})`);
    const name = isBridge && !/jembatan|bridge/i.test(baseName) ? `${baseName} (Bridge)` : baseName;
    const lanes = Math.max(1, parseInt(way.tags?.lanes || (hw === 'service' ? '1' : '2'), 10) || 2);
    const ow = way.tags?.oneway === 'yes' ? 1 : 0;

    const chunks = [];
    let current = [];
    for (let i = 0; i < way.geometry.length; i++) {
      const pt = way.geometry[i];
      if (!isInsideITS(pt.lat, pt.lon, way.tags, arhLatAt, northLatAt)) {
        if (current.length >= 2) chunks.push(current);
        current = [];
        continue;
      }
      current.push(pt);
      const isJunction = i > 0 && i < way.geometry.length - 1 && (nodeUseCount.get(pt.id) || 0) > 1;
      if (isJunction && current.length >= 2) {
        chunks.push(current);
        current = [pt];
      }
    }
    if (current.length >= 2) chunks.push(current);

    for (const chunk of chunks) {
      const pts = chunk.map(p => [Number(p.lon.toFixed(6)), Number(p.lat.toFixed(6))]);
      if (pts.length < 2) continue;

      const midPt = pts[Math.floor(pts.length / 2)];

      if (!isArhWay) {
        const arhLatMid = arhLatAt(midPt[0]);
        if (midPt[1] < arhLatMid - 0.000015) continue;
        const minLatChunk = Math.min(...pts.map(p => p[1]));
        if (minLatChunk < arhLatMid - 0.000045) continue;
      }

      if (!isRayaItsWay && !isRoundabout && midPt[0] >= 112.7902) {
        const northLatMid = northLatAt(midPt[0]);
        const maxLatChunk = Math.max(...pts.map(p => p[1]));
        if (midPt[1] > northLatMid + 0.00003 || maxLatChunk > northLatMid + 0.00008) continue;
      }

      let lengthM = 0;
      for (let i = 1; i < pts.length; i++) {
        lengthM += haversineM(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]);
      }

      if (lengthM < 0.5) continue;

      const hi = getHwIdx(hw);
      const ni = getNmIdx(name);
      const len10 = Math.max(5, Math.round(lengthM * 10));
      const from = getNodeId(pts[0][0], pts[0][1]);
      const to = getNodeId(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      const iri10 = Math.round((0.9 + detRand01(rawPacked.length * 19 + 3) * 2.4) * 10);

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

      rawPacked.push([hi, ni, len10, lanes, ow, from, to, iri10, ...xy]);
      rawMeta.push({
        id: rawMeta.length,
        name,
        hw,
        isBridge,
        length: lengthM,
        lon,
        lat,
        heading,
        pts
      });
    }
  }

  const stitchedCount = stitchNearbyDeadEnds(rawPacked, rawMeta, nodeCoords, getHwIdx, getNmIdx, arhLatAt, northLatAt);
  const { packed: prunedPacked, meta: prunedMeta, pruned } = pruneNorthernBoundaryStubs(rawPacked, rawMeta, northLatAt);
  const { packed: packedSegments, meta: metaSegments, dropped } = filterConnectedMainNetwork(prunedPacked, prunedMeta);
  const bridgeCount = metaSegments.filter(m => m.isBridge).length;

  const prioritized = [...metaSegments].sort((a, b) => b.length - a.length);

  // 1. 40 Sensor LTPP dengan jarak minimum 110 meter + atribut LTPP lengkap (iri, nhpci, skor_R, peringkat, kondisi_01, tata_guna_lahan)
  const chosenSensorSegs = selectEvenlySpaced(prioritized, 40, 110);
  const sensors = buildLtppSensors(chosenSensorSegs);

  // Sinkronkan nilai IRI segmen di segments.min.json dengan nilai LTPP sensor
  for (const s of sensors) {
    if (packedSegments[s.seg_idx]) {
      packedSegments[s.seg_idx][7] = Math.round(s.ltpp.iri * 10);
    }
  }

  // 2. 12 Billboard dengan status sewa, harga, revenue, dan kesiapan pembayaran Crypto
  const sensorSegIds = new Set(chosenSensorSegs.map(s => s.id));
  const billboardCandidates = prioritized.filter(s => s.length >= 45 && !s.isBridge && !sensorSegIds.has(s.id));
  const chosenBillboards = selectEvenlySpaced(
    billboardCandidates.length >= 12 ? billboardCandidates : prioritized,
    12,
    110
  );

  const rentedLabels = [
    'ITS SMART CAMPUS',
    'BANK JATIM DIGITAL',
    'TELKOMSEL 5G ITS',
    'EV SHUTTLE CAMPUS',
    'DIGITAL TWIN ACTIVE'
  ];

  const billboards = chosenBillboards.map((seg, i) => {
    const side = i % 2 === 0 ? 6.5 : -6.5;
    const [bLon, bLat] = offsetPoint(seg.lon, seg.lat, seg.heading, side);

    const isRented = i % 2 === 0;
    const monthlyPriceIdr = 2500000 + (i % 4) * 750000;
    const monthlyPriceUsdc = Number((monthlyPriceIdr / 16000).toFixed(2));
    const monthsActive = isRented ? 2 + (i % 5) : 0;

    return {
      id: `BB-${String(i + 1).padStart(2, '0')}`,
      seg_idx: seg.id,
      seg: seg.name,
      lon: bLon,
      lat: bLat,
      heading: (seg.heading + 180) % 360,
      side_offset_m: side,
      label: isRented ? rentedLabels[i % rentedLabels.length] : 'AVAILABLE FOR RENT',
      rental: {
        status: isRented ? 'RENTED' : 'AVAILABLE',
        tenant: isRented ? rentedLabels[i % rentedLabels.length] : null,
        monthly_price_idr: monthlyPriceIdr,
        monthly_price_usdc: monthlyPriceUsdc,
        accepted_crypto: ['USDC', 'ETH', 'SOL'],
        months_active: monthsActive,
        total_revenue_idr: isRented ? monthlyPriceIdr * monthsActive : 0,
        total_revenue_usdc: isRented ? Number((monthlyPriceUsdc * monthsActive).toFixed(2)) : 0,
        wallet_receiver: null
      }
    };
  });

  // 3. 5 Zona Roadwork diprioritaskan pada segmen dengan peringkat kerusakan tertinggi
  const worstSensors = [...sensors]
    .sort((a, b) => a.ltpp.peringkat - b.ltpp.peringkat)
    .map(s => metaSegments[s.seg_idx])
    .filter(seg => seg && seg.length >= 40 && !seg.isBridge);
  const chosenRoadworks = selectEvenlySpaced(worstSensors, 5, 160, chosenBillboards);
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

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const packedOutput = { q: Q, hw: hwList, nm: nmList, s: packedSegments };

  fs.writeFileSync(path.join(DATA_DIR, 'segments.min.json'), JSON.stringify(packedOutput), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'sensors.json'), JSON.stringify(sensors, null, 2), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'billboards.json'), JSON.stringify(billboards, null, 2), 'utf8');
  fs.writeFileSync(path.join(DATA_DIR, 'roadworks.json'), JSON.stringify(roadworks, null, 2), 'utf8');

  const iriMin = Math.min(...sensors.map(s => s.ltpp.iri));
  const iriMax = Math.max(...sensors.map(s => s.ltpp.iri));
  const rMin = Math.min(...sensors.map(s => s.ltpp.skor_R));
  const rMax = Math.max(...sensors.map(s => s.ltpp.skor_R));

  console.log('Berhasil memperbarui data Digital Twin ITS:');
  console.log(`- ${packedSegments.length} segmen jalan terhubung (${bridgeCount} jembatan, ${stitchedCount} celah disambung, ${pruned} stub utara dipangkas, ${dropped} fragmen terputus dibuang) -> data/segments.min.json`);
  console.log(`- ${sensors.length} sensor LTPP (IRI ${iriMin}–${iriMax}, skor_R ${rMin}–${rMax}, Rank #1–#${sensors.length}) -> data/sensors.json`);
  console.log(`- ${billboards.length} billboard -> data/billboards.json`);
  console.log(`- ${roadworks.length} zona roadwork (prioritas peringkat teratas) -> data/roadworks.json`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});