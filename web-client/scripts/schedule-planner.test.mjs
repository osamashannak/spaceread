import test from 'node:test';
import assert from 'node:assert/strict';
import { planSchedules } from '../src/lib/schedule/planner.ts';
import { creditLoadNote, likelyRestriction } from '../src/lib/schedule/eligibility.ts';
import { fairScore } from '../src/lib/schedule/choices.ts';

const DAYS = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5 };
let nextCrn = 1;

// meeting('MoWe 08:00-09:15') or meeting('Tu 09:00-11:00', { kind: 'final', from: '2027-05-04', to: '2027-05-04' })
function meeting(text, { kind = 'class', from = '2027-01-11', to = '2027-05-01' } = {}) {
  const [days, times] = text.split(' ');
  const [start, end] = times.split('-').map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));
  return { kind, days: days.match(/../g).map((day) => DAYS[day]), start, end, start_date: from, end_date: to };
}

function section(course, times, overrides = {}) {
  const { professor = null, score = null, reviews = score === null ? 0 : 20, exam, ...rest } = overrides;
  const meetings = times ? [meeting(times)] : [];
  if (exam) meetings.push(meeting(exam[1], { kind: 'final', from: exam[0], to: exam[0] }));
  return {
    crn: String(nextCrn++), course_tag: course, title: course, sequence: '01', campus: 'Co-Education Classes',
    schedule_type: 'Lecture', credit_hours: 3, seats_available: 10, meetings, linked: false, links: [], restrictions: [],
    instructors: professor ? [{ name: professor, is_primary: true, professor_email: `${professor}@uaeu.ac.ae`, score, review_count: reviews }] : [],
    ...rest,
  };
}

function plan(sections, options = {}) {
  return planSchedules({ courses: [...new Set(sections.map((s) => s.course_tag))], sections, ...options });
}

const crns = (schedule) => schedule.choices.flatMap((choice) => choice.sections.map((s) => s.crn)).sort();
const only = (kind, values, allowed = true) => ({ kind, allowed, values });

test('first year with many options gets three different schedules, best first', () => {
  const sections = [];
  for (const course of ['MATH105', 'PHYS105', 'GEIS101', 'GEAE101']) {
    for (const [days, score] of [['MoWe', 3], ['TuTh', 4.8]]) {
      for (const time of ['08:00-09:15', '09:30-10:45', '11:00-12:15', '14:00-15:15', '15:30-16:45']) {
        sections.push(section(course, `${days} ${time}`, { professor: `${course}${days}`, score }));
      }
    }
  }
  const { schedules, total } = plan(sections);
  assert.ok(total > 1000, `${total} schedules`);
  assert.equal(schedules.length, 3);
  assert.equal(new Set(schedules.map((s) => crns(s).join())).size, 3);
  assert.ok(schedules[0].goals.includes('best_overall'));
  assert.equal(schedules[0].earlyClasses, 0);
  assert.equal(schedules[0].averageScore, 4.8);
  assert.equal(schedules[0].creditHours, 12);
  assert.deepEqual(schedules[0].warnings, []);
});

test('best overall spreads out a long day, while fewest days packs it', () => {
  const times = ['09:30-10:45', '11:00-12:15', '12:30-13:45', '14:00-15:15', '15:30-16:45'];
  const sections = ['A101', 'B101', 'C101', 'D101', 'E101'].flatMap((course) =>
    times.flatMap((time) => [section(course, `MoWe ${time}`), section(course, `TuTh ${time}`)]));
  const { schedules } = plan(sections);
  assert.deepEqual(schedules[0].goals, ['best_overall']);
  assert.equal(schedules[0].days.length, 4);
  assert.deepEqual(schedules[1].goals, ['fewest_days']);
  assert.equal(schedules[1].days.length, 2);
});

test('other options have different times and are just as usable', () => {
  const best = section('A101', 'MoWe 11:00-12:15', { professor: 'a', score: 5 });
  const sameTime = section('A101', 'MoWe 11:00-12:15', { professor: 'b' });
  const full = section('A101', 'TuTh 11:00-12:15', { professor: 'c', score: 4.5, seats_available: 0 });
  const later = section('A101', 'TuTh 14:00-15:15', { professor: 'd', score: 2 });
  const { schedules, total } = plan([best, sameTime, full, later]);
  assert.equal(total, 4);
  assert.deepEqual(schedules.map(crns), [[best.crn], [later.crn]]);
  assert.deepEqual(plan([best, later], { preferences: { dayOff: 2 } }).schedules.map(crns), [[best.crn]]);
});

