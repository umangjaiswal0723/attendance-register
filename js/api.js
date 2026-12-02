// CyberVidya API layer. Endpoints/field names were captured from a real session's DevTools.
export const BASE_URL = 'https://kiet.cybervidya.net';

export class SessionExpired extends Error {}

const norm = (x) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const subjectKey = (courseCode, compName) => norm(courseCode) + '|' + norm(compName);

export function authHeader(token) {
  const clean = String(token || '').replace(/^"|"$/g, '').trim().replace(/^(GlobalEducation\s*)+/i, '');
  return 'GlobalEducation ' + clean;
}

export function tokenExpiry(token) {
  try {
    const part = String(token).split('.')[1];
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
    return typeof json.exp === 'number' ? new Date(json.exp * 1000) : null;
  } catch { return null; }
}

const STOP = new Set(['of', 'and', 'with', 'the', 'in', 'to']);
function makeShort(name) {
  if (name.length <= 16) return name;
  const initials = name.split(/\s+/).filter((w) => !STOP.has(w.toLowerCase())).map((w) => w[0].toUpperCase()).join('');
  return initials.length >= 2 ? initials : name.slice(0, 14);
}

/** raw `data` of /api/attendance/course/component/student -> { student, subjects[] } */
export function normalizeAttendance(data) {
  const subjects = [];
  for (const course of data?.attendanceCourseComponentInfoList ?? []) {
    for (const comp of course.attendanceCourseComponentNameInfoList ?? []) {
      const total = Number(comp.numberOfPeriods) || 0;
      if (total <= 0) continue; // nothing held yet — nothing to calculate
      const attended = (Number(comp.numberOfPresent) || 0) + (Number(comp.numberOfExtraAttendance) || 0);
      subjects.push({
        id: subjectKey(course.courseCode, comp.componentName),
        name: course.courseName, comp: comp.componentName, code: course.courseCode,
        attended, total,
      });
    }
  }
  // short labels, kept unique
  const seen = new Map();
  subjects.forEach((s) => {
    let sh = makeShort(s.name);
    if (seen.has(sh)) sh = `${sh} (${String(s.comp).slice(0, 3)})`;
    seen.set(sh, true); s.short = sh;
  });
  return {
    student: {
      name: data?.fullName ?? '', roll: data?.registrationNumber ?? '', section: data?.sectionName ?? '',
      branch: data?.branchShortName ?? '', degree: data?.degreeName ?? '', semester: data?.semesterName ?? '',
    },
    subjects,
  };
}

const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export { dateKey };

function entryDate(e) {
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(e.start || '') || /(\d{4})-(\d{2})-(\d{2})/.exec(e.lectureDate || '');
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(e.lectureDate || '');
  return dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : null;
}
function entryTime(e) {
  const m = /(\d{1,2}):(\d{2})/.exec((e.start || '').split(' ').pop() || '');
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

/** schedule entries -> { 'YYYY-MM-DD': [{t, id}] }  (holidays produce no classes; unknown courses are skipped) */
export function normalizeSchedule(entries, subjects) {
  const known = new Set(subjects.map((s) => s.id));
  const byDate = {}, holidays = new Set();
  for (const e of entries ?? []) {
    const d = entryDate(e); if (!d) continue;
    if (e.type === 'HOLIDAY') { holidays.add(d); continue; }
    if (e.type !== 'CLASS') continue;
    const id = subjectKey(e.courseCode, e.courseCompName), t = entryTime(e);
    if (!t || !known.has(id)) continue;
    (byDate[d] ||= []).push({ t, id });
  }
  holidays.forEach((d) => { delete byDate[d]; });
  Object.values(byDate).forEach((list) => list.sort((a, b) => a.t.localeCompare(b.t)));
  return byDate;
}

async function get(url, token) {
  const res = await fetch(url, { headers: { Authorization: authHeader(token) } });
  if (res.status === 401 || res.status === 403) throw new SessionExpired('Session expired. Connect again.');
  if (!res.ok) throw new Error(`CyberVidya returned ${res.status}`);
  return res.json();
}

export async function fetchAttendance(token) {
  const json = await get(`${BASE_URL}/api/attendance/course/component/student`, token);
  return normalizeAttendance(json.data);
}

/** next `days` days of timetable, fetched a week at a time */
export async function fetchSchedule(token, subjects, days = 14, from = new Date()) {
  const entries = [];
  for (let off = 0; off < days; off += 7) {
    const a = new Date(from); a.setDate(a.getDate() + off);
    const b = new Date(from); b.setDate(b.getDate() + Math.min(off + 6, days - 1));
    const json = await get(`${BASE_URL}/api/student/schedule/class?weekStartDate=${dateKey(a)}&weekEndDate=${dateKey(b)}`, token);
    entries.push(...(json.data ?? []));
  }
  return normalizeSchedule(entries, subjects);
}

// ---------- login ----------
// CyberVidya's web client AES-encrypts the username and password before sending them. The key/IV are constants in
// CyberVidya's own public web app (not a secret of ours); we have to use the same ones for the server to accept the login.
const LOGIN_KEY_B64 = 'NPdLWA5w7yFQhPeUuKmO/A==';
const LOGIN_IV_B64 = 'bV5V6nK4phvQG9ZhkAjugQ==';
const b64ToBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesToB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

export async function encryptField(text) {
  const key = await crypto.subtle.importKey('raw', b64ToBytes(LOGIN_KEY_B64), 'AES-CBC', false, ['encrypt']);
  const out = await crypto.subtle.encrypt({ name: 'AES-CBC', iv: b64ToBytes(LOGIN_IV_B64) }, key, new TextEncoder().encode(text));
  return bytesToB64(out);
}

export class LoginError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; } // kind: 'credentials' | 'otp' | 'network' | 'other'
}

async function post(path, body, badInputMsg, kind) {
  let res;
  try {
    res = await fetch(BASE_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new LoginError('Could not reach CyberVidya. Make sure the browser extension is installed and enabled.', 'network');
  }
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const serverMsg = json && (json.message || json.error || (json.data && json.data.message));
    if (res.status === 400 || res.status === 401) throw new LoginError(typeof serverMsg === 'string' && serverMsg ? serverMsg : badInputMsg, kind);
    if (res.status === 403) throw new LoginError('Access forbidden. Check your details and try again.', kind);
    throw new LoginError("CyberVidya's login service isn't responding right now. Try again in a moment.", 'other');
  }
  return json || {};
}
const pickToken = (j) => j.token || (j.data && j.data.token) || null;

/** Step 1. Resolves { token } if CyberVidya logs you straight in, or { transactionId } when it sends an OTP. */
export async function startLogin(userName, password) {
  const json = await post('/api/auth/encrypt/login', {
    userName: await encryptField(userName), password: await encryptField(password),
    device: 'WEB', version: null, reCaptchaToken: null,
  }, 'Invalid username or password.', 'credentials');
  const token = pickToken(json);
  if (token) return { token };
  const transactionId = json.data && json.data.transactionId;
  if (!transactionId) throw new LoginError("CyberVidya didn't start an OTP. Try again in a moment.", 'other');
  return { transactionId };
}

/** Step 2. Resolves the session token. */
export async function verifyOtp(otp, transactionId) {
  const json = await post('/api/auth/verify/otp', { otp: String(otp).trim(), transactionId, device: 'WEB', version: null },
    'Wrong or expired OTP.', 'otp');
  const token = pickToken(json);
  if (!token) throw new LoginError("CyberVidya didn't return a session. Try logging in again.", 'other');
  return token;
}
