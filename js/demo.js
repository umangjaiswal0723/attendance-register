// Demo data: a snapshot of a real KIET timetable and attendance. Used for "Try demo" only.
import { subjectKey } from './api.js';
const raw = [
  ['CS302B','BLENDED','Advance Data Structure','ADS',79,86],
  ['HS110L','THEORY','Aptitude-1','Aptitude-1',12,14],
  ['AI103E','BLENDED','Cloud Foundations','Cloud Foundations',53,57],
  ['HS109L','THEORY','Constitution of India','COI',18,24],
  ['IT209B','BLENDED','Cyber Security Techniques and Tools','CSTT',52,60],
  ['IT301L','THEORY','Database Systems','Database Systems',37,39],
  ['IT301P','PRACTICAL','Database Systems Lab','DB Systems Lab',14,18],
  ['CS336B','BLENDED','Object Oriented Programming with Java','OOPJ',50,59],
  ['MA105L','THEORY','Probability and Statistics','Prob & Stats',35,39],
  ['IT105P','PROJECT','Social Internship Assessment','SIA',3,4],
  ['HS111L','THEORY','Soft Skills Essential-1','Soft Skills',12,13],
];
export const demoSubjects = raw.map(([code, comp, name, short, attended, total]) =>
  ({ id: subjectKey(code, comp), code, comp, name, short, attended, total }));
const idOf = (c) => demoSubjects.find((s) => s.code === c).id;
const W = { // weekday -> [time, courseCode]
  1: [['09:10','CS336B'],['10:00','CS336B'],['10:50','IT301L'],['11:40','CS302B'],['12:30','MA105L'],['14:20','HS109L']],
  2: [['09:10','CS302B'],['10:00','IT209B'],['10:50','IT209B'],['11:40','CS302B'],['12:30','CS302B'],['14:20','CS336B']],
  3: [['09:10','CS302B'],['10:00','CS302B'],['10:50','AI103E'],['11:40','AI103E'],['12:30','IT301L'],['14:20','HS111L'],['15:10','AI103E']],
  4: [['09:10','CS302B'],['10:00','HS110L'],['10:50','IT209B'],['11:40','IT209B'],['12:30','MA105L'],['14:20','CS336B'],['15:10','IT301L'],['16:00','HS109L']],
  5: [['09:10','AI103E'],['10:00','AI103E'],['10:50','IT209B'],['11:40','MA105L'],['12:30','CS336B'],['14:20','IT301P'],['15:10','IT301P']],
};
export const demoStudent = { name: 'Demo Student', roll: '2025XXXXXXXXXX', section: 'A', branch: 'CSECS', degree: 'B.Tech', semester: 'Semester III' };
export function demoSchedule(days = 14, from = new Date()) {
  const out = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(from); d.setDate(d.getDate() + i);
    const list = W[d.getDay()]; if (!list) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    out[key] = list.map(([t, code]) => ({ t, id: idOf(code) }));
  }
  return out;
}
