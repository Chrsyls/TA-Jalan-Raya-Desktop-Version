// Browser & Desktop traffic simulation with 40-segment LTPP secondary/synthetic data and procedural roadwork events.
// Frame rows are compact: [vehicleId, segIdx, metresFromEntryEnd * 10, dir, state]
// state: 0 moving, 1 red light, 2 parked, 3 bus stop, 4 queued behind another vehicle.
const W = { primary: .9, secondary: .7, tertiary: .5 }, MAIN = new Set(['primary', 'secondary', 'tertiary']), PARK = new Set(['residential', 'unclassified', 'living_street', 'tertiary']);
const BRAKE = 3, STOP_LINE = 1.5, PARK_P = .035, BUS_P = .30, WT = { 0: .3, 1: 1, 2: 4 };   // WT: vibration weight of bike / car / bus
const LEN = [1.85, 4.4, 10.5], MINGAP = 2, NODE_CLEAR = 1.2;
const kindIdx = id => id % 10 < 6 ? 0 : id % 10 < 9 ? 1 : 2;
export const need = (lead, v) => (LEN[kindIdx(lead.id)] + LEN[kindIdx(v.id)]) / 2 + MINGAP;
const laneKey = (seg, dir) => seg * 2 + (dir > 0 ? 0 : 1);
export const LAT0 = -7.30, LON0 = 112.70;

export class LocalSim {
  constructor(net, n = 300, reg = []) {
    this.net = net; this.seg = net.seg; this.out = net.out; this.reg = reg;
    this.cnt = new Map(); this.veh = []; this.rain = 0; this.t = 0; this.groups = new Map(); this.nodeUse = new Map();
    this.ltppBySeg = new Map();
    this.roadworks = new Map(); // seg_idx -> { active, timer, progress, coneCount, speedFactor, ltpp_id, sid }

    for (const r of reg) {
      if (r.ltpp) {
        this.ltppBySeg.set(r.seg_idx, r);
        if (this.seg[r.seg_idx]) {
          this.seg[r.seg_idx].iri = r.ltpp.iri;
          this.seg[r.seg_idx].sp = r.ltpp.batas_kecepatan_kmh || this.seg[r.seg_idx].sp;
          this.seg[r.seg_idx].ltpp = r.ltpp;
          this.seg[r.seg_idx].ltpp_id = r.ltpp_id;
        }
      }
    }

    this.initProceduralRoadworks();
    for (let k = 0; k < n; k++) this.veh.push(this.spawn(k));
  }

  /** Procedural Roadwork Generator: activates maintenance zones based on LTPP priority score (skor_R / peringkat) */
  initProceduralRoadworks() {
    if (!this.reg || !this.reg.length) return;
    const sorted = [...this.reg].filter(r => r.ltpp).sort((a, b) => (b.ltpp.skor_R ?? 0) - (a.ltpp.skor_R ?? 0));
    for (let k = 0; k < Math.min(4, sorted.length); k++) {
      const r = sorted[k];
      this.activateRoadwork(r.seg_idx, r, 45 + (k * 20));
    }
  }

  activateRoadwork(segIdx, sensorRec, duration = 60) {
    const g = this.seg[segIdx];
    if (!g) return;
    const zoneStart = g.len * 0.2;
    const zoneEnd = Math.min(g.len - 5, Math.max(zoneStart + 15, g.len * 0.75));
    this.roadworks.set(segIdx, {
      seg_idx: segIdx,
      seg_id: g.id,
      sid: sensorRec?.sid ?? '',
      ltpp_id: sensorRec?.ltpp_id ?? '',
      skor_R: sensorRec?.ltpp?.skor_R ?? 0.5,
      peringkat: sensorRec?.ltpp?.peringkat ?? 99,
      zoneStart,
      zoneEnd,
      speedFactor: 0.42,
      timer: duration,
      maxDuration: duration
    });
  }

