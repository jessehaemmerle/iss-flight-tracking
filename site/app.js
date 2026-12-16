// ISS über Dornbirn: the page. Orbit math lives in orbit.js, this file draws and ticks.
(() => {
  "use strict";
  const O = window.ISSOrbit, R = Math.PI / 180, DAY = 86400000;
  const ZONE = "Europe/Vienna", LOCALE = "de-AT";
  const C = { bg: "#03050A", sea: "#123A6B", land: "#3E7D5A", yellow: "#FFE27A", ink: "#FFFFFF", green: "#2BD67B" };
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];

  // ---------- The place: Dornbirn, or another one from the URL (?lat=…&lon=…&name=…&h=…) ----------
  const q = new URLSearchParams(location.search);
  const numIn = (v, lo, hi) => { const n = parseFloat(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const HOME = (() => {
    const lat = numIn(q.get("lat"), -90, 90), lon = numIn(q.get("lon"), -180, 180);
    if (lat !== null && lon !== null) return { name: (q.get("name") || "deinem Ort").slice(0, 40), lat, lon, h: numIn(q.get("h"), -500, 9000) ?? 0 };
    return { name: "Dornbirn", lat: 47.4125, lon: 9.7417, h: 437 };
  })();
  const OBS = O.observer(HOME.lat, HOME.lon, HOME.h);
  $$(".home-name").forEach(e => { e.textContent = HOME.name; });
  if (HOME.name !== "Dornbirn") document.title = "ISS über " + HOME.name + " · Live-Tracking";
  $("#home-coords").textContent = HOME.name + " " + HOME.lat.toFixed(4) + "° N, " + HOME.lon.toFixed(4) + "° O, " + Math.round(HOME.h) + " m";

  // ---------- Words and numbers ----------
  const FMT = new Map();
  const fmt = o => { const k = JSON.stringify(o); if (!FMT.has(k)) FMT.set(k, new Intl.DateTimeFormat(LOCALE, { timeZone: ZONE, ...o })); return FMT.get(k); };
  const hm = ms => fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms);
  const hms = ms => fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(ms);
  const dayNum = ms => { const p = {}; for (const { type, value } of fmt({ year: "numeric", month: "numeric", day: "numeric" }).formatToParts(ms)) p[type] = +value; return Date.UTC(p.year, p.month - 1, p.day) / DAY; };
  const wday = (ms, now) => { const d = dayNum(ms) - dayNum(now); return d === 0 ? "Heute" : d === 1 ? "Morgen" : fmt({ weekday: "short" }).format(ms).replace(".", "") + " " + fmt({ day: "numeric", month: "numeric" }).format(ms); };
  const dayHead = (ms, now) => { const d = dayNum(ms) - dayNum(now), long = fmt({ weekday: "long", day: "numeric", month: "long" }).format(ms); return d === 0 ? "Heute · " + long : d === 1 ? "Morgen · " + long : long; };
  const zoneName = ms => (fmt({ timeZoneName: "short" }).formatToParts(ms).find(p => p.type === "timeZoneName") || {}).value || "";
  const nf0 = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }), nf1 = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sign = v => (v < 0 ? "−" : "+") + nf1.format(Math.abs(v));
  const two = n => String(n).padStart(2, "0");
  const countdown = ms => { ms = Math.max(0, ms); const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    if (h >= 48) return Math.floor(h / 24) + " Tagen " + (h % 24) + " h"; if (h >= 1) return h + ":" + two(m) + ":" + two(s % 60); return two(m) + ":" + two(s % 60); };
  const brightness = m => m === null ? "" : m <= -3 ? "sehr hell" : m <= -1.5 ? "hell" : m <= 0 ? "gut sichtbar" : "eher schwach";
  const WHY = { day: "Tageslicht", shadow: "im Erdschatten", short: "nur kurz, tief" };

  // Where the ISS is, in words: a country over land, else a sea.
  let COUNTRIES = [];
  const sea = (lon, lat) => {
    if (lat > 66) return "Nordpolarmeer"; if (lat < -60) return "Südpolarmeer";
    if (lon > 10 && lon < 30 && lat > 53 && lat < 66) return "Ostsee"; if (lon > -4 && lon < 9 && lat > 51 && lat < 61) return "Nordsee";
    if (lon > 27 && lon < 42 && lat > 40.5 && lat < 47) return "Schwarzes Meer"; if (lon > -6 && lon < 36 && lat > 30 && lat < 46) return "Mittelmeer";
    if (lon > -98 && lon < -81 && lat > 18 && lat < 31) return "Golf von Mexiko"; if (lon > -88 && lon < -60 && lat > 9 && lat < 22) return "Karibik";
    if (lon > 20 && lon < 120 && lat < 30) return "Indischer Ozean"; if (lon > -100 && lon < 20 && !(lon < -80 && lat < 15)) return "Atlantik"; return "Pazifik";
  };
  const region = (lon, lat) => {
    for (const c of COUNTRIES) { const [[x0, y0], [x1, y1]] = c.box;
      if (lat < y0 || lat > y1) continue; if (x0 <= x1 ? (lon < x0 || lon > x1) : (lon < x0 && lon > x1)) continue;
      if (d3.geoContains(c.f, [lon, lat])) return c.f.properties.name; }
    return sea(lon, lat);
  };

  // ---------- Orbit data: the newest TLE from three sources ----------
  let REC = null, TLE = null, PASSES = [], passesAt = 0;
  const SOURCES = [
    { name: "wheretheiss.at", url: "https://api.wheretheiss.at/v1/satellites/25544/tles?format=json", read: async r => { const j = await r.json(); return [j.line1, j.line2]; } },
    { name: "CelesTrak", url: "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE", read: async r => { const l = (await r.text()).split(/\r?\n/).map(s => s.trim()); const i = l.findIndex(s => s.startsWith("1 25544")); return [l[i], l[i + 1]]; } },
    { name: "Seiten-Build", url: "data/iss-tle.json", read: async r => { const j = await r.json(); return [j.line1, j.line2]; } },
  ];
  const valid = (a, b) => typeof a === "string" && typeof b === "string" && a.startsWith("1 25544") && b.startsWith("2 25544") && a.length >= 69 && b.length >= 69;
  async function fetchTLE(src) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const r = await fetch(src.url, { signal: ctl.signal, cache: "no-cache" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const [line1, line2] = await src.read(r);
      if (!valid(line1, line2)) throw new Error("keine gültige TLE");
      return { line1, line2, source: src.name, fetched: Date.now() };
    } finally { clearTimeout(timer); }
  }
  // Takes a TLE only if it is newer than the one in use.
  function adopt(t) {
    let rec; try { rec = O.parseTLE(t.line1, t.line2); } catch { return false; }
    if (REC && rec.epochMs <= REC.epochMs) return false;
    REC = rec; TLE = { ...t, epoch: rec.epochMs };
    try { localStorage.setItem("iss-tle", JSON.stringify(TLE)); } catch { /* private mode */ }
    onNewOrbit();
    return true;
  }
  let retry = null;
  async function loadTLE() {
    clearTimeout(retry);
    const res = await Promise.allSettled(SOURCES.map(s => fetchTLE(s).then(adopt)));
    if (!REC) {
      $("#where").textContent = "Keine Bahndaten";
      $("#tele").textContent = "Die Bahndaten der ISS sind gerade nicht erreichbar. Neuer Versuch in einer Minute.";
      $("#next-title").textContent = "Keine Bahndaten";
      $("#source").textContent = "Keine Quelle erreichbar: " + res.map((r, i) => SOURCES[i].name + " (" + (r.reason?.message || "?") + ")").join(", ");
      retry = setTimeout(loadTLE, 60000);
    }
  }

  function onNewOrbit() {
    computePasses();
    track = null;
    const age = (Date.now() - TLE.epoch) / 3600000;
    const src = $("#source"); src.textContent = "";
    src.append("Bahndaten: " + TLE.source + ", Bahnelemente vom " + fmt({ day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(TLE.epoch) + " (vor " + (age < 48 ? nf0.format(Math.max(0, age)) + " h" : nf0.format(age / 24) + " Tagen") + ").");
    if (age > 72) { const w = document.createElement("span"); w.className = "warn"; w.textContent = " Die Bahndaten sind älter als 3 Tage: Zeiten können um Minuten abweichen."; src.append(w); }
    tick();
  }

  function computePasses() {
    if (!REC) return;
    const now = Date.now();
    try { PASSES = O.passes(REC, OBS, now - 20 * 60000, 10); }
    catch (e) { PASSES = []; console.error(e); }
    passesAt = now; listSig = "";
  }

  // ---------- The globe ----------
  const hero = $("#hero"), canvas = $("#globe"), ctx = canvas.getContext("2d");
  const proj = d3.geoOrthographic().clipAngle(90).precision(0.4), path = d3.geoPath(proj, ctx), graticule = d3.geoGraticule10();
  let W = 0, H = 0, WORLD = null, follow = "iss", view = null, track = null, trackAt = 0, onScreen = true, dragging = null, lastDraw = 0, lastT = 0;
  function layout() {
    const r = hero.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const narrow = W < 720, rad = narrow ? Math.max(W * 0.66, H * 0.44) : Math.min(Math.max(H * 0.62, W * 0.3), H * 0.8);
    proj.scale(rad).translate(narrow ? [W * 0.56, H * 0.62] : [W * 0.64, H * 0.54]);
    lastDraw = 0;
  }
  const wrap = d => ((d + 540) % 360) - 180;
  const target = st => follow === "home" ? [HOME.lon, HOME.lat] : [st.lon, st.lat];

  function draw(t) {
    requestAnimationFrame(draw);
    if (!onScreen || document.hidden || !W) return;
    if (!dragging && t - lastDraw < 33) return; // about 30 frames a second is plenty for a 7.7 km/s dot
    const dt = lastT ? Math.min(200, t - lastT) : 16; lastT = t; lastDraw = t;
    const now = Date.now(), st = REC ? O.state(REC, now) : null;
    // Ease the view to its target; jump on the first frame.
    if (st && follow !== "free") { const [tl, tb] = target(st);
      if (!view) view = [tl, tb * 0.85];
      else { const k = 1 - Math.exp(-dt / 280); view = [view[0] + wrap(tl - view[0]) * k, view[1] + (tb * 0.85 - view[1]) * k]; } }
    if (!view) view = [HOME.lon, HOME.lat * 0.85];
    proj.rotate([-view[0], -view[1]]);

    ctx.clearRect(0, 0, W, H);
    const rad = proj.scale(), [cx, cy] = proj.translate();
    // Atmosphere.
    const glow = ctx.createRadialGradient(cx, cy, rad * 0.97, cx, cy, rad * 1.09);
    glow.addColorStop(0, "rgba(110,170,255,0.38)"); glow.addColorStop(1, "rgba(110,170,255,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, rad * 1.09, 0, 2 * Math.PI); ctx.fill();
    // Sea, graticule, land, borders.
    ctx.beginPath(); path({ type: "Sphere" }); ctx.fillStyle = C.sea; ctx.fill();
    ctx.beginPath(); path(graticule); ctx.strokeStyle = "rgba(255,255,255,0.07)"; ctx.lineWidth = 1; ctx.stroke();
    if (WORLD) {
      ctx.beginPath(); path(WORLD.land); ctx.fillStyle = C.land; ctx.fill();
      ctx.beginPath(); path(WORLD.borders); ctx.strokeStyle = "rgba(3,5,10,0.32)"; ctx.lineWidth = 0.8; ctx.stroke();
    }
    // The night side, with civil, nautical and astronomical twilight as softer bands.
    const [sl, sb] = O.subSolar(now), anti = [wrap(sl + 180), -sb];
    for (const [r, a] of [[90, 0.26], [84, 0.18], [78, 0.16]]) { ctx.beginPath(); path(d3.geoCircle().center(anti).radius(r)()); ctx.fillStyle = "rgba(0,0,0," + a + ")"; ctx.fill(); }
    // Light from the upper left, a darker limb.
    const shade = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.35, rad * 0.1, cx, cy, rad);
    shade.addColorStop(0, "rgba(255,255,255,0.06)"); shade.addColorStop(0.7, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,0.38)");
    ctx.beginPath(); path({ type: "Sphere" }); ctx.fillStyle = shade; ctx.fill();

    if (st) {
      // Where the ISS stands above the horizon.
      ctx.beginPath(); path(d3.geoCircle().center([st.lon, st.lat]).radius(O.footprint(st.alt))());
      ctx.fillStyle = "rgba(255,226,122,0.06)"; ctx.fill(); ctx.strokeStyle = "rgba(255,226,122,0.4)"; ctx.lineWidth = 1; ctx.setLineDash([2, 4]); ctx.stroke(); ctx.setLineDash([]);
      // The track: 50 minutes back solid, 60 minutes ahead dashed.
      if (!track || now - trackAt > 20000) { trackAt = now; track = { past: [], next: [] };
        for (let m = -50; m <= 60; m += 0.5) { const s = O.state(REC, now + m * 60000); (m <= 0 ? track.past : track.next).push([s.lon, s.lat]); } }
      ctx.lineCap = "round";
      ctx.beginPath(); path({ type: "LineString", coordinates: [...track.past, [st.lon, st.lat]] }); ctx.strokeStyle = "rgba(255,255,255,0.95)"; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath(); path({ type: "LineString", coordinates: [[st.lon, st.lat], ...track.next] }); ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 1.6; ctx.setLineDash([3, 5]); ctx.stroke(); ctx.setLineDash([]);
    }
    // Home.
    const centre = proj.invert([cx, cy]);
    if (d3.geoDistance([HOME.lon, HOME.lat], centre) < Math.PI / 2 - 0.03) {
      const [hx, hy] = proj([HOME.lon, HOME.lat]);
      ctx.beginPath(); ctx.arc(hx, hy, 6, 0, 2 * Math.PI); ctx.fillStyle = C.bg; ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy, 3.6, 0, 2 * Math.PI); ctx.fillStyle = C.ink; ctx.fill();
      ctx.font = "600 13px " + getComputedStyle(document.body).fontFamily; const tw = ctx.measureText(HOME.name).width;
      ctx.fillStyle = "rgba(3,5,10,0.85)"; roundRect(hx + 10, hy - 11, tw + 14, 22, 7); ctx.fill();
      ctx.fillStyle = C.ink; ctx.textBaseline = "middle"; ctx.fillText(HOME.name, hx + 17, hy + 0.5);
    }
    // The ISS, with a slow pulse.
    if (st && d3.geoDistance([st.lon, st.lat], centre) < Math.PI / 2) {
      const [x, y] = proj([st.lon, st.lat]), ph = (now % 2400) / 2400;
      if (!REDUCED) { ctx.beginPath(); ctx.arc(x, y, 10 + ph * 22, 0, 2 * Math.PI); ctx.strokeStyle = "rgba(255,226,122," + (0.55 * (1 - ph)) + ")"; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(x, y, 9.5, 0, 2 * Math.PI); ctx.fillStyle = C.bg; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, 6.5, 0, 2 * Math.PI); ctx.fillStyle = C.yellow; ctx.fill();
    }
  }
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // Drag to turn the globe; the buttons put it back on the ISS or on home.
  function setFollow(f) { follow = f; $$("[data-follow]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.follow === f))); }
  $$("[data-follow]").forEach(b => b.addEventListener("click", () => setFollow(b.dataset.follow)));
  canvas.addEventListener("pointerdown", e => { if (!view) return; dragging = { x: e.clientX, y: e.clientY, v: view.slice() }; canvas.setPointerCapture(e.pointerId); canvas.classList.add("dragging"); });
  canvas.addEventListener("pointermove", e => { if (!dragging) return; const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y; if (Math.hypot(dx, dy) < 3 && follow !== "free") return;
    setFollow("free"); const k = 180 / Math.PI / proj.scale(); view = [dragging.v[0] - dx * k, Math.max(-85, Math.min(85, dragging.v[1] + dy * k))]; });
  const endDrag = () => { dragging = null; canvas.classList.remove("dragging"); };
  canvas.addEventListener("pointerup", endDrag); canvas.addEventListener("pointercancel", endDrag);
  new IntersectionObserver(es => { onScreen = es[0].isIntersecting; }).observe(hero);
  window.addEventListener("resize", layout);

  // ---------- The sky radar: horizon ring, zenith in the middle, north up ----------
  const SVGNS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs, parent) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
  const skyXY = (az, e) => { const r = Math.max(0, 90 - e) / 90 * 80; return [100 + r * Math.sin(az * R), 100 - r * Math.cos(az * R)]; };
  let radarFor = null, radarDot = null;
  function drawRadar(p) {
    const svg = $("#radar"); svg.textContent = ""; radarFor = p ? p.rise : null; radarDot = null;
    el("circle", { cx: 100, cy: 100, r: 80, fill: "#0E1430" }, svg);
    for (const [r, txt] of [[80, null], [53.3, "30°"], [26.7, "60°"]]) {
      el("circle", { cx: 100, cy: 100, r, fill: "none", stroke: "rgba(255,255,255,0.25)", "stroke-width": 1 }, svg);
      if (txt) el("text", { x: 102, y: 100 - r + 9, "font-size": 7, fill: "rgba(255,255,255,0.45)" }, svg).textContent = txt;
    }
    el("path", { d: "M100 20V180M20 100H180", stroke: "rgba(255,255,255,0.08)", "stroke-width": 1 }, svg);
    for (const [l, az] of [["N", 0], ["O", 90], ["S", 180], ["W", 270]]) { const [x, y] = skyXY(az, -12); el("text", { x, y, "text-anchor": "middle", "dominant-baseline": "central", "font-size": 11, "font-weight": 600, fill: l === "N" ? C.ink : "rgba(255,255,255,0.7)" }, svg).textContent = l; }
    if (!p || !REC) return;
    const line = pts => pts.map((q, i) => (i ? "L" : "M") + skyXY(q.az, q.el).map(v => v.toFixed(1)).join(" ")).join("");
    const all = O.skyPath(REC, OBS, p.rise, p.set, 10000).concat([{ ...O.look(O.state(REC, p.set), OBS) }]);
    el("path", { d: line(all), fill: "none", stroke: "rgba(255,255,255,0.45)", "stroke-width": 1.6, "stroke-dasharray": "2 4", "stroke-linecap": "round" }, svg);
    const v = p.visible;
    if (v) {
      const vis = O.skyPath(REC, OBS, v.start, v.end, 5000).concat([O.look(O.state(REC, v.end), OBS)]);
      el("path", { d: line(vis), fill: "none", stroke: C.yellow, "stroke-width": 3.2, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
      const [sx, sy] = skyXY(vis[0].az, vis[0].el), [ex, ey] = skyXY(vis[vis.length - 1].az, vis[vis.length - 1].el);
      el("circle", { cx: sx, cy: sy, r: 4, fill: C.yellow }, svg);
      // An arrow head at the end, pointing along the path.
      const a = vis[Math.max(0, vis.length - 3)], [ax, ay] = skyXY(a.az, a.el), ang = Math.atan2(ey - ay, ex - ax);
      el("path", { d: `M${ex + 6 * Math.cos(ang)} ${ey + 6 * Math.sin(ang)}L${ex + 5 * Math.cos(ang + 2.4)} ${ey + 5 * Math.sin(ang + 2.4)}L${ex + 5 * Math.cos(ang - 2.4)} ${ey + 5 * Math.sin(ang - 2.4)}Z`, fill: C.yellow }, svg);
    }
    const [mx, my] = skyXY(p.azMax, p.maxEl);
    el("circle", { cx: mx, cy: my, r: 2.5, fill: C.ink }, svg);
    // The label sits on the zenith side of the highest point, off the path.
    const toC = Math.atan2(100 - my, 100 - mx), lx = p.maxEl > 85 ? mx + 9 : mx + 11 * Math.cos(toC), ly = p.maxEl > 85 ? my : my + 11 * Math.sin(toC);
    el("text", { x: lx.toFixed(1), y: ly.toFixed(1), "font-size": 8, "font-weight": 600, "text-anchor": "middle", "dominant-baseline": "central", fill: C.ink }, svg).textContent = Math.round(p.maxEl) + "°";
    radarDot = el("g", { visibility: "hidden" }, svg);
    el("circle", { r: 7.5, fill: C.bg }, radarDot); el("circle", { r: 5, fill: C.yellow }, radarDot);
  }

  // ---------- Calendar entries ----------
  function icsFor(p) {
    const v = p.visible, s = v ? v.start : p.rise, e = v ? v.end : p.set;
    const z = ms => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const esc = t => t.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
    const desc = v
      ? `Beginn ${hms(v.start)} im ${O.dirLong(v.azStart)} (${Math.round(v.elStart)}°)\nHöchster Punkt ${Math.round(v.maxEl)}° um ${hms(p.maxAt)} im ${O.dirLong(p.azMax)}\nEnde ${hms(v.end)} im ${O.dirLong(v.azEnd)}${v.endsIn === "shadow" ? " (verschwindet im Erdschatten)" : ""}` + (v.mag !== null ? `\nHelligkeit ca. ${sign(v.mag)} mag` : "")
      : `Überflug ohne Sichtbarkeit (${WHY[p.why]}). Aufgang ${hms(p.rise)} im ${O.dirLong(p.azRise)}, höchster Punkt ${Math.round(p.maxEl)}°, Untergang ${hms(p.set)} im ${O.dirLong(p.azSet)}`;
    const fold = line => { const enc = new TextEncoder(), out = []; let cur = "";
      for (const ch of line) { if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ""; } cur += ch; } out.push(cur); return out.join("\r\n "); };
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ISS ueber Dornbirn//DE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      `UID:iss-${s}-${HOME.lat}-${HOME.lon}@iss-tracker`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(s)}`, `DTEND:${z(Math.max(e, s + 60000))}`,
      `SUMMARY:${esc((v ? "ISS sichtbar über " : "ISS über ") + HOME.name)}`, `DESCRIPTION:${esc(desc)}`, `LOCATION:${esc(HOME.name)}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc("ISS in 10 Minuten")}`, "TRIGGER:-PT10M", "END:VALARM", "END:VEVENT", "END:VCALENDAR"];
    const blob = new Blob([lines.map(fold).join("\r\n") + "\r\n"], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "iss-" + HOME.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + z(s).slice(0, 13).replace("T", "-") + ".ics";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- Which pass is in focus ----------
  let selected = null, filter = "visible", listSig = "";
  const upcoming = now => PASSES.filter(p => p.set > now);
  const nextVisible = now => PASSES.find(p => p.visible && p.visible.end > now) || null;
  const focusPass = now => { if (selected !== null) { const p = PASSES.find(x => x.rise === selected && x.set > now); if (p) return p; selected = null; } return nextVisible(now) || upcoming(now)[0] || null; };

  // ---------- Every second ----------
  function tick() {
    const now = Date.now();
    $("#clock").textContent = hms(now);
    $(".clock .label").textContent = zoneName(now);
    if (!REC) return;
    if (now - passesAt > 30 * 60000) computePasses();
    const st = O.state(REC, now), lk = O.look(st, OBS);

    $("#where").textContent = region(st.lon, st.lat);
    $("#tele").textContent = nf0.format(st.alt) + " km · " + nf0.format(st.kmh) + " km/h";
    $("#t-alt").textContent = nf0.format(st.alt) + " km";
    $("#t-speed").textContent = nf0.format(st.kmh) + " km/h";
    $("#t-dist").textContent = nf0.format(lk.dist) + " km";
    $("#t-sky").textContent = lk.el >= 0 ? Math.round(lk.el) + "° hoch im " + O.dir(lk.az) : "unter dem Horizont";

    const lap = O.lap(REC, now);
    $("#lap-left").textContent = countdown(lap.end - now);
    $("#lap-fill").style.width = (lap.frac * 100).toFixed(2) + "%";
    $("#lap-bar").setAttribute("aria-valuenow", Math.round(lap.frac * 100));

    // The pill: the next time the ISS can be seen from home.
    const nv = nextVisible(now), pill = $("#pill"), pt = $("#pill-text");
    pill.hidden = false; pill.classList.remove("live");
    if (!nv) pt.textContent = "Über " + HOME.name + " in 10 Tagen nicht sichtbar";
    else if (now >= nv.visible.start) { pill.classList.add("live"); pt.textContent = "Jetzt sichtbar · schau nach " + O.dirLong(lk.az); }
    else if (nv.visible.start - now < 3600000) { pt.textContent = ""; pt.append("Über " + HOME.name + " sichtbar in "); const s = document.createElement("span"); s.className = "mono"; s.textContent = countdown(nv.visible.start - now); pt.append(s); }
    else pt.textContent = "Über " + HOME.name + " sichtbar: " + wday(nv.visible.start, now) + " " + hm(nv.visible.start);

    renderNext(now, lk);
    renderList(now);
  }

  function fact(dl, k, v) { const dt = document.createElement("dt"), dd = document.createElement("dd"); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }

  let nextSig = "";
  function renderNext(now, lk) {
    const p = focusPass(now), card = $("#next");
    if (!p) { $("#next-kicker").textContent = "Überflüge"; $("#next-title").textContent = "Keine Überflüge berechnet"; $("#next-count").hidden = true; drawRadar(null); return; }
    const v = p.visible, start = v ? v.start : p.rise, end = v ? v.end : p.set;
    const isLive = now >= start - 120000 && now <= end, on = now >= start;
    const manual = selected !== null, sig = p.rise + "|" + isLive + "|" + on + "|" + manual;
    if (sig !== nextSig) {
      nextSig = sig;
      card.classList.toggle("live", isLive && !!v);
      $("#next-kicker").textContent = v ? (isLive ? (on ? "Jetzt sichtbar" : "Gleich sichtbar") : manual ? "Ausgewählter Überflug" : "Nächster sichtbarer Überflug")
        : (manual ? "Ausgewählter Überflug · nicht sichtbar" : "In 10 Tagen nicht sichtbar · nächster Überflug");
      $("#next-title").textContent = wday(start, now) + " " + hm(start);
      const dl = $("#next-facts"); dl.textContent = "";
      if (v) {
        fact(dl, "Beginn", hms(v.start) + " · " + O.dir(v.azStart) + " · " + Math.round(v.elStart) + "°");
        fact(dl, "Höchster Punkt", hms(p.maxAt) + " · " + O.dir(p.azMax) + " · " + Math.round(p.maxEl) + "°");
        fact(dl, "Ende", hms(v.end) + " · " + O.dir(v.azEnd) + " · " + Math.round(v.elEnd) + "°");
        fact(dl, "Dauer", Math.max(1, Math.round((v.end - v.start) / 60000)) + " min");
        if (v.mag !== null) fact(dl, "Helligkeit", "ca. " + sign(v.mag) + " mag · " + brightness(v.mag));
      } else {
        fact(dl, "Aufgang", hms(p.rise) + " · " + O.dir(p.azRise));
        fact(dl, "Höchster Punkt", hms(p.maxAt) + " · " + O.dir(p.azMax) + " · " + Math.round(p.maxEl) + "°");
        fact(dl, "Untergang", hms(p.set) + " · " + O.dir(p.azSet));
        fact(dl, "Warum nicht sichtbar", WHY[p.why]);
      }
      const acts = $("#next-actions"); acts.textContent = "";
      const b = document.createElement("button"); b.type = "button"; b.className = "btn primary"; b.innerHTML = '<svg class="ic"><use href="#i-cal"/></svg>'; b.append("In den Kalender"); b.addEventListener("click", () => icsFor(p)); acts.append(b);
      if (manual) { const back = document.createElement("button"); back.type = "button"; back.className = "btn"; back.textContent = "Zum nächsten Überflug"; back.addEventListener("click", () => { selected = null; listSig = ""; tick(); }); acts.append(back); }
      if (radarFor !== p.rise) drawRadar(p);
    }
    // Live lines, each second.
    const look = $("#next-look");
    if (isLive && v) {
      look.textContent = "";
      if (lk.el >= 0) { look.append("Schau nach "); const b = document.createElement("b"); b.textContent = O.dirLong(lk.az); look.append(b, ", " + Math.round(lk.el) + "° hoch"); }
      else { look.append("Erscheint gleich im "); const b = document.createElement("b"); b.textContent = O.dirLong(v.azStart); look.append(b); }
    } else if (v) {
      look.textContent = ""; look.append("Erscheint im "); const b = document.createElement("b"); b.textContent = O.dirLong(v.azStart); look.append(b, ", steigt bis " + Math.round(v.maxEl) + "° und zieht nach " + O.dirLong(v.azEnd));
    } else look.textContent = "Die ISS zieht über " + HOME.name + ", ist aber nicht zu sehen (" + WHY[p.why] + ").";
    const cd = $("#next-count"); cd.hidden = false;
    $("#next-count-pre").textContent = on ? "noch" : "in";
    $("#next-count-val").textContent = countdown((on ? end : start) - now);
    // The ISS on the radar while it is over the horizon during this pass.
    if (radarDot) {
      if (now >= p.rise && now <= p.set && lk.el >= 0) { const [x, y] = skyXY(lk.az, lk.el); radarDot.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`); radarDot.setAttribute("visibility", "visible"); }
      else radarDot.setAttribute("visibility", "hidden");
    }
  }

  function renderList(now) {
    const list = upcoming(now).filter(p => filter === "all" || p.visible), focus = focusPass(now);
    const sig = filter + "|" + (focus && focus.rise) + "|" + list.map(p => p.rise).join(",") + "|" + dayNum(now);
    if (sig === listSig) return; listSig = sig;
    const ol = $("#pass-list"); ol.textContent = "";
    if (!list.length) {
      const li = document.createElement("li"); li.className = "empty"; li.innerHTML = '<svg class="ic"><use href="#i-moon"/></svg>';
      li.append(PASSES.length ? "In den nächsten 10 Tagen ist die ISS über " + HOME.name + " nicht mit freiem Auge zu sehen." : "Überflüge werden berechnet …");
      ol.append(li); return;
    }
    let day = null;
    for (const p of list) {
      const v = p.visible, start = v ? v.start : p.rise, end = v ? v.end : p.set, d = dayNum(start);
      if (d !== day) { day = d; const h = document.createElement("li"); h.className = "day"; h.textContent = dayHead(start, now); ol.append(h); }
      const li = document.createElement("li"); li.className = "pass" + (v ? "" : " dim") + (focus && p.rise === focus.rise && !selected ? " is-next" : "");
      li.tabIndex = 0; li.setAttribute("aria-current", String(selected === p.rise));
      const chip = document.createElement("span"); chip.className = "chip"; chip.textContent = hm(start);
      const main = document.createElement("div"); main.className = "pass-main";
      const top = document.createElement("span"); top.className = "top";
      top.textContent = Math.max(1, Math.round((end - start) / 60000)) + " min · bis " + Math.round(v ? v.maxEl : p.maxEl) + "° · " + O.dir(v ? v.azStart : p.azRise) + " → " + O.dir(v ? v.azEnd : p.azSet);
      const sub = document.createElement("span"); sub.className = "sub";
      if (v) sub.textContent = (v.mag !== null ? "ca. " + sign(v.mag) + " mag · " + brightness(v.mag) : "") + (v.endsIn === "shadow" ? " · endet im Erdschatten" : "");
      else { sub.textContent = "nicht sichtbar"; const t = document.createElement("span"); t.className = "tag"; t.textContent = WHY[p.why]; sub.append(t); }
      main.append(top, sub);
      const elev = document.createElement("div"); elev.className = "elev"; elev.title = "Höchster Punkt über dem Horizont";
      const meter = document.createElement("div"); meter.className = "meter"; const fill = document.createElement("i"); fill.style.width = (Math.min(90, p.maxEl) / 90 * 100).toFixed(1) + "%"; meter.append(fill);
      const deg = document.createElement("span"); deg.textContent = Math.round(p.maxEl) + "°"; elev.append(meter, deg);
      const ics = document.createElement("button"); ics.type = "button"; ics.className = "ics"; ics.title = "In den Kalender"; ics.setAttribute("aria-label", "Überflug um " + hm(start) + " in den Kalender"); ics.innerHTML = '<svg class="ic"><use href="#i-cal"/></svg>';
      ics.addEventListener("click", e => { e.stopPropagation(); icsFor(p); });
      li.append(chip, main, elev, ics);
      const pick = () => { selected = p.rise; listSig = ""; nextSig = ""; tick(); if (matchMedia("(max-width: 980px)").matches) $("#next").scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" }); };
      li.addEventListener("click", pick); li.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      ol.append(li);
    }
  }

  $$("[data-filter]").forEach(b => b.addEventListener("click", () => {
    filter = b.dataset.filter; $$("[data-filter]").forEach(x => x.setAttribute("aria-selected", String(x === b)));
    $("#passes-note").textContent = filter === "all" ? "Alle Überflüge mit mindestens 10° Höhe. Grau: die ISS ist dabei nicht zu sehen (Tageslicht oder Erdschatten)." : "Sichtbar heißt: mindestens 10° über dem Horizont, von der Sonne beleuchtet, während der Himmel dunkel ist.";
    listSig = ""; tick();
  }));

  // ---------- Start ----------
  fetch("data/world.json").then(r => r.json()).then(w => {
    WORLD = { land: topojson.feature(w, w.objects.land), borders: topojson.mesh(w, w.objects.countries, (a, b) => a !== b) };
    COUNTRIES = topojson.feature(w, w.objects.countries).features.map(f => ({ f, box: d3.geoBounds(f) }));
    lastDraw = 0;
  }).catch(e => console.warn("Karte nicht geladen", e));

  try { const c = JSON.parse(localStorage.getItem("iss-tle") || "null"); if (c && valid(c.line1, c.line2)) adopt(c); } catch { /* none */ }
  layout();
  requestAnimationFrame(draw);
  loadTLE();
  setInterval(loadTLE, 6 * 3600000);
  // Tick on the full second.
  setTimeout(function again() { tick(); setTimeout(again, 1000 - (Date.now() % 1000) + 5); }, 1000 - (Date.now() % 1000));
  tick();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { lastDraw = 0; tick(); } });
})();
