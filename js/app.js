import { THRESHOLD, pct, maxSkips, needToAttend, statusClass, signed, overall, planStats, missAlerts } from './calc.js';
import { fetchAttendance, fetchSchedule, tokenExpiry, SessionExpired, dateKey, startLogin, verifyOtp, LoginError } from './api.js';
import { demoSubjects, demoStudent, demoSchedule } from './demo.js';

const WINDOW_DAYS = 14;
const $ = (id) => document.getElementById(id);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- small safe storage helpers ----------
const lsGet = (k, d) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const ssGet = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch {} };

// ---------- state ----------
const S = {
  mode: null,            // 'live' | 'demo' | null
  token: null,
  student: null, subjects: [], byDate: {},
  tab: 'dash', loading: false, error: '', note: '',
  skipped: new Set(), planType: 'Personal', planReason: '',
  selected: new Set(), pendingAttachment: null, openLetters: new Set(),
  lastSnapshot: null,
  login: { step: 'credentials', txn: null, user: '', busy: false, err: '' },
};
const subj = (id) => S.subjects.find((x) => x.id === id);
const todayKey = () => dateKey(new Date());

function upcomingDays(n) {
  const out = [], base = new Date(); base.setHours(0, 0, 0, 0);
  const now = new Date();
  for (let i = 0; i < n; i++) {
    const d = new Date(base); d.setDate(base.getDate() + i);
    const key = dateKey(d);
    let classes = S.byDate[key] || [];
    if (i === 0) { // today: only classes that haven't started yet — finished ones are (or will be) in your numbers already
      const nowT = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
      classes = classes.filter((c) => c.t > nowT);
    }
    if (classes.length) out.push({ date: d, key, classes });
  }
  return out;
}

// ---------- loading data ----------
async function loadLive() {
  S.loading = true; S.error = ''; render();
  try {
    const att = await fetchAttendance(S.token);
    S.student = att.student; S.subjects = att.subjects;
    try { S.byDate = await fetchSchedule(S.token, S.subjects, WINDOW_DAYS); S.note = ''; }
    catch (e) { S.byDate = {}; S.note = 'Attendance loaded, but the timetable could not be fetched — Today and Projection need it.'; }
    afterLoad();
  } catch (e) {
    if (e instanceof SessionExpired) { disconnect(); S.error = 'Your CyberVidya session expired. Connect again.'; }
    else S.error = 'Could not reach CyberVidya (' + (e.message || 'network error') + '). If you are not using the extension, the browser blocks this request — see the README.';
  }
  S.loading = false; render();
}
function loadDemo() {
  S.mode = 'demo'; S.token = null;
  S.student = demoStudent; S.subjects = demoSubjects.map((s) => ({ ...s })); S.byDate = demoSchedule(WINDOW_DAYS);
  afterLoad(); render();
}
function afterLoad() {
  S.skipped = new Set(); S.selected = new Set();
  $('regno').textContent = S.student.roll ? `${S.student.roll} · SEC ${S.student.section || ''}` : 'KIET';
  S.lastSnapshot = lsGet('kiet_snapshot_' + S.student.roll, null);
  lsSet('kiet_snapshot_' + S.student.roll, { date: todayKey(), subjects: S.subjects.map((s) => ({ id: s.id, name: s.name, short: s.short, attended: s.attended, total: s.total })) });
}
function connect(token, silent = false) {
  token = String(token || '').trim().replace(/^"|"$/g, '').replace(/^GlobalEducation\s+/i, '');
  if (!token) return;
  const exp = tokenExpiry(token);
  if (exp && exp.getTime() < Date.now()) { if (!silent) { S.error = 'That session has expired. Log in again.'; render(); } return; }
  S.mode = 'live'; S.token = token; ssSet('kiet_token', token);
  loadLive();
}
function disconnect() {
  S.mode = null; S.token = null; S.student = null; S.subjects = []; S.byDate = {}; ssSet('kiet_token', null);
  S.login = { step: 'credentials', txn: null, user: '', busy: false, err: '' };
  $('regno').textContent = 'KIET';
}

