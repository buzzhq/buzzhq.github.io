"""Shared helpers for the daily game tools (hebsentence.py, grammar.py, timestables.py, and the tier scheme).

Finish code = TAG + 2 digits from sha256 of the payload, key = sha256(f"{secret}|{date}|{id}")[:16].

Tiered codes (from Dec 2026): payload is f"{key}|{answer}|{tier}" with tier clean / trying / clicking.
  clean    = 120% of base points (rounded half-up)
  trying   = 75%
  clicking = 25%
Legacy codes hash f"{key}|{answer}" with no tier and verify as 100% of base points.
The WhatsApp text stays short (`tt1 GX68`). verify() tries every tier plus legacy and prints which one matched.
"""
import datetime, hashlib, json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(HERE)
CJ = os.path.join(REPO, "challenges.json"); AJ = os.path.join(os.path.dirname(REPO), "challenge-answers.json")
TAGS = ["GT", "RS", "ZR", "VX", "TX", "RX", "GX", "ST", "XR", "JX", "KZ", "MZ", "DR", "BX", "FZ", "NX"]
TIER_ORDER = ("clean", "trying", "clicking", "legacy")
# Integer percents so half-up rounding matches effort.js exactly (10 * 25% = 2.5 → 3).
TIER_PCT = {"clean": 120, "trying": 75, "clicking": 25, "legacy": 100}
TIER_LABEL = {"clean": "120% clean", "trying": "75% trying", "clicking": "25% clicking", "legacy": "100% legacy"}

def sha(s): return hashlib.sha256(s.encode()).hexdigest()
def code_from_hex(h): return TAGS[int(h[0:2], 16) % 16] + str(int(h[2:6], 16) % 90 + 10)
def payload(key, ans, tier=None):
    if not tier or tier == "legacy": return f"{key}|{ans}"
    return f"{key}|{ans}|{tier}"
def code(key, ans, tier=None): return code_from_hex(sha(payload(key, ans, tier)))
def limits(steps):
    steps = max(1, int(steps))
    clean_max = 0 if steps == 1 else max(1, steps * 15 // 100)
    try_max = 1 if steps == 1 else max(clean_max + 1, steps * 50 // 100)
    return steps, clean_max, try_max
def tier_for(mistakes, steps):
    mistakes = max(0, int(mistakes))
    _steps, clean_max, try_max = limits(steps)
    if mistakes <= clean_max: return "clean"
    if mistakes <= try_max: return "trying"
    return "clicking"
def points_for(base, tier):
    return (int(base) * TIER_PCT[tier] + 50) // 100
def pick_tier(hits):
    """hits: tier names whose short codes collided. Award the lowest payout so a collision can't be read as a bonus."""
    if not hits: return None
    if len(hits) == 1: return {"tier": hits[0], "also": []}
    best = min(hits, key=lambda t: (TIER_PCT[t], t))
    return {"tier": best, "also": [t for t in hits if t != best]}
def classify(key, ans, submitted):
    submitted = re.sub(r"\s+", "", submitted).upper()
    hits = [t for t in TIER_ORDER if code(key, ans, t) == submitted]
    return pick_tier(hits)
def tier_suffix(key, ans, base):
    return " | ".join(f"{TIER_LABEL[t]} {code(key, ans, t)} +{points_for(base, t)}" for t in TIER_ORDER)
def load(p): return json.load(open(p, encoding="utf-8"))
def load_answers():
    try: return load(AJ)
    except FileNotFoundError: return {"answers": {}}
def dump(p, d):
    with open(p, "w", encoding="utf-8") as f: json.dump(d, f, ensure_ascii=False, indent=2); f.write("\n")
def today(): return subprocess.run(["date", "+%F"], capture_output=True, text=True, env={**os.environ, "TZ": "Australia/Sydney"}).stdout.strip()
def node(js):
    out = subprocess.run(["node", "-e", js], capture_output=True, text=True)
    if out.returncode: sys.exit("engine error: " + out.stderr)
    return json.loads(out.stdout)
def check_date(d):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", d): sys.exit("date must be YYYY-MM-DD")
    datetime.date.fromisoformat(d)
def verify(text, date, prefix, expected, describe):
    """expected(date) -> {id: (legacy_code, points, info, key, answer)}

    A matching code is printed with its tier (120% clean / 75% trying / 25% clicking / 100% legacy)
    and the exact tiered points. The total is the sum of those points.
    """
    t = date or today()
    dates = [date] if date else [t, (datetime.date.fromisoformat(t) - datetime.timedelta(days=1)).isoformat()]
    found = re.findall(rf"\b({prefix}\s*\d+)\s*[:=-]?\s*([a-z]{{2}}\s*\d{{2}})\b", text, re.I)
    if not found: sys.exit(f"no {prefix} codes found (expected e.g. '{prefix}1 GT47')")
    total = 0
    for cid, cd in found:
        cid = re.sub(r"\s+", "", cid).lower(); cd = re.sub(r"\s+", "", cd).upper(); hit = None
        for d in dates:
            e = expected(d)
            if cid not in e or len(e[cid]) < 5: continue
            found_tier = classify(e[cid][3], e[cid][4], cd)
            if found_tier: hit = (d, e[cid], found_tier); break
        if hit:
            d, rec, ft = hit
            earned = points_for(rec[1], ft["tier"])
            total += earned
            extra = ""
            if ft["also"]:
                extra = " (also matches " + ", ".join(TIER_LABEL[x] for x in ft["also"]) + "; counted lower tier)"
            print(f"OK    {cid} {cd}  = {d} {describe(rec[2])}  {TIER_LABEL[ft['tier']]}  +{earned}{extra}")
        else: print(f"WRONG {cid} {cd}  (not a valid code for {', '.join(dates)})")
    print(f"total +{total}")