test('goals that pull apart are shown as separate schedules', () => {
  const { schedules } = plan([
    section('CSBP301', 'MoWe 11:00-12:15', { professor: 'a', score: 3.5 }),
    section('CSBP302', 'MoWe 12:30-13:45', { professor: 'b', score: 1.2 }),
    section('CSBP302', 'TuTh 12:30-13:45', { professor: 'c', score: 3.9 }),
    section('CSBP302', 'TuThFr 08:00-08:50', { professor: 'd', score: 4.6 }),
  ]);
  const byGoal = Object.fromEntries(schedules.flatMap((s) => s.goals.map((goal) => [goal, s])));
  assert.equal(byGoal.best_overall.choices[1].professor, 'c@uaeu.ac.ae');
  assert.deepEqual(byGoal.fewest_days.days, [1, 3]);
  assert.equal(byGoal.best_professors.choices[1].professor, 'd@uaeu.ac.ae');
});

test('final year with one section per course gets the only schedule that works', () => {
  const { schedules, total } = plan([
    section('ITBP480', '', { title: 'Senior Project' }),
    section('CSBP461', 'MoWe 11:00-12:15'),
    section('CSBP476', 'TuTh 11:00-12:15'),
  ]);
  assert.equal(total, 1);
  assert.equal(schedules.length, 1);
  assert.deepEqual(schedules[0].warnings, [{ type: 'no_time', course: 'ITBP480' }]);
  assert.deepEqual(schedules[0].backups, {});
});

test('courses that never fit are named, with the smallest fix', () => {
  const { schedules, total, conflict } = plan([
    section('HIS310', 'MoWe 11:00-12:15'),
    section('SOC320', 'MoWe 11:30-12:45'),
    section('PSYC100', 'TuTh 11:00-12:15'),
    section('PSYC100', 'TuTh 14:00-15:15'),
    section('ENG220', 'TuTh 09:30-10:45'),
  ]);
  assert.equal(total, 0);
  assert.deepEqual(schedules, []);
  assert.deepEqual(conflict.courses.sort(), ['HIS310', 'SOC320']);
  assert.deepEqual(conflict.fixes.map(({ drop, total }) => [drop[0], total]).sort(), [['HIS310', 2], ['SOC320', 2]]);
});

test('three courses can conflict even when every pair fits', () => {
  const sections = ['A101', 'B101', 'C101'].flatMap((course) => [section(course, 'MoWe 11:00-12:15'), section(course, 'TuTh 11:00-12:15')]);
  const { conflict } = plan([...sections, section('D101', 'Fr 09:00-10:00')]);
  assert.deepEqual(conflict.courses.sort(), ['A101', 'B101', 'C101']);
  assert.equal(conflict.fixes.length, 3);
});

test('two separate conflicts need two courses dropped', () => {
  const { conflict } = plan([
    section('A101', 'MoWe 11:00-12:15'), section('B101', 'MoWe 11:00-12:15'),
    section('C101', 'TuTh 11:00-12:15'), section('D101', 'TuTh 11:00-12:15'),
  ]);
  assert.equal(conflict.courses.length, 2);
  assert.equal(conflict.fixes.length, 4);
  assert.ok(conflict.fixes.every(({ drop }) => drop.length === 2));
});

test('a lecture is always taken with one of its own labs', () => {
  const lecture = section('ACCT111', 'MoWe 11:00-12:15', { linked: true });
  const other = section('ACCT111', 'MoWe 14:00-15:15', { linked: true });
  const lab = (times, parent) => section('ACCT111', times, { linked: true, credit_hours: 0, links: [[parent.crn]] });
  const clashing = lab('Mo 11:30-13:00', lecture);
  const good = lab('Tu 11:00-12:15', lecture);
  const others = lab('Tu 14:00-15:15', other);
  lecture.links = [[clashing.crn], [good.crn]];
  other.links = [[others.crn]];
  const { schedules, total } = plan([lecture, other, clashing, good, others]);
  assert.equal(total, 2);
  assert.deepEqual(schedules.map(crns).sort(), [[lecture.crn, good.crn].sort(), [other.crn, others.crn].sort()].sort());
  assert.ok(schedules.every((s) => s.creditHours === 3));
});

test('a linked section without a known lab is a last resort', () => {
  const unknown = section('ARCH326', 'TuTh 11:00-12:15', { linked: true, links: null, professor: 'a', score: 5 });
  const known = section('ARCH326', 'MoWe 08:00-09:15');
  assert.deepEqual(crns(plan([unknown, known]).schedules[0]), [known.crn]);
  assert.deepEqual(plan([unknown]).schedules[0].warnings, [{ type: 'missing_link', course: 'ARCH326' }]);
});