// ---------- extension bridge (token arrives by postMessage, never through the URL) ----------
window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== location.origin) return;
  const d = e.data;
  if (d && d.source === 'kiet-bridge' && d.type === 'hello') { if (!S.mode && !S.loading) render(); return; }
  if (d && d.source === 'kiet-bridge' && d.type === 'token' && typeof d.token === 'string' && S.mode !== 'demo') {
    if (S.mode || S.loading) return; // never override a login you just did
    connect(d.token, true);
  }
});
const extensionInstalled = () => !!document.getElementById('kiet-extension-installed');

// ---------- views ----------
function overallHtml() {
  const { A, T, p } = overall(S.subjects), ok = p >= THRESHOLD, cls = statusClass(p);
  const left = ok ? Math.floor((100 * A - THRESHOLD * T) / THRESHOLD) : 0;
  const need = ok ? 0 : Math.ceil((THRESHOLD * T - 100 * A) / (100 - THRESHOLD));
  const note = !ok ? `below target — attend the next ${need} classes in a row to reach ${THRESHOLD}%`
    : left === 0 ? `target met — you don't have any class left to skip`
    : `target met — you can still skip ${left} class${left === 1 ? '' : 'es'} overall`;
  return `<div class="sheet" style="border-radius:8px;">
    <div class="subject-top"><span class="ov-title">Overall attendance</span><span class="subject-meta">target ${THRESHOLD}% · ${ok ? 'met ✓' : 'not met'}</span></div>
    <div class="ov-bar"><div class="ov-fill bg-${cls}" style="width:${Math.min(p, 100)}%"></div><span class="ov-num">${p.toFixed(1)}%</span></div>
    <div class="subject-meta">${A}/${T} classes attended · ${note}</div></div>`;
}
function impactHtml(s) {
  const f = (n) => (Math.round((s.attended / (s.total + n)) * 1000) / 10).toFixed(1);
  const need = needToAttend(s.attended, s.total), m = maxSkips(s.attended, s.total);
  const status = need > 0 ? `<span class="danger">attend the next ${need} class${need > 1 ? 'es' : ''} in a row to get back to ${THRESHOLD}%</span>`
    : m === 0 ? `<span class="warn">you don't have any class left to skip</span>`
    : `<span class="safe">you can still skip ${m} more and stay at ${THRESHOLD}%+</span>`;
  return `<div class="impact"><div>if you skip: 1 class → <b>${f(1)}%</b> · 2 classes → <b>${f(2)}%</b></div><div>${status}</div></div>`;
}
function todaysClasses() { return upcomingDays(1).filter((d) => d.key === todayKey()).flatMap((d) => d.classes); }
function alertText(a) {
  if (a.kind === 'below') return `${esc(a.name)} is already at ${a.now.toFixed(1)}% — every missed class makes it worse.`;
  return `Missing ${a.k} ${esc(a.name)} class${a.k > 1 ? 'es' : ''} today drops you from ${a.now.toFixed(1)}% to ${a.after.toFixed(1)}%.`;
}
function briefingHtml() {
  if (lsGet('kiet_last_briefing', null) === todayKey()) return '';
  const classes = todaysClasses(); if (!classes.length) return '';
  const base = S.lastSnapshot ? S.lastSnapshot.subjects : S.subjects;
  const alerts = missAlerts(base, classes);
  const body = alerts.length ? alerts.map((a) => `<div style="margin-top:4px;">${alertText(a)}</div>`).join('')
    : `<div style="margin-top:4px;">All clear — none of today's classes put you under ${THRESHOLD}% if you miss one or two.</div>`;
  return `<div class="briefing ${alerts.length ? 'alert' : 'ok'}"><div class="b-head"><strong>Today's briefing</strong><button class="ghost" onclick="K.dismissBriefing()">got it</button></div>
    <div class="b-sub">based on your last login${S.lastSnapshot ? ' (' + esc(S.lastSnapshot.date) + ')' : ''}</div>${body}</div>`;
}
function dashHtml() {
  const low = S.subjects.filter((s) => pct(s) < THRESHOLD + 5);
  let h = overallHtml() + briefingHtml();
  if (low.length) h += `<div class="banner">${low.length} subject${low.length > 1 ? 's are' : ' is'} close to or below ${THRESHOLD}%: ${low.map((s) => esc(s.name)).join(', ')}.</div>`;
  h += '<div class="sheet" style="border-radius:8px;">';
  S.subjects.forEach((s) => {
    const p = pct(s), cls = statusClass(p);
    h += `<div class="subject-row"><div class="subject-top"><span class="subject-name">${esc(s.name)} <span class="subject-meta">${esc(s.comp || '')}</span></span><span class="leader"></span><span class="pct ${cls}">${p.toFixed(1)}%</span></div>
      <div class="subject-meta">${s.attended}/${s.total} attended</div>${impactHtml(s)}
      <div class="bar"><div class="bar-fill bg-${cls}" style="width:${Math.min(p, 100)}%"></div></div></div>`;
  });
  h += '</div><div class="sheet" style="border-radius:8px;"><div class="subject-meta" style="margin-bottom:6px;">exam eligibility · min 75% required</div>';
  S.subjects.forEach((s) => { const ok = pct(s) >= THRESHOLD; h += `<div class="elig"><span>${esc(s.name)}</span><span class="${ok ? 'safe' : 'danger'}">${ok ? 'eligible' : 'not eligible'}</span></div>`; });
  return h + '</div>';
}
function todayHtml() {
  const classes = todaysClasses();
  if (!classes.length) return '<div class="sheet" style="border-radius:8px;"><div class="empty">no more classes today</div></div>';
  const alerts = missAlerts(S.subjects, classes);
  let h = '<div class="sheet" style="border-radius:8px;">';
  classes.forEach((c) => {
    const s = subj(c.id), p = pct(s), a = alerts.find((x) => x.id === c.id);
    h += `<div class="next-class"><div class="when">${esc(c.t)}</div>
      <div class="subject-top"><span class="subject-name">${esc(s.name)}</span><span class="pct ${statusClass(p)}">${p.toFixed(1)}%</span></div>
      ${a ? `<div class="hint ${a.kind === 'below' ? 'danger' : 'warn'}">${alertText(a)}</div>` : ''}${impactHtml(s)}</div>`;
  });
  return h + '</div>';
}

