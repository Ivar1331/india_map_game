// Rebuilds js/map-data.js from tools/data/india.json (India's official state boundaries).
// You only need this if you change the map source or the level of detail.
// Usage (from the project folder):  npm install   then   npm run map
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const topo = require("topojson-client");
const d3 = require("d3-geo");
const pl = require("polylabel"); const polylabel = pl.default || pl;

const DATA = path.join(__dirname, "data");
const src = path.join(DATA, "india.json");
const out = path.join(__dirname, "..", "js", "map-data.js");
process.chdir(DATA);

// 1. simplify the shared-arc topology so borders stay watertight
execSync(`npx mapshaper -i "${src}" -o format=geojson simp.json target=states ` +
  `-simplify 6% keep-shapes -filter-islands min-area=0.4km2 -quiet`, { stdio: "inherit" });
execSync(`npx mapshaper -i "${src}" -target states -simplify 6% keep-shapes ` +
  `-filter-islands min-area=0.4km2 -o format=topojson simp_topo.json -quiet`, { stdio: "inherit" });

const geo = JSON.parse(fs.readFileSync("simp.json"));
const tj = JSON.parse(fs.readFileSync("simp_topo.json"));
const objKey = Object.keys(tj.objects)[0];
const neigh = topo.neighbors(tj.objects[objKey].geometries);

const STATES = ["Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa",
  "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
  "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"];

// 2. project into a 1000-wide viewBox
const W = 1000, PAD = 14;
// fit on a MultiPoint of every vertex (immune to ring winding order)
const allPts = [];
geo.features.forEach((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates)
  .forEach((poly) => poly.forEach((ring) => ring.forEach((p) => allPts.push(p)))));
const mp = { type: "MultiPoint", coordinates: allPts };
const proj = d3.geoMercator().fitWidth(W - PAD * 2, mp);
const b = d3.geoPath(proj).bounds(mp);
const H = Math.ceil(b[1][1] - b[0][1] + PAD * 2);
proj.translate([proj.translate()[0] - b[0][0] + PAD, proj.translate()[1] - b[0][1] + PAD]);
const shoelace = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };

const r1 = (v) => Math.round(v * 10) / 10;
const features = geo.features.map((f, i) => {
  const name = f.properties.st_nm;
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const rings = [];
  let best = null, bestA = -1, areaSum = 0;
  for (const poly of polys) {
    const pr = poly.map((ring) => ring.map((p) => proj(p).map(r1)));
    pr.forEach((r) => rings.push(r.flat()));
    const a = Math.abs(shoelace(pr[0])) - pr.slice(1).reduce((t, r) => t + Math.abs(shoelace(r)), 0);
    areaSum += a;
    if (a > bestA) { bestA = a; best = pr; }
  }
  const lab = polylabel(best, 0.5);
  return {
    name, sid: STATES.indexOf(name) + 1, rings,
    label: [r1(lab[0]), r1(lab[1])], labelR: r1(lab.distance),
    area: Math.round(areaSum), idx: i,
  };
});

// 3. colour states so neighbours never share a colour (greedy, biggest first)
const NCOL = 6;
const colour = new Array(features.length).fill(-1);
[...features].sort((a, b) => b.area - a.area).forEach((f) => {
  const used = new Set(neigh[f.idx].map((j) => colour[j]));
  let c = 0;
  while (used.has(c)) c++;
  colour[f.idx] = c % NCOL;
});

// Lakshadweep's coral islands vanish when simplified: draw them as dots from the raw data
const rawTopo = JSON.parse(fs.readFileSync(src));
const raw = topo.feature(rawTopo, rawTopo.objects.states);
const lak = raw.features.find((f) => f.properties.st_nm === "Lakshadweep");
const lakF = features.find((f) => f.name === "Lakshadweep");
if (lak && lakF) {
  const polys = lak.geometry.type === "Polygon" ? [lak.geometry.coordinates] : lak.geometry.coordinates;
  // main inhabited islands (lon, lat): Kavaratti, Agatti, Amini, Kadmat, Kiltan, Chetlat, Bitra, Andrott, Kalpeni, Minicoy
  const ISLANDS = [[72.64, 10.57], [72.19, 10.85], [72.73, 11.12], [72.78, 11.22], [73.0, 11.48],
    [72.71, 11.69], [72.18, 11.6], [73.68, 10.81], [73.64, 10.08], [73.05, 8.28]];
  lakF.dots = ISLANDS.map((p) => proj(p).map(r1));
  lakF.rings = [];
  const xs = lakF.dots.map((d) => d[0]), ys = lakF.dots.map((d) => d[1]);
  lakF.label = [r1((Math.min(...xs) + Math.max(...xs)) / 2), r1((Math.min(...ys) + Math.max(...ys)) / 2)];
}

const missing = STATES.filter((s) => !features.find((f) => f.name === s));
if (missing.length) throw new Error("Missing states: " + missing);

const outData = {
  w: W, h: H,
  regions: features.map((f) => ({
    name: f.name, sid: f.sid, c: colour[f.idx], label: f.label, lr: f.labelR, area: f.area,
    rings: f.rings, ...(f.dots ? { dots: f.dots } : {}),
  })),
};
fs.writeFileSync(out, "/* Generated by tools/build-map.js from tools/data/india.json - do not edit by hand */\nwindow.MAP_DATA = " + JSON.stringify(outData) + ";\n");
fs.unlinkSync("simp.json"); fs.unlinkSync("simp_topo.json");
const pts = features.reduce((s, f) => s + f.rings.reduce((a, r) => a + r.length / 2, 0), 0);
console.log(`viewBox ${W}x${H}, regions ${features.length}, points ${pts}, ` +
  `${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
