// Checks site/orbit.js (SGP4) against an independent, simpler model: the Kepler + J2 propagator
// of the ISS Tracker widget. Both must agree on where the ISS is and when it passes over Dornbirn.
// Run: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const O = require("../site/orbit.js");

// The ISS TLE used as the example on Wikipedia's "Two-line element set" page (epoch 2008-09-20 12:25 UTC).
const L1 = "1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927";
const L2 = "2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537";
const DORNBIRN = O.observer(47.4125, 9.7417, 437);
const rec = O.parseTLE(L1, L2);

// --- The reference: Kepler motion with J2 drift of node and perigee (from the widget). ---
const DAY = 86400000, R = Math.PI / 180, RE = 6378.137, MU = 398600.4418, J2 = 0.00108263, FL = 1 / 298.257223563, E2 = FL * (2 - FL);
const el0 = (() => { const yy = +L1.slice(18, 20), doy = +L1.slice(20, 32);
  return { epoch: Date.UTC(2000 + yy, 0, 1) + (doy - 1) * DAY, ndot: +L1.slice(33, 43), i: +L2.slice(8, 16) * R, raan: +L2.slice(17, 25) * R, e: +("0." + L2.slice(26, 33).trim()), w: +L2.slice(34, 42) * R, M: +L2.slice(43, 51) * R, n: +L2.slice(52, 63) }; })();
const gmst = ms => { const d = ms / DAY + 2440587.5 - 2451545; return ((280.46061837 + 360.98564736629 * d) % 360) * R; };
function kepler(ms) {
  const el = el0, dt = (ms - el.epoch) / DAY, nr = el.n * 2 * Math.PI / 86400, a = Math.cbrt(MU / nr / nr), e = el.e, p = a * (1 - e * e), k = 1.5 * J2 * (RE / p) ** 2 * nr, si = Math.sin(el.i), ci = Math.cos(el.i);
  const Om = el.raan - k * ci * dt * 86400, w = el.w + k * (2 - 2.5 * si * si) * dt * 86400, M = el.M + 2 * Math.PI * (el.n * dt + el.ndot * dt * dt);
  let E = M; for (let j = 0; j < 6; j++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E), cO = Math.cos(Om), sO = Math.sin(Om), cw = Math.cos(w), sw = Math.sin(w);
  const X = (cO * cw - sO * sw * ci) * xp + (-cO * sw - sO * cw * ci) * yp, Y = (sO * cw + cO * sw * ci) * xp + (-sO * sw + cO * cw * ci) * yp, Z = sw * si * xp + cw * si * yp;
  const g = gmst(ms), xe = X * Math.cos(g) + Y * Math.sin(g), ye = -X * Math.sin(g) + Y * Math.cos(g);
  return { ecef: [xe, ye, Z], lat: Math.atan(Math.tan(Math.atan2(Z, Math.hypot(xe, ye))) / (1 - FL) ** 2) / R, lon: Math.atan2(ye, xe) / R };
}
function kElev(ms, lat = 47.4125, lon = 9.7417) {
  const o = kepler(ms), f = lat * R, l = lon * R, N = RE / Math.sqrt(1 - E2 * Math.sin(f) ** 2), ob = [N * Math.cos(f) * Math.cos(l), N * Math.cos(f) * Math.sin(l), N * (1 - E2) * Math.sin(f)];
  const rho = o.ecef.map((v, i) => v - ob[i]), up = [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)];
  return Math.asin((rho[0] * up[0] + rho[1] * up[1] + rho[2] * up[2]) / Math.hypot(...rho)) / R;
}
const angDist = (a, b) => { const [l1, p1] = a.map(v => v * R), [l2, p2] = b.map(v => v * R); return Math.acos(Math.min(1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(l1 - l2))) / R; };

test("TLE epoch is read", () => {
  assert.equal(new Date(rec.epochMs).toISOString().slice(0, 16), "2008-09-20T12:25");
});