  stepProceduralRoadworks(dt) {
    if (!this.reg || !this.reg.length) return;
    for (const [segIdx, rw] of this.roadworks.entries()) {
      rw.timer -= dt;
      if (rw.timer <= 0) {
        const r = this.ltppBySeg.get(segIdx);
        if (r && r.ltpp) {
          r.ltpp.construction_no = (r.ltpp.construction_no || 1) + 1;
          r.ltpp.iri = Math.max(0.65, +(r.ltpp.iri * 0.62).toFixed(2));
          r.ltpp.kondisi_01 = Math.max(0.02, +(r.ltpp.kondisi_01 * 0.35).toFixed(3));
          r.ltpp.skor_R = Math.max(0.05, +(r.ltpp.skor_R * 0.45).toFixed(3));
          if (this.seg[segIdx]) this.seg[segIdx].iri = r.ltpp.iri;
        }
        this.roadworks.delete(segIdx);

        const candidates = this.reg
          .filter(x => x.ltpp && !this.roadworks.has(x.seg_idx))
          .sort((a, b) => (b.ltpp.skor_R ?? 0) - (a.ltpp.skor_R ?? 0));
        if (candidates.length) {
          const pick = candidates[Math.floor(Math.random() * Math.min(5, candidates.length))];
          this.activateRoadwork(pick.seg_idx, pick, 50 + Math.random() * 40);
        }
      }
    }
  }

  getRoadworkSnapshot() {
    return Array.from(this.roadworks.values()).map(rw => ({
      seg_idx: rw.seg_idx,
      seg_id: rw.seg_id,
      sid: rw.sid,
      ltpp_id: rw.ltpp_id,
      skor_R: rw.skor_R,
      peringkat: rw.peringkat,
      zoneStart: +rw.zoneStart.toFixed(1),
      zoneEnd: +rw.zoneEnd.toFixed(1),
      progress: Math.min(100, Math.round((1 - rw.timer / rw.maxDuration) * 100))
    }));
  }

  setCount(n) { n = Math.max(0, Math.min(6000, n)); while (this.veh.length < n) this.veh.push(this.spawn(this.veh.length)); this.veh.length = Math.min(this.veh.length, n); }

  speed(i) {
    const base = (this.seg[i].sp / 3.6) * (0.85 + Math.random() * 0.3);
    const rw = this.roadworks.get(i);
    return rw ? base * rw.speedFactor : base;
  }

  planStop(v) {
    const g = this.seg[v.seg]; v.stopAt = null;
    if (this.roadworks.has(v.seg)) return;
    if (v.id % 10 === 9 && MAIN.has(g.hw) && Math.random() < BUS_P) { v.stopAt = g.len * (.35 + Math.random() * .3); v.stopKind = 3; v.dur = 12 + Math.random() * 18; }
    else if (PARK.has(g.hw) && g.len > 40 && Math.random() < PARK_P) { v.stopAt = g.len * (.2 + Math.random() * .6); v.stopKind = 2; v.dur = 20 + Math.random() * 130; }
    if (v.stopAt !== null && v.stopAt <= v.s + 3) v.stopAt = null;
  }

  planNext(v) {
    const g = this.seg[v.seg], all = this.out.get(v.dir > 0 ? g.to : g.from) ?? []; let opts = all.filter(e => e[0] !== v.seg); if (!opts.length) opts = all;
    if (!opts.length) { v.nx = null; return; }
    if (Math.random() < .6) { const best = Math.max(...opts.map(e => this.seg[e[0]].sp)); opts = opts.filter(e => this.seg[e[0]].sp === best); }
    v.nx = opts[Math.floor(Math.random() * opts.length)];
  }

  clearAt(seg, dir, s, v) { return !this.veh.some(o => o !== v && o.st !== 2 && o.seg === seg && o.dir === dir && Math.abs(o.s - s) < need(o, v)); }

