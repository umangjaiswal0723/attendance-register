// Pure attendance maths — no DOM, no network. Everything here is unit-tested.
export const THRESHOLD = 75;

export const pct = (s) => (s.attended / s.total) * 100;
export const maxSkips = (a, t, th = THRESHOLD) => Math.max(0, Math.floor((100 * a - th * t) / th));
export const needToAttend = (a, t, th = THRESHOLD) =>
  100 * a >= th * t ? 0 : Math.ceil((th * t - 100 * a) / (100 - th));
export const statusClass = (p) => (p >= THRESHOLD + 5 ? 'safe' : p >= THRESHOLD ? 'warn' : 'danger');
export const signed = (x) => { const r = Math.round(x * 10) / 10; return (r > 0 ? '+' : '') + r.toFixed(1); };

export function overall(subjects) {
  const A = subjects.reduce((x, s) => x + s.attended, 0);
  const T = subjects.reduce((x, s) => x + s.total, 0);
  return { A, T, p: T ? (A / T) * 100 : 0 };
}

/**
 * days: [{ key:'YYYY-MM-DD', classes:[{t, id}] }]   skipped: Set of "key|index"
 * Unmarked classes are assumed attended.
 */
export function planStats(subjects, days, skipped, th = THRESHOLD) {
  const per = {};
  subjects.forEach((s) => { per[s.id] = { H: 0, k: 0 }; });
  days.forEach((d) => d.classes.forEach((c, i) => {
    const p = per[c.id]; if (!p) return;
    p.H++; if (skipped.has(d.key + '|' + i)) p.k++;
  }));
  const rows = subjects.map((s) => {
    const { H, k } = per[s.id];
    const a1 = s.attended + H - k, t1 = s.total + H;
    const budget = Math.floor((100 * s.attended + (100 - th) * H - th * s.total) / 100);
    const below = 100 * a1 < th * t1;
    return {
      s, H, k, a1, t1, budget, proj: (a1 / t1) * 100, below,
      leftAfter: below ? -1 : Math.floor((100 * a1 - th * t1) / th),
      needN: below ? Math.ceil((th * t1 - 100 * a1) / (100 - th)) : 0,
    };
  });
  const now = overall(subjects);
  const A = rows.reduce((x, r) => x + r.a1, 0), T = rows.reduce((x, r) => x + r.t1, 0);
  const totalHeld = rows.reduce((x, r) => x + r.H, 0), totalSkip = rows.reduce((x, r) => x + r.k, 0);
  const oProj = (A / T) * 100;

  const bad = rows.filter((r) => r.below);
  const newBad = bad.filter((r) => pct(r.s) >= th);
  const tight = rows.filter((r) => r.k > 0 && !r.below && r.leftAfter <= 0);
  let verdict, vcls, msg;
  if (totalSkip === 0) {
    verdict = 'NO PLAN'; vcls = 'neutral';
    msg = `attending every class takes you to ${oProj.toFixed(1)}% · tap classes below to plan skips`;
  } else if (oProj < th || bad.length) {
    verdict = 'NOT SAFE'; vcls = 'danger';
    msg = newBad.length ? newBad.map((r) => `${r.s.short} falls to ${r.proj.toFixed(1)}%`).join(' · ')
      : oProj < th ? `overall drops to ${oProj.toFixed(1)}%`
      : `${bad.map((r) => r.s.short).join(', ')} already below ${th}%`;
  } else if (tight.length || oProj < th + 2) {
    verdict = 'RISKY'; vcls = 'warn';
    msg = tight.length ? `${tight.map((r) => r.s.short).join(', ')}: no class left to skip after this` : `overall is within 2 points of ${th}%`;
  } else {
    verdict = 'SAFE'; vcls = 'safe'; msg = `overall and every subject stay above ${th}%`;
  }
  return { rows, byId: Object.fromEntries(rows.map((r) => [r.s.id, r])), oNow: now.p, oProj, totalHeld, totalSkip, verdict, vcls, msg };
}

/** Subjects with class today that are already below the line, or would drop below by missing 1–2 of today's classes. */
export function missAlerts(subjects, todaysClasses, th = THRESHOLD) {
  const counts = {};
  todaysClasses.forEach((c) => { counts[c.id] = (counts[c.id] || 0) + 1; });
  const out = [];
  Object.keys(counts).forEach((id) => {
    const s = subjects.find((x) => x.id === id);
    if (!s || !s.total) return;
    const now = pct(s);
    if (now < th) { out.push({ id, name: s.name, kind: 'below', now }); return; }
    const n = Math.min(counts[id], 2);
    for (let k = 1; k <= n; k++) {
      const after = (s.attended / (s.total + k)) * 100;
      if (after < th) { out.push({ id, name: s.name, kind: 'miss', k, now, after }); break; }
    }
  });
  return out;
}