test("height and speed are those of the ISS in 2008", () => {
  const s = O.state(rec, rec.epochMs);
  assert.ok(s.alt > 330 && s.alt < 370, "height " + s.alt);
  assert.ok(s.kmh > 27400 && s.kmh < 27800, "speed " + s.kmh);
});

test("SGP4 ground position agrees with the Kepler + J2 model within 60 km over 3 days", () => {
  let worst = 0;
  for (let h = 0; h <= 72; h += 0.5) {
    const ms = rec.epochMs + h * 3600000, s = O.state(rec, ms), k = kepler(ms);
    worst = Math.max(worst, angDist([s.lon, s.lat], [k.lon, k.lat]) * R * RE);
  }
  assert.ok(worst < 60, "largest difference " + worst.toFixed(1) + " km");
});

test("passes over Dornbirn match the reference model to the minute", () => {
  const list = O.passes(rec, DORNBIRN, rec.epochMs, 3);
  assert.ok(list.length >= 8 && list.length <= 20, "passes in 3 days: " + list.length);
  for (const p of list) {
    assert.ok(p.rise < p.maxAt && p.maxAt < p.set);
    assert.ok(p.maxEl >= 10 && p.maxEl <= 90);
    // The reference model's elevation at our rise and set is near 0°, at our culmination near our maximum.
    assert.ok(Math.abs(kElev(p.rise)) < 1.5, "rise " + kElev(p.rise));
    assert.ok(Math.abs(kElev(p.set)) < 1.5, "set " + kElev(p.set));
    assert.ok(Math.abs(kElev(p.maxAt) - p.maxEl) < 1.5, "max " + kElev(p.maxAt) + " vs " + p.maxEl);
    // Our own elevation at rise is 0° to the second.
    assert.ok(Math.abs(O.look(O.state(rec, p.rise), DORNBIRN).el) < 0.1);
  }
});

test("a visible pass lies inside its pass, in the dark, with the ISS lit", () => {
  const list = O.passes(rec, DORNBIRN, rec.epochMs, 10), vis = list.filter(p => p.visible);
  assert.ok(vis.length > 0, "no visible pass in 10 days");
  for (const p of vis) {
    const v = p.visible;
    assert.ok(v.start >= p.rise && v.end <= p.set && v.end - v.start >= 60000);
    for (let ms = v.start + 2000; ms < v.end - 2000; ms += 15000) {
      const l = O.look(O.state(rec, ms), DORNBIRN);
      assert.ok(l.el >= 9.9 && l.lit && l.sunEl <= -5.9, JSON.stringify(l));
    }
    assert.ok(v.mag > -5.5 && v.mag < 2, "magnitude " + v.mag);
  }
  for (const p of list.filter(q => !q.visible)) assert.ok(["day", "short", "shadow"].includes(p.why));
});

test("the sub-solar point is where the sun stands at the zenith", () => {
  // 2008-09-22 15:44 UTC was the September equinox: the sun over the equator.
  const [lon, lat] = O.subSolar(Date.UTC(2008, 8, 22, 15, 44));
  assert.ok(Math.abs(lat) < 0.1, "lat " + lat);
  // At 12:00 UTC the sub-solar point is near 0° longitude (within the equation of time, ±4°).
  const [lon12] = O.subSolar(Date.UTC(2008, 8, 22, 12, 0));
  assert.ok(Math.abs(lon12) < 4, "lon " + lon12);
  assert.ok(typeof lon === "number");
});

test("lap: the ISS crosses the equator northbound at the lap's start", () => {
  const ms = rec.epochMs + 3 * 3600000, l = O.lap(rec, ms);
  assert.ok(Math.abs(l.period / 60000 - 1440 / 15.72125391) < 0.05);
  const s = O.state(rec, l.start), s2 = O.state(rec, l.start + 60000);
  assert.ok(Math.abs(s.lat) < 0.5 && s2.lat > s.lat, "lat at node " + s.lat);
});
