import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as C from '../js/calc.js';
import * as A from '../js/api.js';
import { demoSubjects, demoSchedule } from '../js/demo.js';

test('maxSkips / needToAttend match hand calculations', () => {
  assert.equal(C.maxSkips(18, 24), 0);      // exactly 75% -> none left
  assert.equal(C.maxSkips(79, 86), 19);
  assert.equal(C.maxSkips(37, 39), 10);
  assert.equal(C.needToAttend(22, 36), 20); // 42/56 = 75%
  assert.equal(C.needToAttend(18, 24), 0);
  assert.equal(C.maxSkips(10, 20), 0);      // below the line -> 0, never negative
});

test('overall of the real snapshot is 365/413 = 88.4%', () => {
  const o = C.overall(demoSubjects);
  assert.equal(o.A, 365); assert.equal(o.T, 413);
  assert.equal(o.p.toFixed(1), '88.4');
});

test('planStats: Constitution (18/24, 4 upcoming) allows exactly one skip', () => {
  const days = [{ key: '2026-12-01', classes: [0,1,2,3].map(() => ({ t: '09:00', id: demoSubjects[3].id })) }];
  let P = C.planStats(demoSubjects, days, new Set(['2026-12-01|0']));
  assert.equal(P.byId[demoSubjects[3].id].proj.toFixed(1), '75.0');
  assert.equal(P.verdict, 'RISKY');
  P = C.planStats(demoSubjects, days, new Set(['2026-12-01|0', '2026-12-01|1']));
  assert.equal(P.byId[demoSubjects[3].id].proj.toFixed(1), '71.4');
  assert.equal(P.verdict, 'NOT SAFE');
  assert.equal(P.byId[demoSubjects[3].id].needN, 4); // 20/28 -> 4 straight: 24/32 = 75%
});

test('needN really restores 75%', () => {
  const a = 20, t = 28; const n = C.needToAttend(a, t);
  assert.ok(100 * (a + n) >= 75 * (t + n));
  assert.ok(100 * (a + n - 1) < 75 * (t + n - 1));
});

test('missAlerts flags a subject that would drop under 75', () => {
  const coi = demoSubjects[3];
  const al = C.missAlerts(demoSubjects, [{ id: coi.id }, { id: coi.id }]);
  assert.equal(al.length, 1); assert.equal(al[0].kind, 'miss'); assert.equal(al[0].k, 1);
});

test('normalizeAttendance: attended = present + extra, zero-period components dropped', () => {
  const r = A.normalizeAttendance({
    fullName: 'X', registrationNumber: '1', attendanceCourseComponentInfoList: [
      { courseName: 'Cloud Foundations', courseCode: 'AI103E', courseId: 1, attendanceCourseComponentNameInfoList: [
        { courseComponentId: 5, componentName: 'BLENDED', numberOfPeriods: 24, numberOfPresent: 22, numberOfExtraAttendance: 2, presentPercentage: 100 },
        { courseComponentId: 6, componentName: 'LAB', numberOfPeriods: 0, numberOfPresent: 0, numberOfExtraAttendance: 0 } ] } ] });
  assert.equal(r.subjects.length, 1);
  assert.equal(r.subjects[0].attended, 24); assert.equal(r.subjects[0].total, 24);
});

test('normalizeSchedule: matches by course code + component, drops holidays and unknown courses', () => {
  const subs = [{ id: A.subjectKey('AI103E', 'BLENDED') }];
  const byDate = A.normalizeSchedule([
    { type: 'CLASS', start: '2026-12-02 10:50:00', courseCode: 'AI103E', courseCompName: 'BLENDED', lectureDate: '02/12/2026' },
    { type: 'CLASS', start: '2026-12-02 09:10:00', courseCode: 'AI103E', courseCompName: 'BLENDED', lectureDate: '02/12/2026' },
    { type: 'CLASS', start: '2026-12-02 11:40:00', courseCode: 'ZZ999', courseCompName: 'THEORY', lectureDate: '02/12/2026' },
    { type: 'CLASS', start: '2026-12-03 09:10:00', courseCode: 'AI103E', courseCompName: 'BLENDED', lectureDate: '03/12/2026' },
    { type: 'HOLIDAY', start: '2026-12-03 00:00:00', lectureDate: '03/12/2026' },
  ], subs);
  assert.deepEqual(byDate['2026-12-02'].map((c) => c.t), ['09:10', '10:50']);
  assert.equal(byDate['2026-12-03'], undefined);
});

test('authHeader never double-prefixes and strips quotes', () => {
  assert.equal(A.authHeader('"abc"'), 'GlobalEducation abc');
  assert.equal(A.authHeader('GlobalEducation abc'), 'GlobalEducation abc');
});

