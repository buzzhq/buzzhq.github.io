// Shared effort rules for every challenge game (inline Today's run + standalone pages).
//
// Tiers, scaled to how many steps the challenge has:
//   clean 120%  — 1-step game: 0 mistakes. Longer games: at most max(1, 15% of steps)
//                 (one slip on a short game, about 10–15% on a long one).
//   trying 75%  — 1-step game: exactly 1 mistake (second try on a 3- or 4-choice question).
//                 Longer games: up to max(clean+1, 50% of steps). Still actually trying.
//   clicking 25% — anything past that (2+ guesses on one question, or lots of random taps).
// Points = half-up round of base × multiplier, done with integer percents so JS and Python match.
//
// Finish code = codeFromHex(sha256(`${key}|${answer}|${tier}`)) with tier clean|trying|clicking.
// The WhatsApp text stays `tt1 GX68`. Legacy codes hash `${key}|${answer}` (no tier) and are worth 100%.
(function (root) {
  "use strict";
  const COOLDOWN_MS = 2000;
  const CODE_TAGS = ["GT", "RS", "ZR", "VX", "TX", "RX", "GX", "ST", "XR", "JX", "KZ", "MZ", "DR", "BX", "FZ", "NX"];
  const TIERS = {
    clean: { id: "clean", pct: 120, emoji: "🌟", label: "🌟 Clean Solve +120%" },
    trying: { id: "trying", pct: 75, emoji: "💪", label: "💪 Good Try 75%" },
    clicking: { id: "clicking", pct: 25, emoji: "🎲", label: "🎲 Too Many Guesses 25%" },
    legacy: { id: "legacy", pct: 100, emoji: "📦", label: "📦 Saved earlier 100%" },
  };

  function limits(steps) {
    steps = Math.max(1, steps | 0);
    const cleanMax = steps === 1 ? 0 : Math.max(1, Math.floor(steps * 15 / 100));
    const tryMax = steps === 1 ? 1 : Math.max(cleanMax + 1, Math.floor(steps * 50 / 100));
    return { steps, cleanMax, tryMax };
  }
  function tierFor(mistakes, steps) {
    mistakes = Math.max(0, mistakes | 0);
    const lim = limits(steps);
    if (mistakes <= lim.cleanMax) return "clean";
    if (mistakes <= lim.tryMax) return "trying";
    return "clicking";
  }
  // Half-up: (base * pct + 50) / 100. 10 × 25% = 2.5 → 3, 10 × 75% = 7.5 → 8, 5 × 25% = 1.25 → 1.
  function pointsFor(base, tier) {
    const t = TIERS[tier] || TIERS.legacy;
    return Math.floor((Math.round(Number(base) || 0) * t.pct + 50) / 100);
  }
  function payload(key, answer, tier) {
    if (!tier || tier === "legacy") return `${key}|${answer}`;
    return `${key}|${answer}|${tier}`;
  }
  function codeFromHex(h) {
    return CODE_TAGS[parseInt(h.slice(0, 2), 16) % 16] + String(parseInt(h.slice(2, 6), 16) % 90 + 10);
  }

  function beginCooldown(state, now) {
    now = now == null ? Date.now() : now;
    if (state.cooling && now < state.coolUntil) return false;
    state.cooling = true;
    state.coolUntil = now + COOLDOWN_MS;
    return true;
  }
  function releaseCooldown(state, now) {
    now = now == null ? Date.now() : now;
    if (!state.cooling || now < state.coolUntil) return false;
    state.cooling = false;
    return true;
  }
  function stopCooldown(state) {
    if (!state) return;
    if (state.coolTimer) { clearInterval(state.coolTimer); state.coolTimer = null; }
    state.cooling = false;
  }
  function cooldownLabel(until, now) {
    const left = Math.max(0, (until || 0) - (now == null ? Date.now() : now));
    const s = Math.max(1, Math.ceil(left / 1000));
    return `Hold on, think it through... ${s}s`;
  }
  function coolHTML(state) {
    if (!state || !state.cooling) return "";
    return `<p class="cool-note" role="status">${cooldownLabel(state.coolUntil)}</p>`;
  }
  // Keep the countdown honest after a re-render, then unlock every option that isn't already a counted miss.
  function watchCooldown(state, rootEl) {
    if (!state) return;
    if (state.coolTimer) clearInterval(state.coolTimer);
    const tick = () => {
      if (!rootEl) return;
      const left = (state.coolUntil || 0) - Date.now();
      const note = rootEl.querySelector(".cool-note");
      if (left <= 0) {
        state.cooling = false;
        clearInterval(state.coolTimer);
        state.coolTimer = null;
        const opts = rootEl.querySelector(".mg-opts");
        if (opts) opts.classList.remove("cooling");
        rootEl.querySelectorAll(".mg-opt").forEach(b => {
          const i = Number(b.dataset.i);
          if (!(state.wrong && state.wrong.has(i))) b.disabled = false;
        });
        if (note) note.remove();
        return;
      }
      if (note) note.textContent = cooldownLabel(state.coolUntil);
    };
    state.coolTimer = setInterval(tick, 200);
  }

  function tierResultHTML(tier, mistakes, earned, base) {
    const n = Number(mistakes) || 0;
    const max = pointsFor(base || 0, "clean");
    const miss = `${n} mistake${n === 1 ? "" : "s"}`;
    if (!tier || !TIERS[tier] || tier === "legacy") {
      const pts = earned != null ? earned : (Number(base) || 0);
      const badge = tier === "legacy" ? `<p class="tier-line"><span class="tier-badge tier-legacy">${TIERS.legacy.label}</span></p>` : "";
      return badge + `<p class="rule">${miss} · <b>+${pts} pts</b> (clean solve max <b>${max}</b>)</p>`;
    }
    return `<p class="tier-line"><span class="tier-badge tier-${tier}">${TIERS[tier].label}</span></p>` +
      `<p class="rule">${miss} · you earned <b>${earned} pts</b> (clean solve max <b>${max}</b>)</p>`;
  }
  function rulesHTML() {
    return `<div class="fl-rules" id="effort-rules">` +
      `<p><b>⭐ Try for real — it pays more!</b></p>` +
      `<p>🌟 <b>Clean solve = 120%</b> of the points. No mistakes on a short question, or just a tiny slip on a long one.</p>` +
      `<p>💪 <b>Good try = 75%</b>. A miss or two, while you were still thinking.</p>` +
      `<p>🎲 <b>Too many guesses = 25%</b>. Tapping until it turns green pays a lot less.</p>` +
      `<p class="rule">Wrong tap? The buttons wait <b>2 seconds</b> so you can think it through. 🤔</p>` +
      `</div>`;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  function runBoardHTML(items) {
    if (!items || !items.length) return "";
    let total = 0, maxTotal = 0;
    const rows = items.map(it => {
      const tier = TIERS[it.tier] ? it.tier : "legacy";
      const t = TIERS[tier];
      const mistakes = Number(it.mistakes) || 0;
      const earned = Number(it.earned) || 0;
      const max = Number(it.max) || 0;
      total += earned; maxTotal += max;
      return `<li class="rb-row">` +
        `<span class="rb-name">${it.icon ? esc(it.icon) + " " : ""}<b>${esc(it.id)}</b> ${esc(it.name || "")}</span>` +
        `<span class="tier-badge tier-${tier}">${t.label}</span>` +
        `<span class="rb-meta">${mistakes} mistake${mistakes === 1 ? "" : "s"} · <b>${earned}</b> / ${max} pts</span>` +
        `</li>`;
    }).join("");
    return `<div class="card runboard" id="runboard"><h2>🏆 Run Scoreboard</h2>` +
      `<p class="rb-lead">Effort = more points. Here's how today's run adds up.</p>` +
      `<ul class="rb-list">${rows}</ul>` +
      `<p class="rb-total">Today's Run total: <b>${total}</b> / ${maxTotal} pts</p>` +
      `<p class="rule">🌟 120% clean · 💪 75% good try · 🎲 25% too many guesses</p></div>`;
  }

  const api = {
    TIERS, COOLDOWN_MS, CODE_TAGS, limits, tierFor, pointsFor, payload, codeFromHex,
    beginCooldown, releaseCooldown, stopCooldown, watchCooldown, cooldownLabel, coolHTML,
    tierResultHTML, rulesHTML, runBoardHTML,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Effort = api;
})(typeof window !== "undefined" ? window : globalThis);