  spawn(id) {
    let v;
    for (let tries = 0; tries < 15; tries++) {
      let i;
      if (this.reg.length && Math.random() < 0.35) {
        const r = this.reg[Math.floor(Math.random() * this.reg.length)];
        i = r.seg_idx;
      } else {
        do { i = Math.floor(Math.random() * this.seg.length); } while (Math.random() > (W[this.seg[i].hw] ?? .12));
      }
      const g = this.seg[i]; v = { id, seg: i, dir: (g.ow || Math.random() < .5) ? 1 : -1, s: Math.random() * g.len, v: this.speed(i), u: 0, st: 0, hold: 0, stopAt: null, stopKind: 0, dur: 0, nx: null };
      if (PARK.has(g.hw) && !this.roadworks.has(i) && Math.random() < .04) { v.st = 2; v.hold = Math.random() * 120; break; }
      if (this.clearAt(v.seg, v.dir, v.s, v)) break;
    }
    this.planNext(v); if (v.st !== 2) this.planStop(v);
    return v;
  }

  step(dt) {
    if (dt <= 0) return;
    this.t += dt;
    this.stepProceduralRoadworks(dt);
    this.cnt.clear(); const slow = 1 - .35 * this.rain, groups = this.groups = new Map(), leaving = [];
    for (const v of this.veh) {
      this.cnt.set(v.seg, (this.cnt.get(v.seg) ?? 0) + 1);
      if (v.st === 2 || v.st === 3) { v.hold -= dt; if (v.hold <= 0) { if (v.st === 3) { v.st = 0; v.hold = 0; } else leaving.push(v); } }
      if (v.st !== 2) { const key = laneKey(v.seg, v.dir); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(v); }
      else v.u = 0;
    }
    for (const v of leaving) {
      const lane = groups.get(laneKey(v.seg, v.dir)) ?? [];
      if (lane.some(o => Math.abs(o.s - v.s) < need(o, v))) { v.hold = .8; continue; }
      v.st = 0; v.hold = 0; if (!groups.has(laneKey(v.seg, v.dir))) groups.set(laneKey(v.seg, v.dir), lane); lane.push(v);
    }
    for (const list of groups.values()) list.sort((a, b) => b.s - a.s);
    for (const list of groups.values()) { let lead = null; for (const v of list) { this.move(v, lead, dt, slow); lead = v; } }
    for (let k = 0; k < this.veh.length; k++) if (this.veh[k].s >= this.seg[this.veh[k].seg].len) this.advance(k);
  }

  move(v, lead, dt, slow) {
    if (v.st === 3) { v.u = 0; return; }
    const g = this.seg[v.seg], node = v.dir > 0 ? g.to : g.from; let limit = Infinity, why = 0;
    const rw = this.roadworks.get(v.seg);
    const localSlow = rw ? slow * rw.speedFactor : slow;

    if (this.net.signals.has(node) && !this.net.green(node, this.net.approachGroup(v.seg, v.dir), this.t)) { limit = g.len - STOP_LINE - LEN[kindIdx(v.id)] / 2; why = 1; }
    if (v.stopAt !== null && v.stopAt < limit) { limit = v.stopAt; why = 2; }
    let ld = lead;
    if (!ld && v.nx) {
      const rear = (this.groups.get(laneKey(v.nx[0], v.nx[1])) ?? []).at(-1);
      if (rear && rear !== v && g.len + rear.s - need(rear, v) < limit) { limit = g.len + rear.s - need(rear, v); why = 3; ld = rear; }
    }
    if (lead && lead.s - need(lead, v) < limit) { limit = lead.s - need(lead, v); why = 3; ld = lead; }
    const gap = limit - v.s; let ds = 0;
    if (gap > 0) ds = gap < .3 ? gap : Math.min(v.v * localSlow * dt, gap, Math.sqrt(2 * BRAKE * gap) * dt);
    v.s += ds; v.u = ds / dt;
    if (why === 2 && v.s >= v.stopAt - .4) { v.st = v.stopKind; v.hold = v.dur; v.stopAt = null; v.u = 0; return; }
    v.st = v.u > .3 ? 0 : why === 1 && v.s >= limit - .6 ? 1 : why === 3 ? (ld.st === 1 ? 1 : (ld.st === 3 || ld.st === 4) ? 4 : 0) : 0;
  }