// --- leaves ---
const subjName = (id) => (subj(id) ? subj(id).name : '');
function leavesHtml() {
  const list = lsGet('kiet_leaves', []);
  let h = `<div class="sheet" style="border-radius:8px;"><label>leave type</label>
    <select id="lv-type"><option>Medical</option><option>Family</option><option>Event / Competition</option><option>Personal</option></select>
    <div class="row2"><div><label>from</label><input id="lv-from" type="date"></div><div><label>to</label><input id="lv-to" type="date"></div></div>
    <label>reason</label><textarea id="lv-reason" rows="2" placeholder="short note for your own record"></textarea>
    <label>subjects affected</label><div class="chips" id="lv-chips">
      <span class="chip ${S.selected.size === S.subjects.length && S.subjects.length ? 'on' : ''}" onclick="K.toggleAllChip()">whole day</span>
      ${S.subjects.map((s) => `<span class="chip ${S.selected.has(s.id) ? 'on' : ''}" onclick="K.toggleChip('${esc(s.id)}')">${esc(s.short)}</span>`).join('')}</div>
    <div class="hint">${[...S.selected].map((id) => { const s = subj(id); return s ? `${esc(s.short)}: ${pct(s).toFixed(1)}% → ${(s.attended / (s.total + 1) * 100).toFixed(1)}%` : ''; }).join(' · ')}</div>
    <label>attach proof (optional, kept only in this browser)</label><input id="lv-file" type="file" accept="image/*,.pdf" onchange="K.handleFile(event)">
    <button class="primary" onclick="K.addLeave()">log leave</button></div><div class="sheet" style="border-radius:8px;">`;
  if (!list.length) h += '<div class="empty">no leaves logged yet</div>';
  else list.slice().reverse().forEach((l, idx) => {
    const i = list.length - 1 - idx, range = l.to && l.to !== l.from ? `${esc(l.from)} → ${esc(l.to)}` : esc(l.from);
    const lbl = l.wholeDay ? 'Whole day' : (l.subjects || []).map((id) => esc(subjName(id))).filter(Boolean).join(', ') || '—';
    h += `<div class="leave-item"><div style="display:flex;justify-content:space-between;"><strong>${esc(l.type)}</strong><span class="status status-${esc(l.status)}">${esc(l.status)}</span></div>
      <div class="subject-meta">${range}</div><div class="tags">${lbl}</div><div style="font-size:0.85rem;margin-top:5px;">${esc(l.reason)}</div>
      ${l.attachment ? `<img class="thumb" src="${esc(l.attachment)}" alt="proof">` : ''}
      <div style="margin-top:7px;display:flex;gap:8px;align-items:center;">
        <select onchange="K.setStatus(${i}, this.value)" style="width:auto;padding:4px 8px;font-size:0.76rem;">${['pending', 'approved', 'rejected'].map((v) => `<option ${l.status === v ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="ghost" onclick="K.toggleLetter(${i})">generate letter</button><button class="ghost" onclick="K.deleteLeave(${i})">delete</button></div>
      ${S.openLetters.has(i) ? letterHtml(l, i) : ''}</div>`;
  });
  return h + '</div>';
}
function letterText(l) {
  const st = S.student || {}, range = l.to !== l.from ? `${l.from} to ${l.to}` : l.from;
  return `To,\nThe Class Coordinator${st.section ? ', Section ' + st.section : ''}\nKIET Group of Institutions\n\nSubject: Application for ${l.type} Leave\n\nRespected Sir/Madam,\n\nI, ${st.name || '[your name]'} (Roll No. ${st.roll || '[roll no.]'}), am writing to request leave on ${range} due to ${l.reason || '[reason]'}. I kindly request you to grant me leave for the above period and consider my absence during this time.\n\nI will make sure to catch up on any missed coursework and cover the syllabus on my own.\n\nThank you for your consideration.\n\nSincerely,\n${st.name || '[your name]'}`;
}
const letterHtml = (l, i) => `<pre class="letter" id="letter-${i}">${esc(letterText(l))}</pre><button class="ghost" onclick="K.copyLetter(${i})">copy text</button>`;

// --- projection ---
function projectionHtml() {
  const days = upcomingDays(WINDOW_DAYS);
  if (!days.length) return '<div class="sheet" style="border-radius:8px;"><div class="empty">no upcoming classes found in the timetable</div></div>';
  const P = planStats(S.subjects, days, S.skipped), oCls = statusClass(P.oProj);
  const touched = P.rows.filter((r) => r.k > 0);
  const line = (r) => {
    const tail = r.below ? `<span class="danger">attend the next ${r.needN} in a row to reach ${THRESHOLD}%</span>`
      : r.leftAfter <= 0 ? `<span class="warn">you don't have any class left to skip</span>`
      : `<span class="safe">${r.leftAfter} more skip${r.leftAfter === 1 ? '' : 's'} possible after this</span>`;
    return `<div class="pstrip-sub"><div class="subject-top"><span class="subject-name">${esc(r.s.name)}</span><span class="leader"></span><span class="subject-meta">${pct(r.s).toFixed(1)}% →</span><span class="pct ${statusClass(r.proj)}">${r.proj.toFixed(1)}%</span></div>
      <div class="subject-meta">skipping ${r.k} of ${r.H} · ${tail}</div></div>`;
  };
  let h = `<div class="pstrip"><div class="pstrip-main"><div><div class="subject-meta">overall</div><div><span class="subject-meta">${P.oNow.toFixed(1)}% →</span>
    <span class="pct ${oCls}" style="font-size:1.35rem">${P.oProj.toFixed(1)}%</span> <span class="subject-meta">(${signed(P.oProj - P.oNow)})</span></div></div>
    <div class="verdict v-${P.vcls}">${P.verdict}</div></div>
    <div class="subject-meta" style="margin-top:6px;">${esc(P.msg)}</div>
    <div class="subject-meta">skipping ${P.totalSkip} of ${P.totalHeld} classes in the next ${WINDOW_DAYS} days</div>
    ${touched.length ? `<div class="pstrip-list">${touched.map(line).join('')}</div>` : ''}</div>`;
  h += `<div class="sheet" style="border-radius:8px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
    <div class="hint" style="margin:0;">tap a class to skip it. unmarked classes count as attended. each slot is one class.</div><button class="ghost" onclick="K.resetProj()">reset</button></div>`;
  days.forEach((d) => {
    const n = d.classes.length, sk = d.classes.filter((c, i) => S.skipped.has(d.key + '|' + i)).length;
    const label = d.date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    h += `<div class="proj-day"><div class="proj-head"><span><span class="subject-name">${label}</span> <span class="subject-meta">${n - sk}/${n} attending</span></span>
      <button class="ghost" onclick="K.skipDay('${d.key}', ${n}, ${sk !== n})">${sk === n ? 'attend day' : 'skip day'}</button></div><div class="chips">
      ${d.classes.map((c, i) => { const k = d.key + '|' + i, on = S.skipped.has(k), r = P.byId[c.id];
        const cls = on ? (r.k > Math.max(r.budget, 0) || r.below ? 'skip-bad' : 'skip-ok') : '';
        return `<span class="chip ${cls}" title="${esc(subjName(c.id))}" onclick="K.toggleSkip('${k}')">${esc(c.t)} · ${esc(subj(c.id).short)}</span>`; }).join('')}</div></div>`;
  });
  h += '</div>';
  if (P.totalSkip > 0) {
    const ds = [], ids = new Set();
    days.forEach((d) => d.classes.forEach((c, i) => { if (S.skipped.has(d.key + '|' + i)) { ds.push(d.key); ids.add(c.id); } }));
    ds.sort();
    h += `<div class="sheet" style="border-radius:8px;"><div class="subject-name">Turn this plan into a leave</div>
      <div class="subject-meta">${esc(ds[0])}${ds[0] !== ds[ds.length - 1] ? ' → ' + esc(ds[ds.length - 1]) : ''} · ${[...ids].map((id) => esc(subj(id).short)).join(', ')}</div>
      <label>leave type</label><select onchange="K.setPlanType(this.value)">${['Medical', 'Family', 'Event / Competition', 'Personal'].map((t) => `<option ${t === S.planType ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label>reason</label><textarea rows="2" oninput="K.setPlanReason(this.value)" placeholder="short note for your record and the letter">${esc(S.planReason)}</textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="primary" onclick="K.planToLeave(false)">log leave</button><button class="primary" onclick="K.planToLeave(true)">log + write letter</button></div></div>`;
  }
  return h;
}

// --- planner ---
function plannerHtml() {
  let h = `<div class="sheet" style="border-radius:8px;"><p class="hint" style="margin-top:0;">for each subject: how many more classes you can miss, one after another, before it falls under ${THRESHOLD}%. it uses your current attended/total numbers, not dates. to plan specific days, use the projection tab.</p>`;
  S.subjects.forEach((s) => {
    const k = maxSkips(s.attended, s.total), need = needToAttend(s.attended, s.total);
    const cls = need > 0 ? 'danger' : k === 0 ? 'danger' : k <= 2 ? 'warn' : 'safe';
    const sub = need > 0 ? `already below ${THRESHOLD}% — attend the next ${need} in a row to recover` : k === 0 ? `you don't have any class left to skip` : `you can miss ${k} more class${k === 1 ? '' : 'es'}`;
    h += `<div class="subject-row"><div class="subject-top"><span class="subject-name">${esc(s.name)}</span><span class="leader"></span><span class="pct ${cls}">${need > 0 ? 'below' : k === 0 ? 'none left' : k + ' left'}</span></div>
      <div class="subject-meta">now ${pct(s).toFixed(1)}% (${s.attended}/${s.total}) · ${sub}</div></div>`;
  });
  return h + '</div>';
}

// --- login screen ---
function loginHtml() {
  const L = S.login, ext = extensionInstalled();
  const notice = !ext ? `<div class="hint" style="margin-top:12px;">Browser extension not detected — logging in needs it (see README). <a href="#" onclick="location.reload();return false;">recheck</a></div>` : '';
  const err = (S.error || L.err) ? `<div class="err" style="margin:0 0 12px;">${esc(L.err || S.error)}</div>` : '';
  const form = L.step === 'otp' ? `
    <p class="hint" style="margin:0 0 6px;">CyberVidya sent you an OTP. Enter it below.</p>
    <form onsubmit="K.otp(event)">
      <label>OTP</label><input id="otp" inputmode="numeric" autocomplete="one-time-code" autofocus ${L.busy ? 'disabled' : ''}>
      <button class="primary" type="submit" ${L.busy ? 'disabled' : ''}>${L.busy ? 'verifying…' : 'verify'}</button>
      <button class="ghost" type="button" style="margin-left:8px;" onclick="K.backToLogin()" ${L.busy ? 'disabled' : ''}>back</button>
    </form>` : `
    <form onsubmit="K.login(event)">
      <label>CyberVidya username (roll number or email)</label>
      <input id="u" value="${esc(L.user)}" autocomplete="username" autocapitalize="off" spellcheck="false" ${L.busy ? 'disabled' : ''}>
      <label>password</label>
      <input id="p" type="password" autocomplete="current-password" ${L.busy ? 'disabled' : ''}>
      <button class="primary" type="submit" ${L.busy ? 'disabled' : ''}>${L.busy ? 'logging in…' : 'log in'}</button>
    </form>`;
  return `<div class="connect"><h2>Log in</h2>
    <p class="hint" style="margin:0 0 14px;">Use your normal CyberVidya login. Your password goes from this page straight to CyberVidya — it isn't sent to any server of ours (there isn't one), and it isn't stored.</p>
    ${err}<div class="opt">${form}${notice}</div></div>`;
}

// ---------- render ----------
const TABS = [['dash', 'dashboard'], ['today', 'today'], ['leaves', 'leaves'], ['proj', 'projection'], ['planner', 'planner']];
function render() {
  const app = $('app');
  if (S.loading) { app.innerHTML = '<div class="connect"><div class="empty">loading your attendance…</div></div>'; return; }
  if (!S.mode) { app.innerHTML = loginHtml(); return; }
  const exp = S.token ? tokenExpiry(S.token) : null;
  const mins = exp ? Math.round((exp.getTime() - Date.now()) / 60000) : null;
  const who = `<div class="who"><div><strong>${esc(S.student.name || 'Student')}</strong> <span class="badge">${S.mode === 'demo' ? 'demo data' : 'live'}</span>
    ${mins != null ? `<span class="badge">session ${mins > 0 ? mins + ' min left' : 'expired'}</span>` : ''}</div>
    <div style="display:flex;gap:6px;">${S.mode === 'live' ? '<button class="ghost" onclick="K.refresh()">refresh</button>' : ''}<button class="ghost" onclick="K.logout()">${S.mode === 'demo' ? 'exit demo' : 'log out'}</button></div></div>
    ${S.note ? `<div class="banner">${esc(S.note)}</div>` : ''}${S.error ? `<div class="err">${esc(S.error)}</div>` : ''}`;
  const views = { dash: dashHtml, today: todayHtml, leaves: leavesHtml, proj: projectionHtml, planner: plannerHtml };
  app.innerHTML = who + `<nav id="tabs">${TABS.map(([k, l]) => `<button class="${S.tab === k ? 'active' : ''}" onclick="K.tab('${k}')">${l}</button>`).join('')}</nav>` + views[S.tab]();
}

// ---------- actions (exposed for inline handlers) ----------
const K = window.K = {
  tab(t) { S.tab = t; render(); },
  demo: loadDemo,
  async login(e) {
    e.preventDefault();
    const user = $('u').value.trim(), pass = $('p').value;
    S.login.user = user; S.error = '';
    if (!user || !pass) { S.login.err = 'Enter your username and password.'; render(); return; }
    S.login.busy = true; S.login.err = ''; render();
    try {
      const r = await startLogin(user, pass);
      S.login.busy = false;
      if (r.token) { connect(r.token); return; }
      S.login.step = 'otp'; S.login.txn = r.transactionId; render();
      const o = $('otp'); if (o) o.focus();
    } catch (err) {
      S.login.busy = false; S.login.err = err instanceof LoginError ? err.message : 'Something went wrong. Try again.'; render();
    }
  },
  async otp(e) {
    e.preventDefault();
    const code = $('otp').value.trim();
    if (!code) { S.login.err = 'Enter the OTP.'; render(); return; }
    S.login.busy = true; S.login.err = ''; render();
    try {
      const token = await verifyOtp(code, S.login.txn);
      S.login.busy = false; connect(token);
    } catch (err) {
      S.login.busy = false; S.login.err = err instanceof LoginError ? err.message : 'Something went wrong. Try again.'; render();
    }
  },
  backToLogin() { S.login.step = 'credentials'; S.login.txn = null; S.login.err = ''; render(); },
  refresh() { if (S.mode === 'live') loadLive(); },
  logout() { disconnect(); S.error = ''; render(); },
  dismissBriefing() { lsSet('kiet_last_briefing', todayKey()); render(); },
  toggleSkip(k) { S.skipped.has(k) ? S.skipped.delete(k) : S.skipped.add(k); render(); },
  skipDay(dk, n, on) { for (let i = 0; i < n; i++) { const k = dk + '|' + i; on ? S.skipped.add(k) : S.skipped.delete(k); } render(); },
  resetProj() { S.skipped = new Set(); render(); },
  setPlanType(v) { S.planType = v; }, setPlanReason(v) { S.planReason = v; },
  planToLeave(withLetter) {
    const days = upcomingDays(WINDOW_DAYS), dates = [], ids = new Set();
    days.forEach((d) => d.classes.forEach((c, i) => { if (S.skipped.has(d.key + '|' + i)) { dates.push(d.key); ids.add(c.id); } }));
    if (!dates.length) return; dates.sort();
    const list = lsGet('kiet_leaves', []);
    list.push({ type: S.planType, from: dates[0], to: dates[dates.length - 1], reason: S.planReason.trim(), subjects: [...ids], wholeDay: false, status: 'pending', attachment: null });
    lsSet('kiet_leaves', list); S.skipped = new Set(); S.planReason = ''; S.tab = 'leaves';
    if (withLetter) S.openLetters.add(list.length - 1);
    render();
  },
  toggleChip(id) { S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id); render(); },
  toggleAllChip() { S.selected = S.selected.size === S.subjects.length ? new Set() : new Set(S.subjects.map((s) => s.id)); render(); },
  handleFile(e) {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 1024 * 1024) { alert('keep attachments under 1MB'); e.target.value = ''; return; }
    const r = new FileReader(); r.onload = () => { S.pendingAttachment = r.result; }; r.readAsDataURL(f);
  },
  addLeave() {
    const from = $('lv-from').value; if (!from) { alert('add at least a "from" date'); return; }
    const list = lsGet('kiet_leaves', []);
    list.push({ type: $('lv-type').value, from, to: $('lv-to').value || from, reason: $('lv-reason').value.trim(), subjects: [...S.selected],
      wholeDay: S.subjects.length > 0 && S.selected.size === S.subjects.length, status: 'pending', attachment: S.pendingAttachment });
    lsSet('kiet_leaves', list); S.selected = new Set(); S.pendingAttachment = null; render();
  },
  setStatus(i, v) { const l = lsGet('kiet_leaves', []); if (l[i]) { l[i].status = v; lsSet('kiet_leaves', l); render(); } },
  deleteLeave(i) { const l = lsGet('kiet_leaves', []); l.splice(i, 1); lsSet('kiet_leaves', l); S.openLetters = new Set(); render(); },
  toggleLetter(i) { S.openLetters.has(i) ? S.openLetters.delete(i) : S.openLetters.add(i); render(); },
  copyLetter(i) { const el = $('letter-' + i); if (el && navigator.clipboard) navigator.clipboard.writeText(el.innerText); },
};

// ---------- boot ----------
const saved = ssGet('kiet_token');
if (saved && !(tokenExpiry(saved) && tokenExpiry(saved).getTime() < Date.now())) connect(saved); else render();
