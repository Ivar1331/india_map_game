// Checks every level file for mistakes before you push.
// Usage (from the project folder):  node tools/check-levels.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const ctx = { console };
vm.createContext(ctx);
const run = (f) => vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
run("js/i18n.js");
const levelFiles = fs.readdirSync(path.join(root, "js/levels")).filter((f) => f.endsWith(".js")).sort();
levelFiles.forEach((f) => run("js/levels/" + f));
vm.runInContext("this.__ = { LEVELS, STATE_NAMES, UI }", ctx);
const { LEVELS, STATE_NAMES, UI } = ctx.__;

const codes = new Set(STATE_NAMES.map((s) => s[0]));
let problems = 0;
const bad = (msg) => { problems++; console.log("  ✗ " + msg); };

// Can every card sit on its own state at the same time? (bipartite matching)
function perfectMatch(cards) {
  const owner = {};
  const tryCard = (i, seen) => {
    for (const s of cards[i].accept) {
      if (seen.has(s)) continue;
      seen.add(s);
      if (owner[s] === undefined || tryCard(owner[s], seen)) { owner[s] = i; return true; }
    }
    return false;
  };
  return cards.every((_, i) => tryCard(i, new Set()));
}

const keys = new Set();
for (const lv of LEVELS) {
  console.log(`${lv.emoji}  ${lv.name.en.padEnd(18)} ${String(lv.cards.length).padStart(2)} cards${lv.images ? "  (photos)" : ""}${lv.asOf ? "  updated " + lv.asOf : ""}`);
  if (keys.has(lv.key)) bad(`duplicate level key "${lv.key}"`);
  keys.add(lv.key);
  for (const f of ["name", "tagline", "bank", "tag", "intro"])
    for (const l of ["en", "hi", "or"]) if (!lv[f] || !lv[f][l]) bad(`${lv.key}: missing ${f}.${l}`);
  if (lv.cards.length > 28) bad(`${lv.key}: more than 28 cards`);
  lv.cards.forEach((c, i) => {
    for (const s of c.accept) if (!codes.has(s)) bad(`${lv.key} card ${i + 1}: unknown state code "${s}"`);
    for (const l of ["en", "hi", "or"]) {
      if (!c.text[l]) bad(`${lv.key} card ${i + 1}: missing name (${l})`);
      if (!c.fact[l]) bad(`${lv.key} card ${i + 1}: missing fact (${l})`);
    }
  });
  if (!perfectMatch(lv.cards)) bad(`${lv.key}: some cards have no free state left — the level could never be finished`);
}
for (const l of ["hi", "or"])
  for (const k of Object.keys(UI.en)) if (UI[l][k] === undefined) bad(`UI word "${k}" missing in ${l}`);

console.log(problems ? `\n${problems} problem(s) found.` : `\nAll ${LEVELS.length} levels look good ✓`);
process.exit(problems ? 1 : 0);
