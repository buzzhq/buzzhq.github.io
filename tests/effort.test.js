// Run: node tests/effort.test.js
// Effort tiers, half-up points, tiered finish codes (matched to tools/_daily.py), the 2s cooldown,
// and the Run Scoreboard HTML.
const E = require("../effort.js");
const crypto = require("crypto");
const { execSync } = require("child_process");
let fails = 0;
const fail = (w, m) => { fails++; console.error("FAIL", w, m); };
const sha = s => crypto.createHash("sha256").update(s).digest("hex");

// --- thresholds: 1 step is strict; longer games allow a small clean band, then a trying band ---
function expectTier(mistakes, steps, tier) {
  const got = E.tierFor(mistakes, steps);
  if (got !== tier) fail("tier", `${mistakes} mistakes / ${steps} steps → ${got}, want ${tier}`);
}
// single question (Sentence Detective, 3 or 4 choices): 0 clean, 1 good try, 2+ clicking
expectTier(0, 1, "clean");
expectTier(1, 1, "trying");
expectTier(2, 1, "clicking");
expectTier(3, 1, "clicking");
// short multi-step: clean allows 1 slip (15% rounds below 1, so the floor is 1)
for (const steps of [2, 3, 4, 6, 8]) {
  const { cleanMax, tryMax } = E.limits(steps);
  if (cleanMax !== 1) fail("limits", `${steps} steps cleanMax ${cleanMax}, want 1`);
  expectTier(0, steps, "clean");
  expectTier(1, steps, "clean");
  expectTier(2, steps, steps === 2 ? "trying" : (2 <= tryMax ? "trying" : "clicking"));
  expectTier(tryMax, steps, "trying");
  expectTier(tryMax + 1, steps, "clicking");
}
// 8-question warm-up: 1 miss is still clean, half the questions wrong is still a try, more is clicking
if (E.limits(8).tryMax !== 4) fail("limits", "8-step tryMax " + E.limits(8).tryMax);
expectTier(4, 8, "trying");
expectTier(5, 8, "clicking");
// longer: about 15% clean, 50% trying
if (E.limits(20).cleanMax !== 3) fail("limits", "20-step cleanMax " + E.limits(20).cleanMax);
if (E.limits(20).tryMax !== 10) fail("limits", "20-step tryMax " + E.limits(20).tryMax);
expectTier(3, 20, "clean");
expectTier(4, 20, "trying");
expectTier(10, 20, "trying");
expectTier(11, 20, "clicking");
if (E.limits(30).cleanMax !== 4) fail("limits", "30-step cleanMax " + E.limits(30).cleanMax);
expectTier(0, 14, "clean");
expectTier(2, 14, "clean"); // floor(14*0.15)=2
expectTier(3, 14, "trying");

// --- points: half-up, same integers the Python tools print ---
const pts = { "5/clean": 6, "5/trying": 4, "5/clicking": 1, "5/legacy": 5, "10/clean": 12, "10/trying": 8, "10/clicking": 3, "10/legacy": 10, "15/clean": 18, "15/trying": 11, "15/clicking": 4, "15/legacy": 15 };
for (const [k, v] of Object.entries(pts)) {
  const [base, tier] = k.split("/");
  if (E.pointsFor(+base, tier) !== v) fail("points", `${k} → ${E.pointsFor(+base, tier)}, want ${v}`);
}

// --- hash payload + short code, including legacy (no tier) ---
if (E.payload("abc", "7632") !== "abc|7632") fail("payload", "legacy default");
if (E.payload("abc", "7632", "legacy") !== "abc|7632") fail("payload", "legacy explicit");
if (E.payload("abc", "7632", "clean") !== "abc|7632|clean") fail("payload", "clean");
if (E.payload("k", "adverb", "clicking") !== "k|adverb|clicking") fail("payload", "clicking");
const tags = ["GT", "RS", "ZR", "VX", "TX", "RX", "GX", "ST", "XR", "JX", "KZ", "MZ", "DR", "BX", "FZ", "NX"];
function fromHex(h) { return tags[parseInt(h.slice(0, 2), 16) % 16] + String(parseInt(h.slice(2, 6), 16) % 90 + 10); }
for (const tier of [null, "legacy", "clean", "trying", "clicking"]) {
  const body = E.payload("testkey", "10-4-20", tier);
  if (E.codeFromHex(sha(body)) !== fromHex(sha(body))) fail("code", "codeFromHex " + tier);
}
let py;
try {
  py = JSON.parse(execSync(`python3 -c "
import json, sys
sys.path.insert(0, 'tools')
from _daily import code, tier_for, points_for, limits, classify, payload
rows = []
for steps in range(1, 41):
    for m in range(0, steps * 2 + 3):
        rows.append(['tier', m, steps, tier_for(m, steps), limits(steps)[1], limits(steps)[2]])
for base in (5, 10, 15):
    for t in ('clean', 'trying', 'clicking', 'legacy'):
        rows.append(['pts', base, t, points_for(base, t)])
key, ans = 'testkey123', '7632'
for t in (None, 'legacy', 'clean', 'trying', 'clicking'):
    rows.append(['code', t or 'legacy', code(key, ans, t), payload(key, ans, t)])
# a real classify round-trip, plus a garbage code
rows.append(['class', 'clean', classify(key, ans, code(key, ans, 'clean'))['tier']])
rows.append(['class', 'legacy', classify(key, ans, code(key, ans))['tier']])
rows.append(['class', 'bad', classify(key, ans, 'ZZ00')])
print(json.dumps(rows))
"`, { cwd: __dirname + "/.." }).toString());
} catch (e) { fail("python", e.stderr ? e.stderr.toString() : e.message); py = []; }
for (const row of py) {
  if (row[0] === "tier") {
    const [, m, steps, tier, cleanMax, tryMax] = row;
    if (E.tierFor(m, steps) !== tier) fail("parity", `tier ${m}/${steps} js ${E.tierFor(m, steps)} py ${tier}`);
    const lim = E.limits(steps);
    if (lim.cleanMax !== cleanMax || lim.tryMax !== tryMax) fail("parity", `limits ${steps}`);
  } else if (row[0] === "pts") {
    if (E.pointsFor(row[1], row[2]) !== row[3]) fail("parity", `points ${row[1]} ${row[2]}`);
  } else if (row[0] === "code") {
    const hex = sha(E.payload("testkey123", "7632", row[1] === "legacy" ? null : row[1]));
    if (E.codeFromHex(hex) !== row[3 - 1] && E.codeFromHex(hex) !== row[2]) fail("parity", `code ${row[1]} js ${E.codeFromHex(hex)} py ${row[2]}`);
    if (E.payload("testkey123", "7632", row[1] === "legacy" ? "legacy" : row[1]) !== row[3]) fail("parity", "payload " + row[1]);
  } else if (row[0] === "class") {
    if (row[1] !== "bad" && row[2] !== row[1]) fail("parity", "classify " + row);
    if (row[1] === "bad" && row[2] !== null) fail("parity", "garbage code should not match");
  }
}
// the three live tiers must not silently equal the legacy code for this vector
const legacy = E.codeFromHex(sha(E.payload("testkey123", "7632")));
for (const t of ["clean", "trying", "clicking"]) {
  const cd = E.codeFromHex(sha(E.payload("testkey123", "7632", t)));
  if (!/^[A-Z]{2}\d{2}$/.test(cd)) fail("shape", cd);
  if (cd === legacy) fail("shape", `${t} collided with legacy on the test vector`);
}