  advance(k) {
    const v = this.veh[k];
    while (v.s >= this.seg[v.seg].len) {
      const g = this.seg[v.seg], node = v.dir > 0 ? g.to : g.from;
      if (!v.nx) { this.veh[k] = this.spawn(v.id); return; }
      const [ns, nd] = v.nx, lane = this.groups.get(laneKey(ns, nd)) ?? [], rear = lane.at(-1), over = v.s - g.len, use = this.nodeUse.get(node);
      const noRoom = rear && rear.s - over < need(rear, v), busyNode = use && use.from !== v.seg && this.t - use.t < NODE_CLEAR;
      if (noRoom || busyNode) { v.s = Math.max(0, g.len - STOP_LINE - LEN[kindIdx(v.id)] / 2); v.u = 0; v.st = 4; return; }
      this.nodeUse.set(node, { t: this.t, from: v.seg });
      v.seg = ns; v.dir = nd; v.s = over; v.v = this.speed(ns); if (!this.groups.has(laneKey(ns, nd))) this.groups.set(laneKey(ns, nd), lane); lane.push(v);
      this.planNext(v); this.planStop(v);
    }
  }

  frame() { return this.veh.map(v => [v.id, v.seg, Math.round(v.s * 10), v.dir, v.st]); }

  /**
   * Synthetic + secondary LTPP sensor readings per segment (40 segments):
   * [idx, vibration g, synthetic vehicles (scaled by LTPP truk_per_hari + local flow), code 0, mean speed km/h, iri, nhpci, skor_R, isRoadwork]
   */
  sensorRows(reg) {
    const cell = 250, grid = new Map(), mx = l => (l - LON0) * 111320 * .9919, my = l => (l - LAT0) * 110574, p = [0, 0], key = (a, b) => a * 100003 + b + 1000;
    for (const v of this.veh) { this.net.pos(v.seg, v.s, v.dir, p); const o = { x: mx(p[0]), y: my(p[1]), v }, k = key(Math.floor(o.x / cell), Math.floor(o.y / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(o); }
    return reg.map(r => {
      const x = mx(r.lon), y = my(r.lat), cx = Math.floor(x / cell), cy = Math.floor(y / cell); let simVol = 0, w = 0, sp = 0, m = 0;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const o of grid.get(key(cx + a, cy + b)) ?? []) {
        if (Math.hypot(o.x - x, o.y - y) > r.r) continue; simVol++; w += WT[kindIdx(o.v.id)]; if (o.v.st !== 2) { sp += o.v.u; m++; }
      }
      const ltpp = r.ltpp ?? {};
      const iri = ltpp.iri ?? this.seg[r.seg_idx]?.iri ?? 1.2;
      const nhpci = ltpp.nhpci ?? 7.0;
      const skorR = ltpp.skor_R ?? 0.3;
      const trukHari = ltpp.truk_per_hari ?? 200;
      const limitKmh = ltpp.batas_kecepatan_kmh ?? this.seg[r.seg_idx]?.sp ?? 40;
      const rw = this.roadworks.get(r.seg_idx);

      const syntheticBaseVol = Math.max(1, Math.round(trukHari / 180));
      const totalVol = simVol + syntheticBaseVol;
      const truckVibrationBoost = (trukHari / 4500) * 0.25;
      const roadworkVibration = rw ? 0.14 : 0;
      const vib = +(.12 + (iri / 8) + truckVibrationBoost + roadworkVibration + .018 * w + (Math.random() - .5) * .05).toFixed(3);

      const baseSpd = m ? Math.round((sp / m) * 3.6) : Math.round(limitKmh * (0.78 + (Math.random() - 0.5) * 0.12));
      const finalSpd = rw ? Math.max(8, Math.round(baseSpd * rw.speedFactor)) : baseSpd;

      return [r.i, vib, totalVol, 0, finalSpd, +iri.toFixed(2), +nhpci.toFixed(3), +skorR.toFixed(3), rw ? 1 : 0];
    });
  }
}