test('tokenExpiry reads exp from a JWT', () => {
  const p = Buffer.from(JSON.stringify({ exp: 2000000000 })).toString('base64url');
  assert.equal(A.tokenExpiry(`h.${p}.s`).getTime(), 2000000000 * 1000);
  assert.equal(A.tokenExpiry('not-a-jwt'), null);
});

test('fetchAttendance / fetchSchedule send the right URL + header and surface expiry', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push({ url, auth: opts.headers.Authorization }); return { ok: true, status: 200, json: async () => ({ data: { attendanceCourseComponentInfoList: [] } }) }; };
  await A.fetchAttendance('tok');
  assert.equal(calls[0].url, 'https://kiet.cybervidya.net/api/attendance/course/component/student');
  assert.equal(calls[0].auth, 'GlobalEducation tok');
  calls.length = 0; globalThis.fetch = async (url, o) => { calls.push(url); return { ok: true, status: 200, json: async () => ({ data: [] }) }; };
  await A.fetchSchedule('tok', [], 14, new Date(2026, 10, 30));
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('weekStartDate=2026-11-30') && calls[0].includes('weekEndDate=2026-12-06'));
  assert.ok(calls[1].includes('weekStartDate=2026-12-07') && calls[1].includes('weekEndDate=2026-12-13'));
  globalThis.fetch = async () => ({ ok: false, status: 401 });
  await assert.rejects(() => A.fetchAttendance('tok'), A.SessionExpired);
});

test('demoSchedule produces weekday classes only', () => {
  const s = demoSchedule(14, new Date(2026, 10, 30));
  assert.equal(Object.keys(s).length, 10);
  assert.equal(s['2026-11-30'].length, 6);
});

// ---------- login ----------
import { webcrypto } from 'node:crypto';
if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = webcrypto;

test('encryptField matches the CryptoJS reference output (AES-128-CBC, PKCS7, base64)', async () => {
  assert.equal(await A.encryptField('2025011014000'), 'vxQtaAcRnqBMiw8ulDqVxg==');
  assert.equal(await A.encryptField('p@ss Word!123'), 'NATxj7eqccUSC/81OW1HGQ==');
});

test('startLogin sends encrypted credentials, never the plain password', async () => {
  let sent;
  globalThis.fetch = async (url, o) => { sent = { url, body: JSON.parse(o.body), method: o.method }; return { ok: true, status: 200, json: async () => ({ data: { transactionId: 'tx1' } }) }; };
  const r = await A.startLogin('2025011014000', 'p@ss Word!123');
  assert.deepEqual(r, { transactionId: 'tx1' });
  assert.equal(sent.url, 'https://kiet.cybervidya.net/api/auth/encrypt/login');
  assert.equal(sent.method, 'POST');
  assert.equal(sent.body.userName, 'vxQtaAcRnqBMiw8ulDqVxg==');
  assert.equal(sent.body.password, 'NATxj7eqccUSC/81OW1HGQ==');
  assert.ok(!JSON.stringify(sent.body).includes('p@ss'));
  assert.equal(sent.body.device, 'WEB');
});

test('startLogin: direct token, bad password, network failure', async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: { token: 'T' } }) });
  assert.deepEqual(await A.startLogin('u', 'p'), { token: 'T' });
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ message: 'Invalid credentials' }) });
  await assert.rejects(() => A.startLogin('u', 'p'), (e) => e instanceof A.LoginError && e.kind === 'credentials' && e.message === 'Invalid credentials');
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => { throw new Error('no body'); } });
  await assert.rejects(() => A.startLogin('u', 'p'), (e) => e.message === 'Invalid username or password.');
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(() => A.startLogin('u', 'p'), (e) => e.kind === 'network');
  globalThis.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await assert.rejects(() => A.startLogin('u', 'p'), (e) => e.kind === 'other');
});

test('verifyOtp posts the transaction and returns the token', async () => {
  let sent;
  globalThis.fetch = async (url, o) => { sent = { url, body: JSON.parse(o.body) }; return { ok: true, status: 200, json: async () => ({ token: 'SESSION' }) }; };
  assert.equal(await A.verifyOtp(' 123456 ', 'tx1'), 'SESSION');
  assert.equal(sent.url, 'https://kiet.cybervidya.net/api/auth/verify/otp');
  assert.deepEqual(sent.body, { otp: '123456', transactionId: 'tx1', device: 'WEB', version: null });
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({}) });
  await assert.rejects(() => A.verifyOtp('0', 'tx1'), (e) => e.kind === 'otp' && e.message === 'Wrong or expired OTP.');
});