// --- cooldown: a wrong tap locks for 2s and does not count twice ---
const s = { mistakes: 0, wrong: new Set() };
if (!E.beginCooldown(s, 1000)) fail("cool", "first wrong should start the lock");
s.mistakes++; s.wrong.add(0);
if (E.beginCooldown(s, 1000)) fail("cool", "immediate second tap counted");
if (E.beginCooldown(s, 2999)) fail("cool", "tap at 1.999s counted");
if (s.mistakes !== 1) fail("cool", "mistakes " + s.mistakes);
if (E.releaseCooldown(s, 2999)) fail("cool", "released early");
if (!E.releaseCooldown(s, 3000)) fail("cool", "not released at 2.000s");
if (!E.beginCooldown(s, 3000)) fail("cool", "tap after 2s should count");
s.mistakes++;
if (s.mistakes !== 2) fail("cool", "second real miss not counted");
if (E.cooldownLabel(5000, 3000) !== "Hold on, think it through... 2s") fail("label", E.cooldownLabel(5000, 3000));
if (E.cooldownLabel(5000, 4000) !== "Hold on, think it through... 1s") fail("label", E.cooldownLabel(5000, 4000));
if (E.COOLDOWN_MS !== 2000) fail("cool", "duration");
const html = E.coolHTML({ cooling: true, coolUntil: 5000 });
if (!/Hold on, think it through\.\.\. /.test(html) || !/cool-note/.test(html)) fail("cool", "note html");
if (E.coolHTML({ cooling: false }) !== "") fail("cool", "no note when idle");

// --- Run Scoreboard rendering ---
if (E.runBoardHTML([]) !== "") fail("board", "hidden until something is finished");
const board = E.runBoardHTML([
  { id: "gr1", icon: "🕵️", name: "Sentence Detective", tier: "clean", mistakes: 0, earned: 6, max: 6 },
  { id: "tt1", icon: "✖️", name: "Times-tables warm-up", tier: "trying", mistakes: 3, earned: 8, max: 12 },
  { id: "mg1", icon: "🏎️", name: "Maths Garage race", tier: "clicking", mistakes: 12, earned: 3, max: 12 },
]);
if (!/id="runboard"/.test(board) || !/Run Scoreboard/.test(board)) fail("board", "card");
if (!/🌟 Clean Solve \+120%/.test(board)) fail("board", "clean badge");
if (!/💪 Good Try 75%/.test(board)) fail("board", "trying badge");
if (!/🎲 Too Many Guesses 25%/.test(board)) fail("board", "clicking badge");
if (!/0 mistakes/.test(board) || !/3 mistakes/.test(board) || !/12 mistakes/.test(board)) fail("board", "mistake counts");
if (!/>6</.test(board) || !/>8</.test(board) || !/>3</.test(board)) fail("board", "points earned");
if (!/6 pts/.test(board) || !/12 pts/.test(board)) fail("board", "clean max");
if (!/Today's Run total: <b>17<\/b> \/ 30 pts/.test(board)) fail("board", "total " + board);
const rules = E.rulesHTML();
if (!/120%/.test(rules) || !/75%/.test(rules) || !/25%/.test(rules) || !/2 seconds/.test(rules)) fail("rules", rules);
const tierLine = E.tierResultHTML("trying", 1, 4, 5);
if (!/Good Try 75%/.test(tierLine) || !/1 mistake/.test(tierLine) || !/4 pts/.test(tierLine) || !/6/.test(tierLine)) fail("result", tierLine);

console.log(fails ? `${fails} FAILURES` : "OK: effort tiers, codes, cooldown, scoreboard");
process.exit(fails ? 1 : 0);