test('sections on the other campus are never offered', () => {
  const female = section('LAW115', 'MoWe 11:00-12:15', { campus: 'Female_Campus' });
  const male = section('LAW115', 'MoWe 11:00-12:15', { campus: 'Male_Campus' });
  const femaleOnly = section('PUBL114', 'TuTh 11:00-12:15', { restrictions: [only('campus', [{ code: 'B', name: 'Male_Campus' }], false)] });
  assert.deepEqual(crns(plan([female, male], { student: { campus: 'male' } }).schedules[0]), [male.crn]);
  assert.deepEqual(plan([male, femaleOnly], { student: { campus: 'male' } }).unavailable, [{ course: 'PUBL114', reason: 'other_campus' }]);
  // Without a campus, both are possible but never together.
  assert.equal(plan([female, male]).total, 2);
  assert.equal(plan([male, femaleOnly]).total, 0);
});

test('a course that is not offered does not stop the rest', () => {
  const result = plan([section('SWK320', 'MoWe 11:00-12:15')], { courses: ['SWK320', 'SWK999', 'SWK320'] });
  assert.deepEqual(result.unavailable, [{ course: 'SWK999', reason: 'not_offered' }]);
  assert.equal(result.schedules[0].choices.length, 1);
  assert.deepEqual(plan([], { courses: ['SWK999'] }).schedules, []);
  assert.deepEqual(plan([]), { schedules: [], total: 0, unavailable: [], conflict: null });
});

test('full and restricted sections come last but are still shown when nothing else works', () => {
  const law = only('college', [{ code: 'LW', name: 'Law' }]);
  const full = section('PRVT214', 'TuTh 11:00-12:15', { seats_available: -3, professor: 'a', score: 5 });
  const restricted = section('PRVT214', 'TuTh 14:00-15:15', { restrictions: [law], professor: 'b', score: 5 });
  const open = section('PRVT214', 'MoWe 08:00-09:15', { professor: 'c', score: 1 });
  const student = { college: 'science' };
  assert.deepEqual(crns(plan([full, restricted, open], { student }).schedules[0]), [open.crn]);
  assert.deepEqual(plan([full], { student }).schedules[0].warnings, [{ type: 'full', course: 'PRVT214' }]);
  assert.deepEqual(plan([restricted], { student }).schedules[0].warnings, [{ type: 'restricted_college', course: 'PRVT214' }]);
  assert.deepEqual(plan([restricted], { student: { college: 'law' } }).schedules[0].warnings, []);
  assert.deepEqual(plan([restricted]).schedules[0].warnings, []);
});

test('exam clashes are avoided, and flagged when they cannot be', () => {
  const law = section('PUBL306', 'MoWe 11:00-12:15', { exam: ['2027-05-04', 'Tu 09:00-11:00'] });
  const clash = section('PRVT406', 'TuTh 11:00-12:15', { exam: ['2027-05-04', 'Tu 10:00-12:00'], professor: 'a', score: 5 });
  const fine = section('PRVT406', 'TuTh 08:00-09:15', { exam: ['2027-05-05', 'We 10:00-12:00'], professor: 'b', score: 2 });
  assert.deepEqual(crns(plan([law, clash, fine]).schedules[0]), [law.crn, fine.crn].sort());
  assert.deepEqual(plan([law, clash]).schedules[0].warnings, [{ type: 'exam_clash', courses: ['PRVT406', 'PUBL306'] }]);
});

test('classes in different parts of the term do not clash, and back-to-back is fine', () => {
  const first = section('MEDI101', '', { meetings: [meeting('MoWe 11:00-12:15', { to: '2027-02-28' })] });
  const second = section('MEDI102', '', { meetings: [meeting('MoWe 11:00-12:15', { from: '2027-03-01' })] });
  const next = section('MEDI103', 'MoWe 12:15-13:30');
  assert.equal(plan([first, second, next]).total, 1);
});

test('preferences are met when possible and reported when not', () => {
  const early = section('ECON105', 'MoWe 08:00-09:15', { professor: 'good', score: 5 });
  const late = section('ECON105', 'TuTh 11:00-12:15', { professor: 'bad', score: 2 });
  const first = (preferences, sections = [early, late]) => plan(sections, { preferences }).schedules[0];
  assert.deepEqual(crns(first({})), [early.crn]);
  assert.deepEqual(crns(first({ avoidEarly: true })), [late.crn]);
  assert.deepEqual(crns(first({ dayOff: 1 })), [late.crn]);
  assert.deepEqual(crns(first({ keepProfessors: { ECON105: 'bad@uaeu.ac.ae' } })), [late.crn]);
  assert.deepEqual(first({ avoidEarly: true, dayOff: 1 }).unmetPreferences, []);
  assert.deepEqual(first({ avoidEarly: true, dayOff: 3 }, [early]).unmetPreferences, [{ type: 'early' }, { type: 'day_off' }]);
  assert.deepEqual(first({ keepProfessors: { ECON105: 'gone' } }).unmetPreferences, [{ type: 'professor', course: 'ECON105' }]);
});

