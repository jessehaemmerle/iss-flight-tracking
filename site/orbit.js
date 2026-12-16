// ISS orbit and passes, worked out in the browser from a TLE with SGP4 (satellite.js).
// No DOM here: the same file runs in Node for the tests (test/orbit.test.mjs).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./vendor/satellite.min.js"));
  else root.ISSOrbit = factory(root.satellite);
})(typeof self !== "undefined" ? self : this, function (sat) {
  "use strict";
  const R = Math.PI / 180, DAY = 86400000, AU = 149597870.7, RE = 6378.137;

  // A TLE into a satrec, with its epoch in ms.
  function parseTLE(line1, line2) {
    const rec = sat.twoline2satrec(line1.trim(), line2.trim());
    if (rec.error) throw new Error("TLE nicht lesbar (SGP4-Fehler " + rec.error + ")");
    rec.epochMs = (rec.jdsatepoch - 2440587.5) * DAY;
    return rec;
  }

  // The sun as a unit vector in the same inertial frame as SGP4 (low precision, ~0.01°, plenty for twilight and shadow).
  function sunDir(ms) {
    const d = ms / DAY + 2440587.5 - 2451545, g = (357.528 + 0.9856003 * d) * R;
    const l = (280.46 + 0.9856474 * d) * R + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, ep = (23.439 - 4e-7 * d) * R;
    return [Math.cos(l), Math.cos(ep) * Math.sin(l), Math.sin(ep) * Math.sin(l)];
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const vec = p => [p.x, p.y, p.z];

  // Where the ISS is at ms: position (inertial and geodetic), height, speed and if it is in sunlight.
  function state(rec, ms) {
    const date = new Date(ms), pv = sat.propagate(rec, date);
    if (!pv || !pv.position) throw new Error("SGP4 lieferte keine Position (TLE zu alt?)");
    const g = sat.gstime(date), gd = sat.eciToGeodetic(pv.position, g), p = vec(pv.position), s = sunDir(ms);
    const along = dot(p, s), lit = along > 0 || Math.sqrt(dot(p, p) - along * along) > RE;
    let lon = gd.longitude / R; lon = ((lon + 540) % 360) - 180;
    return { ms, gmst: g, eci: pv.position, p, lat: gd.latitude / R, lon, alt: gd.height, kmh: Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) * 3600, lit, sun: s };
  }

  // The observer as satellite.js wants it: radians and km.
  const observer = (lat, lon, heightM = 0) => ({ lat, lon, gd: { latitude: lat * R, longitude: lon * R, height: heightM / 1000 } });

  // What the observer sees of the ISS: elevation, azimuth, distance, the sun's height, and a brightness estimate.
  function look(st, obs) {
    const ecf = sat.eciToEcf(st.eci, st.gmst), la = sat.ecfToLookAngles(obs.gd, ecf);
    const sunEcf = sat.eciToEcf({ x: st.sun[0] * AU, y: st.sun[1] * AU, z: st.sun[2] * AU }, st.gmst);
    const sunEl = sat.ecfToLookAngles(obs.gd, sunEcf).elevation / R;
    const el = la.elevation / R, az = ((la.azimuth / R) % 360 + 360) % 360, dist = la.rangeSat;
    return { el, az, dist, sunEl, lit: st.lit, mag: st.lit ? magnitude(st, obs, dist) : null };
  }

  // Apparent magnitude: standard magnitude -1.3 at 1000 km and 90° phase angle, with a diffuse sphere's phase law.
  // An estimate (the ISS is no sphere, and its panels flare), good to about half a magnitude: high passes come out
  // near -3.5 to -4, as the usual pass predictions give them.
  function magnitude(st, obs, dist) {
    const oe = sat.ecfToEci(sat.geodeticToEcf(obs.gd), st.gmst), toObs = [oe.x - st.p[0], oe.y - st.p[1], oe.z - st.p[2]];
    const phase = Math.acos(Math.max(-1, Math.min(1, dot(st.sun, toObs) / Math.hypot(...toObs))));
    const rel = (Math.PI - phase) * Math.cos(phase) + Math.sin(phase); // the phase law relative to 90°
    return -1.3 + 5 * Math.log10(dist / 1000) - 2.5 * Math.log10(Math.max(rel, 1e-3));
  }

  // Visible: ISS at least minEl over the horizon, in sunlight, while the sky is dark (sun 6° or more under the horizon).
  const VIS_EL = 10, SUN_DARK = -6;
  const seen = l => l.el >= VIS_EL && l.lit && l.sunEl <= SUN_DARK;

  // Bisection on a boolean that flips between a and b, to 1 s.
  function edge(f, a, b) { const fa = f(a); while (b - a > 1000) { const m = (a + b) / 2; if (f(m) === fa) a = m; else b = m; } return Math.round((a + b) / 2); }

  // All passes over the observer from `from` for `days`: rise and set at the horizon, the highest point,
  // and the part of it that can be seen with the naked eye (if any). Only passes reaching minMax° are kept.
  function passes(rec, obs, from, days = 10, minMax = 10) {
    const out = [], step = 20000, end = from + days * DAY, elAt = ms => look(state(rec, ms), obs).el;
    let up = elAt(from) > 0, rise = up ? from : null;
    for (let ms = from + step; ms <= end + step; ms += step) {
      const now = elAt(ms) > 0;
      if (now && !up) rise = edge(t => elAt(t) > 0, ms - step, ms);
      if (!now && up && rise !== null) { const set = edge(t => elAt(t) > 0, ms - step, ms), p = detail(rec, obs, rise, set); if (p.maxEl >= minMax) out.push(p); }
      up = now;
    }
    return out;
  }

  // One pass in detail: sampled every 5 s, the visible window refined to the second.
  function detail(rec, obs, rise, set) {
    const pts = [], vis = [];
    for (let ms = rise; ms <= set; ms += 5000) { const l = look(state(rec, ms), obs); pts.push({ ms, el: l.el, az: l.az, ok: seen(l), mag: l.mag, sunEl: l.sunEl, lit: l.lit }); }
    const lastL = look(state(rec, set), obs); pts.push({ ms: set, el: lastL.el, az: lastL.az, ok: seen(lastL), mag: lastL.mag, sunEl: lastL.sunEl, lit: lastL.lit });
    let top = pts[0]; for (const q of pts) if (q.el > top.el) top = q;
    // The highest point to the second: ternary search around the best sample.
    let a = Math.max(rise, top.ms - 5000), b = Math.min(set, top.ms + 5000);
    while (b - a > 1000) { const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3; if (look(state(rec, m1), obs).el < look(state(rec, m2), obs).el) a = m1; else b = m2; }
    const maxAt = Math.round((a + b) / 2), lm = look(state(rec, maxAt), obs);
    // The visible window: the longest run of samples that can be seen, its ends refined.
    let best = null, cur = null;
    pts.forEach((q, i) => { if (q.ok) { if (!cur) cur = { i0: i, i1: i }; cur.i1 = i; } else if (cur) { if (!best || cur.i1 - cur.i0 > best.i1 - best.i0) best = cur; cur = null; } });
    if (cur && (!best || cur.i1 - cur.i0 > best.i1 - best.i0)) best = cur;
    let visible = null;
    if (best) {
      const okAt = t => seen(look(state(rec, t), obs));
      const s = best.i0 > 0 ? edge(okAt, pts[best.i0 - 1].ms, pts[best.i0].ms) : pts[best.i0].ms;
      const e = best.i1 < pts.length - 1 ? edge(okAt, pts[best.i1].ms, pts[best.i1 + 1].ms) : pts[best.i1].ms;
      if (e - s >= 60000) {
        const ls = look(state(rec, s), obs), le = look(state(rec, e), obs);
        let maxEl = 0, mag = Infinity; for (let i = best.i0; i <= best.i1; i++) { maxEl = Math.max(maxEl, pts[i].el); if (pts[i].mag !== null) mag = Math.min(mag, pts[i].mag); }
        if (maxAt >= s && maxAt <= e) { maxEl = lm.el; if (lm.mag !== null) mag = Math.min(mag, lm.mag); }
        visible = { start: s, end: e, azStart: ls.az, azEnd: le.az, elStart: ls.el, elEnd: le.el, maxEl, mag: isFinite(mag) ? mag : null,
          // How it ends: at the horizon line of 10°, or by fading into the Earth's shadow.
          endsIn: !le.lit || look(state(rec, e + 1000), obs).lit === false ? "shadow" : "horizon" };
      }
    }
    const lr = look(state(rec, rise), obs), ls = look(state(rec, set), obs);
    // Why a pass cannot be seen: the sky is too bright, or the ISS is in the Earth's shadow the whole time.
    const why = visible ? null : lm.sunEl > SUN_DARK ? "day" : pts.some(q => q.lit && q.el >= VIS_EL) ? "short" : "shadow";
    return { rise, set, maxAt, maxEl: lm.el, azRise: lr.az, azSet: ls.az, azMax: lm.az, dist: lm.dist, visible, why };
  }

  // The path of a pass across the sky, for the radar: [{ms, el, az}] every `step` ms.
  function skyPath(rec, obs, from, to, step = 10000) {
    const out = []; for (let ms = from; ms <= to; ms += step) { const l = look(state(rec, ms), obs); out.push({ ms, el: l.el, az: l.az }); }
    return out;
  }

  // The sub-solar point (lon, lat) at ms, for the night side on the map.
  function subSolar(ms) {
    const s = sunDir(ms), g = sat.gstime(new Date(ms));
    const lon = Math.atan2(s[1], s[0]) / R - g / R;
    return [((lon + 540) % 360) - 180, Math.asin(s[2]) / R];
  }

  // The radius (degrees of arc on the ground) of the circle from which the ISS stands above the horizon.
  const footprint = alt => Math.acos(RE / (RE + alt)) / R;

  // The orbital period in ms, and where the ISS stands in its current lap (from the ascending node).
  function lap(rec, ms) {
    const P = 2 * Math.PI / rec.no * 60000, st = state(rec, ms), p = st.p, v = sat.propagate(rec, new Date(ms)).velocity, vv = [v.x, v.y, v.z];
    const h = [p[1] * vv[2] - p[2] * vv[1], p[2] * vv[0] - p[0] * vv[2], p[0] * vv[1] - p[1] * vv[0]], node = [-h[1], h[0], 0];
    const nn = Math.hypot(...node), r = Math.hypot(...p);
    let u = Math.acos(Math.max(-1, Math.min(1, dot(node, p) / nn / r))); if (p[2] < 0) u = 2 * Math.PI - u;
    const start = ms - u / (2 * Math.PI) * P;
    return { period: P, start, end: start + P, frac: u / (2 * Math.PI) };
  }

  const DIRS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"], DIRL = ["Norden", "Nordosten", "Osten", "Südosten", "Süden", "Südwesten", "Westen", "Nordwesten"];
  const dir = az => DIRS[Math.round(az / 45) % 8], dirLong = az => DIRL[Math.round(az / 45) % 8];

  return { parseTLE, state, observer, look, passes, detail, skyPath, subSolar, footprint, lap, sunDir, dir, dirLong, VIS_EL, SUN_DARK };
});
