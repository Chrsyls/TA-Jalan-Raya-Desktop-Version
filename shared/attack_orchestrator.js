/**
 * shared/attack_orchestrator.js
 * Seeded Stochastic Random Event Generator (P1 - P6) & Serious Game State Tracker
 * Sinkron dengan format indeks sensor (0..39) dan kode serangan P1-P6 di cryptospatial.js
 * serta engine.mjs (Node.js desktop engine).
 */

export const ATTACK_DEFS = {
  P1: { code: 'P1', name: 'Edited after signing', expectedStatus: 2, weight: 0.22 },
  P2: { code: 'P2', name: 'Cloned sensor, wrong place', expectedStatus: 4, weight: 0.20 },
  P3: { code: 'P3', name: 'Unregistered identity', expectedStatus: 1, weight: 0.16 },
  P4: { code: 'P4', name: 'Replayed message', expectedStatus: 3, weight: 0.16 },
  P5: { code: 'P5', name: 'Wrong segment id', expectedStatus: 5, weight: 0.14 },
  P6: { code: 'P6', name: 'Stolen key (known limit)', expectedStatus: 0, weight: 0.12 },
};

// Mulberry32 Seeded PRNG agar skenario random event bersifat reproducible untuk pengujian skripsi
function createSeededRNG(seed = 42) {
  let state = seed >>> 0;
  return {
    next() {
      state += 0x6d2b79f5;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    uniform(min, max) { return min + (max - min) * this.next(); },
    choice(arr) { return arr[Math.floor(this.next() * arr.length)]; },
    expovariate(lambda) { return -Math.log(Math.max(1e-7, this.next())) / lambda; }
  };
}

export class RandomAttackOrchestrator {
  /**
   * Mendukung dua pola inisialisasi:
   * - new RandomAttackOrchestrator({ seed, lambda, targetSamples })
   * - new RandomAttackOrchestrator(reg, { seed, lambda, targetSamples })
   */
  constructor(regOrOpts = {}, maybeOpts = {}) {
    const isRegArray = Array.isArray(regOrOpts);
    this.reg = isRegArray ? regOrOpts : null;
    const opts = isRegArray ? (maybeOpts || {}) : (regOrOpts || {});

    const { seed = 42, lambda = 0.22, targetSamples = 2000 } = opts;

    this.seed = seed;
    this.lambda = lambda;
    this.rng = createSeededRNG(seed);
    this.enabled = true; // Mode Random Event aktif secara default

    this.simTime = 0;
    this.nextTriggerTime = this._sampleNext(2.0);
    this.cooldownUntil = { P1: 0, P2: 0, P3: 0, P4: 0, P5: 0, P6: 0 };
    this.eventSeq = 0;

    // State Serious Game (Data Harvesting & Operator Defense)
    this.targetSamples = targetSamples;
    this.validSamplesCollected = 0;
    this.corruptedSamplesIngested = 0; // Serangan lolos (mis. P6) sebelum sensor diisolasi
    this.threatsMitigated = 0;
    this.isolatedSensors = new Set(); // Set berisi indeks sensor (0..39) yang dikarantina pemain
    this.activeAlerts = []; // Alert aktif untuk HUD Serious Game
    this.activeThreats = new Map(); // Map<sensorIdx, { type, expiresAt }> untuk engine.mjs
    this.datasetLogs = [];  // Rekaman dataset berlabel untuk diekspor ke CSV
  }

  get integrityScore() {
    const totalIngested = this.validSamplesCollected + this.corruptedSamplesIngested;
    return totalIngested > 0
      ? +((this.validSamplesCollected / totalIngested) * 100).toFixed(1)
      : 100.0;
  }

  get collectedSamples() {
    return this.validSamplesCollected;
  }

  reset(seed = this.seed) {
    this.seed = seed;
    this.rng = createSeededRNG(seed);
    this.simTime = 0;
    this.nextTriggerTime = this._sampleNext(1.5);
    this.cooldownUntil = { P1: 0, P2: 0, P3: 0, P4: 0, P5: 0, P6: 0 };
    this.eventSeq = 0;
    this.validSamplesCollected = 0;
    this.corruptedSamplesIngested = 0;
    this.threatsMitigated = 0;
    this.isolatedSensors.clear();
    this.activeAlerts = [];
    this.activeThreats.clear();
    this.datasetLogs = [];
  }

  _sampleNext(baseTime) {
    const delta = this.rng.expovariate(this.lambda);
    return baseTime + Math.max(2.5, Math.min(delta, 14.0));
  }

  toggleIsolateSensor(sensorIdx) {
    if (this.isolatedSensors.has(sensorIdx)) {
      this.isolatedSensors.delete(sensorIdx);
      return false;
    } else {
      this.isolatedSensors.add(sensorIdx);
      this.threatsMitigated++;
      return true;
    }
  }

  /**
   * Mengevaluasi trigger random event P1-P6 pada setiap tick simulasi (digunakan LocalCrypto)
   * @param {number} dt - Delta time dalam detik
   * @param {Array} reg - Daftar registrasi 40 sensor LTPP
   * @param {Array} attackQueue - Referensi ke array `this.attacks` milik LocalCrypto
   * @returns {Object|null} Event baru jika terpicu
   */
  tick(dt, reg, attackQueue) {
    const list = reg || this.reg;
    if (!this.enabled || !list || !list.length) return null;
    this.simTime += dt;

    // Bersihkan alert lama (> 15 detik) & activeThreats kedaluwarsa
    this.activeAlerts = this.activeAlerts.filter(a => this.simTime - a.time < 15);
    const now = Date.now();
    for (const [k, v] of this.activeThreats.entries()) {
      if (v.expiresAt && now > v.expiresAt) this.activeThreats.delete(k);
    }

    if (this.simTime < this.nextTriggerTime) return null;
    this.nextTriggerTime = this._sampleNext(this.simTime);

    // Pilih kandidat serangan yang tidak sedang cooldown
    const candidates = Object.keys(ATTACK_DEFS).filter(p => this.simTime >= this.cooldownUntil[p]);
    if (!candidates.length) return null;

    // Weighted random selection
    const weights = candidates.map(p => ATTACK_DEFS[p].weight);
    const totalW = weights.reduce((a, b) => a + b, 0);
    let r = this.rng.next() * totalW;
    let chosen = candidates[candidates.length - 1];
    for (let k = 0; k < candidates.length; k++) {
      r -= weights[k];
      if (r <= 0) { chosen = candidates[k]; break; }
    }

    // Pilih sensor yang aktif (tidak sedang diisolasi operator)
    const activeIndices = list.map((_, idx) => idx).filter(idx => !this.isolatedSensors.has(idx));
    if (!activeIndices.length) return null;
    const targetIdx = this.rng.choice(activeIndices);
    const targetRec = list[targetIdx];

    if (Array.isArray(attackQueue)) {
      attackQueue.push([chosen, targetIdx]);
    }
    this.activeThreats.set(targetIdx, { type: chosen, expiresAt: now + 8000 });
    this.cooldownUntil[chosen] = this.simTime + 7.5;
    this.eventSeq++;

    const evt = {
      id: `EVT-${String(this.eventSeq).padStart(3, '0')}`,
      code: chosen,
      name: ATTACK_DEFS[chosen].name,
      sensorIdx: targetIdx,
      sid: targetRec.sid,
      seg: targetRec.seg,
      time: +this.simTime.toFixed(1),
    };
    this.activeAlerts.unshift(evt);
    if (this.activeAlerts.length > 8) this.activeAlerts.pop();
    return evt;
  }

  /**
   * Wrapper untuk sim/engine.mjs:
   * orchestrator.step(dt, (type, idx) => pool.attack(type, idx))
   */
  step(dt, onAttack) {
    if (!dt || dt <= 0) return null;
    const tempQueue = [];
    const evt = this.tick(dt, this.reg, tempQueue);
    if (evt && typeof onAttack === 'function') {
      onAttack(evt.code, evt.sensorIdx);
    }
    return evt;
  }

  /**
   * Mencatat hasil pemrosesan setiap baris sensor ke dataset penelitian & memperbarui skor Serious Game
   */
  recordRow(regRec, row, verifyLatencyMs = 0) {
    // Format row: [i, v, vol, statusCode, spd, dist, atkNum, iri, nhpci, skorR, isRw, lon?, lat?]
    const [i, v, vol, statusCode, spd, dist, atkNum, iri, nhpci, skorR, isRw] = row;
    const groundTruth = atkNum > 0 ? `P${atkNum}` : 'NORMAL';
    const isIsolated = statusCode === 6;

    // Update metrik Serious Game
    if (!isIsolated) {
      if (statusCode === 0 && atkNum === 0) {
        this.validSamplesCollected++;
      } else if (statusCode === 0 && atkNum > 0) {
        // Serangan lolos verifikasi (misalnya P6 Stolen Key sebelum diisolasi operator)
        this.corruptedSamplesIngested++;
      } else if (statusCode > 0 && atkNum > 0) {
        this.threatsMitigated++;
      }
    }

    // Batasi buffer memori maksimal 25.000 baris agar aplikasi desktop tetap ringan
    if (this.datasetLogs.length < 25000) {
      this.datasetLogs.push({
        sim_time: +this.simTime.toFixed(2),
        sensor_id: regRec?.sid ?? `S-${i}`,
        segment_id: regRec?.seg ?? '',
        vibration_g: v,
        volume: vol,
        speed_kmh: spd,
        iri,
        nhpci,
        skor_R: skorR,
        is_roadwork: isRw,
        dist_offset_m: dist,
        ground_truth: groundTruth,
        crypto_status_code: statusCode,
        verify_ms: +Number(verifyLatencyMs || 0).toFixed(4),
      });
    }
  }

  /**
   * Wrapper untuk sim/engine.mjs:
   * orchestrator.recordBatch(rows, vms)
   */
  recordBatch(rows, vms = 0) {
    if (!Array.isArray(rows) || !rows.length) return;
    const perRowMs = Number(vms || 0) / rows.length;
    for (const row of rows) {
      const idx = row[0];
      const rec = this.reg ? this.reg[idx] : null;
      this.recordRow(rec, row, perRowMs);
    }
  }

  getGameState() {
    const progressPct = Math.min(100, +((this.validSamplesCollected / this.targetSamples) * 100).toFixed(1));
    const integrityPct = this.integrityScore;

    return {
      enabled: this.enabled,
      seed: this.seed,
      validSamples: this.validSamplesCollected,
      collectedSamples: this.validSamplesCollected,
      targetSamples: this.targetSamples,
      progressPct,
      integrityPct,
      integrityScore: integrityPct,
      corruptedSamples: this.corruptedSamplesIngested,
      threatsMitigated: this.threatsMitigated,
      isolatedCount: this.isolatedSensors.size,
      isolatedList: Array.from(this.isolatedSensors),
      activeAlerts: this.activeAlerts,
      logCount: this.datasetLogs.length,
    };
  }

  exportDatasetCSV() {
    if (!this.datasetLogs.length) return '';
    const headers = Object.keys(this.datasetLogs[0]);
    const lines = this.datasetLogs.map(r => headers.map(h => JSON.stringify(r[h] ?? '')).join(','));
    return [headers.join(','), ...lines].join('\n');
  }
}