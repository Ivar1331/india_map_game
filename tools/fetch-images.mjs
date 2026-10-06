// Downloads one free-licence photo per card from Wikipedia / Wikimedia Commons into assets/images,
// then writes assets/images/manifest.js (used by the game) and CREDITS.md (author + licence for every photo).
//
// Usage (Node 18 or newer, from the project folder):
//   node tools/fetch-images.mjs            → download photos that are missing
//   node tools/fetch-images.mjs --force    → download everything again
//   node tools/fetch-images.mjs temples    → only one level (use the level key)
//
// To change a photo: edit the last item (Wikipedia title) of that card's row in js/levels/*.js,
// delete its file from assets/images, and run this again.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "assets/images");
const UA = "DiscoverIndiaKidsGame/1.0 (https://kiddymaitri.com; educational game)";
const API = "https://en.wikipedia.org/w/api.php";
const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.find((a) => !a.startsWith("--"));

// ---- load the levels exactly as the browser does
const ctx = {};
vm.createContext(ctx);
const run = (f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
run("js/i18n.js");
fs.readdirSync(path.join(root, "js/levels")).filter((f) => f.endsWith(".js")).sort().forEach((f) => run("js/levels/" + f));
const LEVELS = vm.runInContext("LEVELS", ctx);

// must match Photos.key() in js/game.js
const key = (q) => q.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (html) => String(html || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

async function api(params) {
  const u = new URL(API);
  Object.entries({ action: "query", format: "json", ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
  for (let tries = 0; tries < 3; tries++) {
    const r = await fetch(u, { headers: { "User-Agent": UA } });
    if (r.ok) return r.json();
    await sleep(1500 * (tries + 1));
  }
  throw new Error("Wikipedia API failed for " + u);
}

// Which free image does Wikipedia use for this article? (falls back to a search)
async function findFile(q) {
  const base = { prop: "pageimages", piprop: "name", pilicense: "free" };
  let j = await api({ ...base, titles: q, redirects: 1 });
  let page = Object.values(j.query?.pages || {})[0];
  if (!page?.pageimage) {
    j = await api({ ...base, generator: "search", gsrsearch: q, gsrlimit: 1, gsrnamespace: 0 });
    page = Object.values(j.query?.pages || {})[0];
  }
  return page?.pageimage ? { file: page.pageimage, article: page.title } : null;
}

async function fileInfo(file) {
  const j = await api({ titles: "File:" + file, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: 640 });
  const ii = Object.values(j.query?.pages || {})[0]?.imageinfo?.[0];
  if (!ii) return null;
  const m = ii.extmetadata || {};
  return {
    url: ii.thumburl || ii.url,
    filePage: ii.descriptionurl,
    artist: strip(m.Artist?.value) || "Unknown author",
    license: strip(m.LicenseShortName?.value) || "See file page",
    licenseUrl: m.LicenseUrl?.value || "",
  };
}

// ---- collect every photo the game needs
const wanted = new Map();          // key -> { query, level, name }
for (const lv of LEVELS) {
  if (!lv.images || (only && lv.key !== only)) continue;
  for (const c of lv.cards) if (!wanted.has(key(c.wiki))) wanted.set(key(c.wiki), { query: c.wiki, level: lv.name.en, name: c.text.en });
}

const manifestPath = path.join(OUT, "manifest.js");
let manifest = {};   // manifest.js sets window.IMAGE_MANIFEST; read it back
try { const w = {}; vm.runInNewContext(fs.readFileSync(manifestPath, "utf8"), { window: w }); manifest = w.IMAGE_MANIFEST || {}; } catch { /* first run */ }

fs.mkdirSync(OUT, { recursive: true });
let got = 0, skipped = 0, missing = [];
console.log(`Fetching ${wanted.size} photos…\n`);
for (const [k, w] of wanted) {
  const have = manifest[k] && fs.existsSync(path.join(OUT, manifest[k].file));
  if (have && !force) { skipped++; continue; }
  try {
    const found = await findFile(w.query);
    const info = found && (await fileInfo(found.file));
    if (!info) { missing.push(w); console.log(`  –  ${w.level}: ${w.name}  (no free photo found)`); continue; }
    const ext = (path.extname(new URL(info.url).pathname).toLowerCase().match(/\.(jpe?g|png|webp|gif)$/) || [".jpg"])[0];
    const file = k + ext;
    const res = await fetch(info.url, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error("download " + res.status);
    fs.writeFileSync(path.join(OUT, file), Buffer.from(await res.arrayBuffer()));
    manifest[k] = { file, title: found.article, filePage: info.filePage, artist: info.artist, license: info.license, licenseUrl: info.licenseUrl, query: w.query };
    got++;
    console.log(`  ✓  ${w.level}: ${w.name}  ←  ${found.file}`);
    await sleep(250);   // be gentle with Wikimedia's servers
  } catch (e) {
    missing.push(w);
    console.log(`  ✗  ${w.level}: ${w.name}  (${e.message})`);
  }
}

// ---- write manifest.js and CREDITS.md
const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(manifestPath, `/* Made by tools/fetch-images.mjs — photo list used by the game. */\nwindow.IMAGE_MANIFEST = ${JSON.stringify(sorted, null, 1)};\n`);

let md = `# Photo credits\n\nAll photos come from Wikipedia / Wikimedia Commons and are used under their free licences.\nClick a file link to see the full licence. This file is made by \`tools/fetch-images.mjs\`.\n\n| Photo | Used for | Author | Licence |\n|---|---|---|---|\n`;
for (const [, m] of Object.entries(sorted)) {
  md += `| [${m.file}](assets/images/${m.file}) ([source](${m.filePage})) | ${m.title} | ${m.artist.replace(/\|/g, "/")} | ${m.licenseUrl ? `[${m.license}](${m.licenseUrl})` : m.license} |\n`;
}
md += `\nFonts: Baloo 2 and Baloo Bhaina 2 by Ek Type, SIL Open Font License 1.1.\nMap boundaries: github.com/udit-001/india-maps-data.\n`;
fs.writeFileSync(path.join(root, "CREDITS.md"), md);

console.log(`\nDone: ${got} downloaded, ${skipped} already there, ${missing.length} without a photo.`);
if (missing.length) console.log("Cards without a photo show the level emoji instead. Try a different Wikipedia title for them.");