test('short gaps are preferred when asked for', () => {
  const morning = section('GEO211', 'MoWe 09:30-10:45');
  const near = section('GEO212', 'MoWe 11:00-12:15', { professor: 'a', score: 2.5 });
  const far = section('GEO212', 'MoWe 13:30-14:45', { professor: 'b', score: 5 });
  const best = (preferences) => plan([morning, near, far], { preferences }).schedules[0];
  assert.equal(best({}).longestGap, 165);
  assert.equal(best({ shortGaps: true }).longestGap, 15);
  assert.deepEqual(plan([morning, far], { preferences: { shortGaps: true } }).schedules[0].unmetPreferences, [{ type: 'gaps' }]);
});

test('online classes take up time but not a day on campus', () => {
  const online = section('GEEM110', 'Fr 11:00-12:15', { campus: 'Online' });
  const { schedules } = plan([online, section('GEIS101', 'MoWe 11:00-12:15')]);
  assert.deepEqual(schedules[0].days, [1, 3]);
  assert.equal(plan([online, section('GEIS101', 'Fr 11:30-12:45')]).total, 0);
});

test('a few reviews do not beat many, and no reviews is not a low score', () => {
  assert.ok(fairScore(5, 1) < fairScore(4.5, 40));
  assert.ok(fairScore(null, 0) > fairScore(2, 20));
  const { schedules } = plan([
    section('MKTG200', 'MoWe 11:00-12:15', { professor: 'one', score: 5, reviews: 1 }),
    section('MKTG200', 'MoWe 11:00-12:15', { professor: 'many', score: 4.5, reviews: 40 }),
  ]);
  assert.equal(schedules[0].choices[0].professor, 'many@uaeu.ac.ae');
  assert.equal(schedules[0].averageScore, 4.5);
  assert.deepEqual(plan([section('MKTG200', 'MoWe 11:00-12:15', { professor: 'new' })]).schedules[0].goals, ['best_overall', 'fewest_days']);
});

test('each course has an open backup that fits the rest', () => {
  const fixed = section('STAT210', 'TuTh 11:00-12:15');
  const chosen = section('MATH120', 'MoWe 11:00-12:15', { professor: 'a', score: 5 });
  const clashing = section('MATH120', 'TuTh 11:00-12:15', { professor: 'b', score: 4.9 });
  const full = section('MATH120', 'MoWe 14:00-15:15', { professor: 'c', score: 4.8, seats_available: 0 });
  const backup = section('MATH120', 'MoWe 15:30-16:45', { professor: 'd', score: 4 });
  const { schedules } = plan([fixed, chosen, clashing, full, backup]);
  assert.equal(schedules[0].backups.MATH120.main.crn, backup.crn);
  assert.equal(schedules[0].backups.STAT210, undefined);
});

test('college and year rules follow renamed colleges and shared year names', () => {
  const rules = (...restrictions) => ({ campus: 'Co-Education Classes', restrictions });
  const oldIt = rules(only('college', [{ code: 'IT', name: 'Information Technology' }]));
  assert.equal(likelyRestriction(oldIt, { college: 'computing' }), null);
  assert.equal(likelyRestriction(oldIt, { college: 'law' }), 'college');
  const notFirst = rules(only('class_year', [{ code: 'S1', name: 'First Year' }], false));
  assert.equal(likelyRestriction(notFirst, { year: 1 }), 'year');
  assert.equal(likelyRestriction(notFirst, { year: 4 }), null);
  const graduating = rules(only('class_year', [{ code: 'S8', name: 'Expected to Grad.' }]));
  assert.equal(likelyRestriction(graduating, { year: 4 }), null);
  assert.equal(likelyRestriction(graduating, { year: 2 }), 'year');
  assert.equal(likelyRestriction({ campus: 'x', restrictions: null }, { college: 'law', year: 1 }), null);
});

test('credit hours outside the normal load are noted, never blocked', () => {
  assert.equal(creditLoadNote(9), 'below_normal');
  assert.equal(creditLoadNote(12), null);
  assert.equal(creditLoadNote(19), null);
  assert.equal(creditLoadNote(21), 'above_normal');
  assert.equal(plan([section('LAW401', 'MoWe 11:00-12:15')]).schedules.length, 1);
});
