#!/usr/bin/env python3
"""Tier thresholds, tiered finish codes, and verifier output. Run: python3 tests/effort_verify.py"""
import json, os, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
from _daily import code, tier_for, points_for, limits, classify, pick_tier, payload, TIER_LABEL

fails = 0
def fail(w, m):
    global fails
    fails += 1
    print("FAIL", w, m)

# same bands as effort.js
assert_tiers = {
    (0, 1): "clean", (1, 1): "trying", (2, 1): "clicking", (3, 1): "clicking",
    (0, 8): "clean", (1, 8): "clean", (4, 8): "trying", (5, 8): "clicking",
    (3, 20): "clean", (4, 20): "trying", (10, 20): "trying", (11, 20): "clicking",
    (2, 14): "clean", (3, 14): "trying",
}
for (m, steps), want in assert_tiers.items():
    got = tier_for(m, steps)
    if got != want: fail("tier", f"{m}/{steps} → {got}, want {want}")
if limits(1) != (1, 0, 1): fail("limits", limits(1))
if limits(8)[1:] != (1, 4): fail("limits", limits(8))
if limits(20)[1:] != (3, 10): fail("limits", limits(20))
if limits(30)[1] != 4: fail("limits", limits(30))

want_pts = {(5, "clean"): 6, (5, "trying"): 4, (5, "clicking"): 1, (10, "clean"): 12,
            (10, "trying"): 8, (10, "clicking"): 3, (15, "clean"): 18, (15, "trying"): 11, (15, "clicking"): 4, (10, "legacy"): 10}
for (base, tier), pts in want_pts.items():
    if points_for(base, tier) != pts: fail("points", f"{base} {tier} → {points_for(base, tier)}")

key, ans = "testkey123", "7632"
if payload(key, ans) != f"{key}|{ans}": fail("payload", "legacy")
if payload(key, ans, "clean") != f"{key}|{ans}|clean": fail("payload", "clean")
if code(key, ans) != code(key, ans, "legacy"): fail("code", "legacy alias")
legacy = code(key, ans)
seen = {legacy}
for tier in ("clean", "trying", "clicking"):
    cd = code(key, ans, tier)
    if not (len(cd) == 4 and cd[:2].isalpha() and cd[2:].isdigit()): fail("shape", cd)
    hit = classify(key, ans, cd)
    if not hit or hit["tier"] != tier: fail("classify", f"{tier} → {hit}")
    if cd == legacy: fail("split", f"{tier} equals legacy")
    seen.add(cd)
if classify(key, ans, legacy)["tier"] != "legacy": fail("classify", "legacy")
if classify(key, ans, "zz00") is not None: fail("classify", "garbage matched")
# a collision between a high tier and a low one pays the lower one
low = pick_tier(["clean", "clicking"])
if low["tier"] != "clicking" or "clean" not in low["also"]: fail("collision", low)
if pick_tier(["trying", "legacy"])["tier"] != "trying": fail("collision", "trying vs legacy")
if pick_tier(["clean"])["also"] != []: fail("collision", "single")

# end-to-end: the real verifiers detect each tier and the legacy code, and sum the points
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def run(args):
    out = subprocess.run(args, cwd=ROOT, capture_output=True, text=True)
    if out.returncode: fail("tool", args[1] + " " + out.stderr + out.stdout)
    return out.stdout

# grammar on a seeded day: one question, base 5 → clean 6, trying 4, clicking 1, legacy 5
cj = json.load(open(os.path.join(ROOT, "challenges.json"), encoding="utf-8"))
g = next(c for c in cj["challenges"] if c["date"] == "2026-10-18" and c["id"] == "gr1")
# answer comes from the engine, via the codes helper's classify path — pull it by hashing all tiers against codes output
codes_out = run([sys.executable, "tools/grammar.py", "codes", "2026-10-18"])
if "code: gr1 " not in codes_out or "120% clean" not in codes_out or "100% legacy" not in codes_out:
    fail("codes", codes_out)
clean = None
for line in codes_out.splitlines():
    if "code: gr1 " in line:
        clean = line.split("code: gr1 ")[1].split()[0]
        break
if not clean: fail("codes", "no gr1 clean code")

def verify_one(tool, text, date, expect_tier, expect_pts):
    out = run([sys.executable, tool, "verify", text, "--date", date])
    label = TIER_LABEL[expect_tier]
    if f"{label}  +{expect_pts}" not in out: fail("verify", f"{text} want {label} +{expect_pts}\n{out}")
    if not out.strip().endswith(f"total +{expect_pts}"): fail("total", out)
    return out

# rebuild each tier code from the key printed... we don't print the key. Recompute from the challenge + engine answer.
bank = subprocess.run(["node", "-e",
    "const G=require('./grammar-engine.js');console.log(JSON.stringify(G.BANK.find(q=>q.id===" + json.dumps(g["qid"]) + ")))"],
    cwd=ROOT, capture_output=True, text=True)
q = json.loads(bank.stdout)
for tier, pts in (("clean", 6), ("trying", 4), ("clicking", 1), ("legacy", 5)):
    cd = code(g["key"], q["a"], None if tier == "legacy" else tier)
    verify_one("tools/grammar.py", f"gr1 {cd}", "2026-10-18", tier, pts)
if code(g["key"], q["a"], "clean") != clean: fail("codes", f"printed {clean} != computed {code(g['key'], q['a'], 'clean')}")

# two codes in one message: points add up
g2 = next(c for c in cj["challenges"] if c["date"] == "2026-10-18" and c["id"] == "gr2")
bank2 = subprocess.run(["node", "-e", "const G=require('./grammar-engine.js');console.log(G.BANK.find(q=>q.id===" + json.dumps(g2["qid"]) + ").a)"], cwd=ROOT, capture_output=True, text=True)
ans2 = bank2.stdout.strip()
msg = f"gr1 {code(g['key'], q['a'], 'trying')}, gr2 {code(g2['key'], ans2, 'clean')}"
out = run([sys.executable, "tools/grammar.py", "verify", msg, "--date", "2026-10-18"])
if "75% trying  +4" not in out or "120% clean  +6" not in out or not out.strip().endswith("total +10"):
    fail("sum", out)

# maths garage: legacy code still worth the full base, clean worth 120%
mg = next(c for c in cj["challenges"] if c["date"] == "2026-10-05" and c["id"] == "mg1")
eng = subprocess.run(["node", "-e", "const E=require('./maths-engine.js');const p=E.build({mode:'mult',a:318,b:24});console.log(p.answer)"], cwd=ROOT, capture_output=True, text=True)
if eng.stdout.strip() != "7632": fail("engine", eng.stdout + eng.stderr)
base = mg["points"]
for tier, mult in (("clean", 120), ("trying", 75), ("clicking", 25), ("legacy", 100)):
    cd = code(mg["key"], "7632", None if tier == "legacy" else tier)
    verify_one("tools/stepgame.py", f"mg1 {cd}", "2026-10-05", tier, (base * mult + 50) // 100)

print(f"{fails} FAILURES" if fails else "OK: python tiers, legacy codes, verifier totals")
sys.exit(1 if fails else 0)
