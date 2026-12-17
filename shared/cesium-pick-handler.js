/**
 * shared/cesium-pick-handler.js
 * Memperbaiki bug klik model 3D sensor & billboard di CesiumJS yang melempar kamera keluar bumi.
 * - Mematikan default trackedEntity / InfoBox auto-zoom Cesium yang bermasalah pada model 3D
 * - Menangani klik kiri pada Sensor (N-xxx) & Billboard (BB-xx) secara akurat
 * - Menyediakan helper flyToSafe() agar kamera selalu berada di ketinggian aman di atas kampus ITS
 */
import { showBillboardPopup } from './billboard-ui.js';

/**
 * Terbang ke koordinat [lon, lat] dengan jarak aman (tidak pernah keluar bumi)
 */
export function flyToSafe(viewer, Cesium, lon, lat, heightM = 140, pitchDeg = -45) {
  if (!viewer || !Cesium) return;
  const nLon = Number(lon);
  const nLat = Number(lat);
  if (!Number.isFinite(nLon) || !Number.isFinite(nLat)) return;

  viewer.trackedEntity = undefined;
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(nLon, nLat, Math.max(40, heightM)),
    orientation: {
      heading: viewer.camera.heading,
      pitch: Cesium.Math.toRadians(pitchDeg),
      roll: 0.0
    },
    duration: 0.9
  });
}

/**
 * Mengambil data objek dari hasil scene.pick() (mendukung Entity, Model, maupun Primitive)
 */
function extractPickedData(picked) {
  if (!picked) return null;

  // 1. Jika berupa Cesium.Entity
  if (picked.id && typeof picked.id === 'object') {
    const entity = picked.id;
    const props = entity.properties ? entity.properties.getValue?.() || entity.properties : {};
    return {
      entity,
      id: entity.id || props.id || '',
      name: entity.name || props.name || '',
      meta: props.meta || entity._meta || entity.meta || null,
      kind: props.kind || entity._kind || entity.kind || null
    };
  }

  // 2. Jika berupa string ID langsung
  if (typeof picked.id === 'string') {
    return {
      entity: null,
      id: picked.id,
      name: picked.id,
      meta: null,
      kind: null
    };
  }

  // 3. Jika berupa Primitive / Model dengan properti kustom
  if (picked.primitive) {
    const prim = picked.primitive;
    return {
      entity: null,
      id: prim.id || '',
      name: prim.name || '',
      meta: prim._meta || prim.meta || null,
      kind: prim._kind || prim.kind || null
    };
  }

  return null;
}

/**
 * Pasang handler klik aman untuk Sensor & Billboard pada Cesium Viewer.
 *
 * @param {Cesium.Viewer} viewer
 * @param {typeof Cesium} Cesium
 * @param {Object} opts
 * @param {Array} [opts.sensors=[]] - Array dari data/sensors.json
 * @param {Array} [opts.billboards=[]] - Array dari data/billboards.json
 * @param {Function} [opts.onSelectSensor] - Callback(sensorObj) saat sensor diklik
 * @param {Function} [opts.onSelectBillboard] - Callback(billboardObj) saat billboard diklik
 * @param {Function} [opts.onRentWithCrypto] - Hook async(bb, token) untuk pembayaran crypto
 * @param {Function} [opts.onBillboardUpdated] - Callback(bb) setelah status sewa berubah
 * @returns {Cesium.ScreenSpaceEventHandler}
 */
export function attachSafePickHandler(viewer, Cesium, opts = {}) {
  const {
    sensors = [],
    billboards = [],
    onSelectSensor,
    onSelectBillboard,
    onRentWithCrypto,
    onBillboardUpdated
  } = opts;

  const sensorById = new Map(sensors.map(s => [s.sid, s]));
  const billboardById = new Map(billboards.map(b => [b.id, b]));

  // --- MATIKAN PERILAKU BAWAAN CESIUM YANG MELEMPAR KAMERA KELUAR BUMI ---
  viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
  viewer.screenSpaceEventHandler.removeInputAction(Cesium.ScreenSpaceEventType.LEFT_CLICK);
  viewer.trackedEntity = undefined;
  viewer.selectedEntity = undefined;

  // Jaga agar kamera tidak pernah zoom keluar terlalu jauh / menembus tanah
  if (viewer.scene?.screenSpaceCameraController) {
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 15;
    viewer.scene.screenSpaceCameraController.maximumZoomDistance = 15000;
  }

  const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

  handler.setInputAction(movement => {
    const picked = viewer.scene.pick(movement.position);
    if (!Cesium.defined(picked)) {
      return;
    }

    const info = extractPickedData(picked);
    if (!info) return;

    const rawId = String(info.id || info.name || '');

    // Pastikan tidak pernah memicu trackedEntity bawaan Cesium
    viewer.trackedEntity = undefined;
    viewer.selectedEntity = undefined;

    // 1. Cek apakah yang diklik adalah BILLBOARD
    const bbMatch =
      (info.kind === 'billboard' && info.meta) ||
      billboardById.get(rawId) ||
      billboards.find(b => rawId.includes(b.id));

    if (bbMatch) {
      if (typeof onSelectBillboard === 'function') onSelectBillboard(bbMatch);
      showBillboardPopup(bbMatch, {
        onRentWithCrypto,
        onStatusUpdated: onBillboardUpdated
      });
      return;
    }

    // 2. Cek apakah yang diklik adalah SENSOR LTPP
    const senMatch =
      (info.kind === 'sensor' && info.meta) ||
      sensorById.get(rawId) ||
      sensors.find(s => rawId.includes(s.sid));

    if (senMatch) {
      if (typeof onSelectSensor === 'function') {
        onSelectSensor(senMatch);
      }
      return;
    }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // Opsional: Double-click pada model 3D langsung flyTo dengan ketinggian aman (tidak keluar bumi)
  handler.setInputAction(movement => {
    const picked = viewer.scene.pick(movement.position);
    if (!Cesium.defined(picked)) return;
    const info = extractPickedData(picked);
    if (!info) return;

    const rawId = String(info.id || info.name || '');
    const target =
      (info.meta && Number.isFinite(info.meta.lon) ? info.meta : null) ||
      billboardById.get(rawId) ||
      sensorById.get(rawId) ||
      billboards.find(b => rawId.includes(b.id)) ||
      sensors.find(s => rawId.includes(s.sid));

    if (target && Number.isFinite(target.lon) && Number.isFinite(target.lat)) {
      flyToSafe(viewer, Cesium, target.lon, target.lat, 120, -45);
    }
  }, Cesium.ScreenSpaceEventType.LEFT_DOUBLE_CLICK);

  return handler;
}