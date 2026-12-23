import test from 'node:test';
import assert from 'node:assert/strict';
import { planSchedule } from '../src/lib/schedule/planner.ts';
import { creditLoadNote, describeYears, estimateYear, likelyRestriction } from '../src/lib/schedule/eligibility.ts';
import { pickFittingCourses } from '../src/lib/schedule/suggest.ts';
import { fairScore } from '../src/lib/schedule/choices.ts';
import { describeChange } from '../src/lib/schedule/changes.ts';
import { NO_HISTORY, redo, remember, undo } from '../src/lib/schedule/history.ts';
import { buildingOf, courseColors, describeMeetings, inWeekOrder, isCoEd } from '../src/lib/schedule/format.ts';
import { fullTitle } from '../src/lib/schedule/titles.ts';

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
  return planSchedule({ courses: [...new Set(sections.map((s) => s.course_tag))], sections, ...options });
}

const crns = (schedule) => schedule.choices.flatMap((choice) => choice.sections.map((s) => s.crn)).sort();
const only = (kind, values, allowed = true) => ({ kind, allowed, values });

test('first year with many options gets one good schedule', () => {
  const sections = [];
  for (const course of ['MATH105', 'PHYS105', 'GEIS101', 'GEAE101']) {
    for (const [days, score] of [['MoWe', 3], ['TuTh', 4.8]]) {
      for (const time of ['08:00-09:15', '09:30-10:45', '11:00-12:15', '14:00-15:15', '15:30-16:45']) {
        sections.push(section(course, `${days} ${time}`, { professor: `${course}${days}`, score }));
      }
    }
  }
  const { schedule, total } = plan(sections);
  assert.ok(total > 1000, `${total} schedules`);
  assert.ok(schedule.choices.every(({ classes }) => classes.every(({ start }) => start >= 9 * 60)));
  assert.equal(schedule.averageScore, 4.8);
  assert.equal(schedule.creditHours, 12);
  assert.deepEqual(schedule.warnings, []);
});

test('long days are spread out unless fewer days are asked for', () => {
  const times = ['09:30-10:45', '11:00-12:15', '12:30-13:45', '14:00-15:15', '15:30-16:45'];
  const sections = ['A101', 'B101', 'C101', 'D101', 'E101'].flatMap((course) =>
    times.flatMap((time) => [section(course, `MoWe ${time}`), section(course, `TuTh ${time}`)]));
  assert.equal(plan(sections).schedule.days.length, 4);
  assert.equal(plan(sections, { preferences: { fewerDays: true } }).schedule.days.length, 2);
});

test('fewer days and better professors pull the schedule their way', () => {
  const sections = [
    section('CSBP301', 'MoWe 11:00-12:15', { professor: 'a', score: 3.5 }),
    section('CSBP302', 'MoWe 12:30-13:45', { professor: 'b', score: 1.2 }),
    section('CSBP302', 'TuTh 12:30-13:45', { professor: 'c', score: 3.9 }),
    section('CSBP302', 'TuThFr 08:00-08:50', { professor: 'd', score: 4.6 }),
  ];
  const professor = (preferences) => plan(sections, { preferences }).schedule.choices[1].professor;
  assert.equal(professor({}), 'c@uaeu.ac.ae');
  assert.equal(professor({ fewerDays: true }), 'b@uaeu.ac.ae');
  assert.equal(professor({ bestProfessors: true }), 'd@uaeu.ac.ae');
  // Avoiding something always beats improving something else.
  assert.equal(professor({ bestProfessors: true, avoidEarly: true }), 'c@uaeu.ac.ae');
  assert.equal(professor({ bestProfessors: true, dayOff: 2 }), 'b@uaeu.ac.ae');
});

test('final year with one section per course gets the only schedule that works', () => {
  const { schedule, total } = plan([
    section('ITBP480', '', { title: 'Senior Project' }),
    section('CSBP461', 'MoWe 11:00-12:15'),
    section('CSBP476', 'TuTh 11:00-12:15'),
  ]);
  assert.equal(total, 1);
  assert.deepEqual(schedule.warnings, [{ type: 'no_time', course: 'ITBP480' }]);
  assert.deepEqual(schedule.backups, {});
});

test('courses that never fit are named, with the smallest fix', () => {
  const { schedule, total, conflict } = plan([
    section('HIS310', 'MoWe 11:00-12:15'),
    section('SOC320', 'MoWe 11:30-12:45'),
    section('PSYC100', 'TuTh 11:00-12:15'),
    section('PSYC100', 'TuTh 14:00-15:15'),
    section('ENG220', 'TuTh 09:30-10:45'),
  ]);
  assert.equal(total, 0);
  assert.equal(schedule, null);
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
  const { schedule, total } = plan([lecture, other, clashing, good, others]);
  assert.equal(total, 2);
  assert.deepEqual(crns(schedule), [lecture.crn, good.crn].sort());
  assert.equal(schedule.creditHours, 3);
  const { schedule: mondayOff } = plan([lecture, other, clashing, good, others], { preferences: { dayOff: 1 } });
  assert.equal(mondayOff.choices[0].sections.length, 2);
});

test('a linked section without a known lab is a last resort', () => {
  const unknown = section('ARCH326', 'TuTh 11:00-12:15', { linked: true, links: null, professor: 'a', score: 5 });
  const known = section('ARCH326', 'MoWe 08:00-09:15');
  assert.deepEqual(crns(plan([unknown, known]).schedule), [known.crn]);
  assert.deepEqual(plan([unknown]).schedule.warnings, [{ type: 'missing_link', course: 'ARCH326' }]);
});

test('sections on the other campus are never offered', () => {
  const female = section('LAW115', 'MoWe 11:00-12:15', { campus: 'Female_Campus' });
  const male = section('LAW115', 'MoWe 11:00-12:15', { campus: 'Male_Campus' });
  const femaleOnly = section('PUBL114', 'TuTh 11:00-12:15', { restrictions: [only('campus', [{ code: 'B', name: 'Male_Campus' }], false)] });
  assert.deepEqual(crns(plan([female, male], { student: { campus: 'male' } }).schedule), [male.crn]);
  assert.deepEqual(plan([male, femaleOnly], { student: { campus: 'male' } }).unavailable, [{ course: 'PUBL114', reason: 'other_campus' }]);
  // Without a campus, both are possible but never together.
  assert.equal(plan([female, male]).total, 2);
  assert.equal(plan([male, femaleOnly]).total, 0);
});

test('a course that is not offered does not stop the rest', () => {
  const result = plan([section('SWK320', 'MoWe 11:00-12:15')], { courses: ['SWK320', 'SWK999', 'SWK320'] });
  assert.deepEqual(result.unavailable, [{ course: 'SWK999', reason: 'not_offered' }]);
  assert.equal(result.schedule.choices.length, 1);
  assert.equal(plan([], { courses: ['SWK999'] }).schedule, null);
  assert.deepEqual(plan([]), { schedule: null, total: 0, unavailable: [], conflict: null, daysOff: [] });
});

test('full and restricted sections come last but are still shown when nothing else works', () => {
  const law = only('college', [{ code: 'LW', name: 'Law' }]);
  const full = section('PRVT214', 'TuTh 11:00-12:15', { seats_available: -3, professor: 'a', score: 5 });
  const restricted = section('PRVT214', 'TuTh 14:00-15:15', { restrictions: [law], professor: 'b', score: 5 });
  const open = section('PRVT214', 'MoWe 08:00-09:15', { professor: 'c', score: 1 });
  const student = { college: 'science' };
  assert.deepEqual(crns(plan([full, restricted, open], { student }).schedule), [open.crn]);
  assert.deepEqual(plan([full], { student }).schedule.warnings, [{ type: 'full', course: 'PRVT214' }]);
  assert.deepEqual(plan([restricted], { student }).schedule.warnings, [{ type: 'restricted_college', course: 'PRVT214' }]);
  assert.deepEqual(plan([restricted], { student: { college: 'law' } }).schedule.warnings, []);
  assert.deepEqual(plan([restricted]).schedule.warnings, []);
});

test('exam clashes are avoided, and flagged when they cannot be', () => {
  const law = section('PUBL306', 'MoWe 11:00-12:15', { exam: ['2027-05-04', 'Tu 09:00-11:00'] });
  const clash = section('PRVT406', 'TuTh 11:00-12:15', { exam: ['2027-05-04', 'Tu 10:00-12:00'], professor: 'a', score: 5 });
  const fine = section('PRVT406', 'TuTh 08:00-09:15', { exam: ['2027-05-05', 'We 10:00-12:00'], professor: 'b', score: 2 });
  assert.deepEqual(crns(plan([law, clash, fine]).schedule), [law.crn, fine.crn].sort());
  assert.deepEqual(plan([law, clash]).schedule.warnings, [{ type: 'exam_clash', courses: ['PRVT406', 'PUBL306'] }]);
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
  const first = (preferences, sections = [early, late]) => plan(sections, { preferences }).schedule;
  assert.deepEqual(crns(first({})), [early.crn]);
  assert.deepEqual(crns(first({ avoidEarly: true })), [late.crn]);
  assert.deepEqual(crns(first({ dayOff: 1 })), [late.crn]);
  assert.deepEqual(crns(first({ keepProfessors: { ECON105: 'bad@uaeu.ac.ae' } })), [late.crn]);
  assert.deepEqual(first({ avoidEarly: true, dayOff: 1 }).unmetPreferences, []);
  assert.deepEqual(first({ avoidEarly: true, dayOff: 3 }, [early]).unmetPreferences, [{ type: 'early' }, { type: 'day_off' }]);
  assert.deepEqual(first({ keepProfessors: { ECON105: 'gone' } }).unmetPreferences, [{ type: 'professor', course: 'ECON105' }]);
});

test('a long wait between classes is avoided', () => {
  const morning = section('GEO211', 'MoWe 09:30-10:45');
  const near = section('GEO212', 'MoWe 11:00-12:15');
  const far = section('GEO212', 'MoWe 15:30-16:45');
  assert.deepEqual(crns(plan([morning, far, near]).schedule), [morning.crn, near.crn].sort());
});

test('online classes take up time but not a day on campus', () => {
  const online = section('GEEM110', 'Fr 11:00-12:15', { campus: 'Online' });
  const { schedule } = plan([online, section('GEIS101', 'MoWe 11:00-12:15')]);
  assert.deepEqual(schedule.days, [1, 3]);
  assert.equal(plan([online, section('GEIS101', 'Fr 11:30-12:45')]).total, 0);
});

test('a few reviews do not beat many, and no reviews is not a low score', () => {
  assert.ok(fairScore(5, 1) < fairScore(4.5, 40));
  assert.ok(fairScore(null, 0) > fairScore(2, 20));
  const { schedule } = plan([
    section('MKTG200', 'MoWe 11:00-12:15', { professor: 'one', score: 5, reviews: 1 }),
    section('MKTG200', 'MoWe 11:00-12:15', { professor: 'many', score: 4.5, reviews: 40 }),
  ]);
  assert.equal(schedule.choices[0].professor, 'many@uaeu.ac.ae');
  assert.equal(schedule.averageScore, 4.5);
  assert.equal(plan([section('MKTG200', 'MoWe 11:00-12:15', { professor: 'new' })]).schedule.averageScore, null);
});

test('each course has an open backup that fits the rest', () => {
  const fixed = section('STAT210', 'TuTh 11:00-12:15');
  const chosen = section('MATH120', 'MoWe 11:00-12:15', { professor: 'a', score: 5 });
  const clashing = section('MATH120', 'TuTh 11:00-12:15', { professor: 'b', score: 4.9 });
  const full = section('MATH120', 'MoWe 14:00-15:15', { professor: 'c', score: 4.8, seats_available: 0 });
  const backup = section('MATH120', 'MoWe 15:30-16:45', { professor: 'd', score: 4 });
  const { schedule } = plan([fixed, chosen, clashing, full, backup]);
  assert.equal(schedule.backups.MATH120.main.crn, backup.crn);
  assert.equal(schedule.backups.STAT210, undefined);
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
  assert.equal(describeYears(notFirst), '2nd year and up');
  assert.equal(describeYears(graduating), '4th year and up');
  assert.equal(describeYears(rules(only('class_year', [{ code: 'B1', name: 'First Year' }]))), '1st year only');
  assert.deepEqual([0, 29, 30, 75, 160].map(estimateYear), [1, 1, 2, 3, 4]);
});

test('co-ed and open online sections are for everyone', () => {
  for (const campus of ['female', 'male']) {
    for (const open of ['Co-Education Classes', 'Online']) {
      assert.equal(plan([section('GEIS101', 'MoWe 11:00-12:15', { campus: open })], { student: { campus } }).total, 1);
    }
  }
  // A few are reserved by a rule instead of by campus.
  const onlineForMen = section('GEEM110', 'Fr 11:00-12:15', { campus: 'Online', restrictions: [only('campus', [{ code: 'F', name: 'Female_Campus' }], false)] });
  assert.equal(plan([onlineForMen], { student: { campus: 'male' } }).total, 1);
  assert.equal(plan([onlineForMen], { student: { campus: 'female' } }).schedule, null);
});

test('credit hours outside the normal load are noted, never blocked', () => {
  assert.equal(creditLoadNote(9), 'below_normal');
  assert.equal(creditLoadNote(12), null);
  assert.equal(creditLoadNote(19), null);
  assert.equal(creditLoadNote(21), 'above_normal');
  assert.equal(plan([section('LAW401', 'MoWe 11:00-12:15')]).schedule.creditHours, 3);
});

test('a change says what got better and worse', () => {
  const sections = [
    section('GEIS101', 'MoWe 08:00-09:15', { professor: 'a', score: 5 }),
    section('GEIS101', 'MoWe 11:00-12:15', { professor: 'b', score: 2 }),
    section('MATH105', 'TuTh 11:00-12:15', { professor: 'c', score: 4 }),
    section('MATH105', 'TuTh 14:00-15:15', { professor: 'd', score: 4 }),
  ];
  const week = (preferences) => plan(sections, { preferences }).schedule;
  const adjusted = (from, to) => describeChange(week(from), week(to));
  assert.equal(adjusted({}, { avoidEarly: true }), 'Now with no early starts, but lower-rated professors');
  assert.equal(adjusted({ keepProfessors: { GEIS101: 'b@uaeu.ac.ae', MATH105: 'c@uaeu.ac.ae' } }, { keepProfessors: { GEIS101: 'b@uaeu.ac.ae', MATH105: 'd@uaeu.ac.ae' } }), 'Moved MATH105');
  assert.equal(adjusted({}, { dayOff: 5 }), 'Nothing had to move');
  // Taking an improvement back is the student's own choice, so there is nothing to announce.
  const [good, bad] = [plan([section('GEIS101', 'MoWe 11:00-12:15', { score: 4 })]), plan([section('GEIS101', 'MoWe 08:00-09:15', { score: 4 })])];
  assert.equal(describeChange(good.schedule, bad.schedule), null);
});

test('undo and redo walk through the weeks', () => {
  const week = (...selected) => ({ selected, colors: {}, preferences: {} });
  const [none, one, two] = [week(), week('A101'), week('A101', 'B101')];
  let history = remember(remember(NO_HISTORY, none, one), one, two);
  assert.equal(remember(history, two, week('A101', 'B101')), history, 'a change that changes nothing is no step');
  const back = undo(history, two);
  assert.deepEqual(back.week, one);
  const start = undo(back.history, back.week);
  assert.deepEqual(start.week, none);
  assert.equal(undo(start.history, start.week), null);
  const again = redo(start.history, start.week);
  assert.deepEqual(again.week, one);
  assert.deepEqual(redo(again.history, again.week).week, two);
  assert.equal(redo(history, two), null);
  // After something new, what was undone is gone.
  history = remember(back.history, one, week('C101'));
  assert.equal(redo(history, week('C101')), null);
  assert.deepEqual(undo(history, week('C101')).week, one);
  // Improvements come back too.
  const better = { ...two, preferences: { avoidEarly: true } };
  assert.deepEqual(undo(remember(NO_HISTORY, better, two), two).week.preferences, { avoidEarly: true });
  let long = NO_HISTORY;
  for (let i = 0; i < 80; i++) long = remember(long, week(`A${i}`), week(`A${i + 1}`));
  assert.equal(long.past.length, 50);
});

test('a draft leaves room to improve, and only moves what it has to', () => {
  const sections = ['A101', 'B101', 'C101', 'D101'].flatMap((course) => ['MoWe', 'TuTh'].flatMap((days) =>
    ['08:00-09:15', '09:30-10:45', '11:00-12:15', '14:00-15:15', '16:00-17:15'].map((time, i) =>
      section(course, `${days} ${time}`, { professor: `${course}${days}${i}`, score: 1 + i }))));
  const week = (preferences = {}, courses = ['A101', 'B101', 'C101', 'D101']) => planSchedule({ courses, sections, preferences, draft: true }).schedule;
  const measures = ({ earlyStarts, waiting, days, averageScore }) => ({ earlyStarts, waiting, days: days.length, averageScore });
  const rough = measures(week());
  const best = measures(week({ avoidEarly: true, bestProfessors: true, fewerDays: true, shortGaps: true }));
  assert.ok(rough.earlyStarts > 0 && rough.waiting > 0 && rough.days === 4, JSON.stringify(rough));
  assert.ok(best.earlyStarts === 0 && best.waiting < rough.waiting && best.averageScore > rough.averageScore, JSON.stringify(best));
  assert.equal(measures(week({ fewerDays: true })).days, 2);
  assert.ok(measures(week({ shortGaps: true })).waiting < rough.waiting);

  // Classes that already start late stay where they are.
  const late = new Set(crns({ choices: week().choices.filter(({ classes }) => classes.every(({ start }) => start >= 540)) }));
  assert.ok(late.size && crns(week({ avoidEarly: true })).filter((crn) => late.has(crn)).length === late.size);
  // Adding a course doesn't reshuffle the others.
  const before = crns(week({}, ['A101', 'B101', 'C101']));
  assert.deepEqual(crns(week()).filter((crn) => before.includes(crn)), before);
});

test('a day that cannot be free moves nothing', () => {
  const stuck = section('A101', 'TuTh 11:00-12:15');
  const sections = [stuck, section('B101', 'TuTh 12:30-13:45', { professor: 'a', score: 5 }), section('B101', 'MoWe 08:00-09:15', { professor: 'b', score: 1 })];
  const { schedule } = plan(sections, { preferences: { dayOff: 2 } });
  assert.deepEqual(crns(schedule), crns(plan(sections).schedule));
  assert.deepEqual(schedule.unmetPreferences, [{ type: 'day_off' }]);
  assert.deepEqual(plan(sections.slice(1), { preferences: { dayOff: 2 } }).schedule.days, [1, 3]);
});

test('a draft knows which days can be free', () => {
  const sections = [section('A101', 'TuTh 11:00-12:15'), section('B101', 'MoWe 11:00-12:15'), section('B101', 'WeFr 08:00-09:15')];
  const daysOff = (preferences) => planSchedule({ courses: ['A101', 'B101'], sections, preferences, draft: true }).daysOff;
  assert.deepEqual(daysOff({}), [1, 5]);
  // A day that is asked for counts for more than sleeping in.
  assert.deepEqual(daysOff({ avoidEarly: true }), [1, 5]);
  const { schedule } = planSchedule({ courses: ['A101', 'B101'], sections, preferences: { avoidEarly: true, dayOff: 1 }, draft: true });
  assert.deepEqual(schedule.days, [2, 3, 4, 5]);
});

test('a draft never starts with a section that can be avoided', () => {
  const open = section('LAW101', 'MoWe 11:00-12:15', { professor: 'a', score: 5 });
  const full = section('LAW101', 'MoWe 08:00-09:15', { professor: 'b', score: 1, seats_available: 0 });
  assert.deepEqual(crns(planSchedule({ courses: ['LAW101'], sections: [open, full], draft: true }).schedule), [open.crn]);
});

test('shortened names are filled in, unless the code belongs to another course', () => {
  assert.equal(fullTitle('Voluntary Src. of Obligation', 'Voluntary Sources of Obligation'), 'Voluntary Sources of Obligation');
  assert.equal(fullTitle('Teaching Children with Severe', 'Assistive Technology Applications'), 'Teaching Children with Severe');
  assert.equal(fullTitle('Internship II', ''), 'Internship II');
  assert.equal(fullTitle('Internship II'), 'Internship II');
});

test('days with the same time and room are listed together', () => {
  const split = section('MATH105', '', { meetings: [meeting('Th 10:00-11:50'), meeting('Tu 10:00-11:50'), meeting('Fr 08:00-08:50')] });
  assert.deepEqual(describeMeetings(split).map(({ days, times }) => `${days} ${times}`), ['Tue, Thu 10:00 AM – 11:50 AM', 'Fri 8:00 AM – 8:50 AM']);
});

test('courses are listed in the order of the week, with those without a time last', () => {
  const { schedule } = plan([section('A101', ''), section('B101', 'TuTh 08:00-09:15'), section('C101', 'MoWe 11:00-12:15'), section('D101', 'MoWe 09:30-10:45'), section('E101', '')]);
  assert.deepEqual(inWeekOrder(schedule.choices).map(({ course }) => course), ['D101', 'C101', 'B101', 'A101', 'E101']);
});

test('a course keeps its color when others come and go', () => {
  const colors = courseColors(['C101', 'A101', 'B101']);
  assert.deepEqual(colors, { C101: 0, A101: 1, B101: 2 });
  assert.deepEqual(courseColors(['C101', 'B101', 'D101'], colors), { C101: 0, B101: 2, D101: 1 });
  assert.ok(Object.values(courseColors(Array.from({ length: 12 }, (_, i) => `X${i}`))).every((color) => color >= 0 && color < 8));
});

const candidate = (tag, together = [], either = []) => ({ tag, together, either, creditHours: 3 });

test('a lab is only suggested along with its lecture', () => {
  const lab = section('PHYS135', 'Tu 14:00-15:50', { credit_hours: 1 });
  const sections = [section('PHYS105', 'MoWe 11:00-12:15'), lab, section('MATH105', 'TuTh 11:00-12:15')];
  const candidates = [candidate('PHYS135', ['PHYS105']), candidate('MATH105')];
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, [], 4), ['MATH105']);
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, ['PHYS105'], 7), ['PHYS105', 'PHYS135', 'MATH105']);
});

test('a class brings its lab, even when that is a credit more', () => {
  const lab = section('PHYS135', 'Tu 14:00-15:50', { credit_hours: 1 });
  const sections = [section('PHYS105', 'MoWe 11:00-12:15'), lab, section('MATH105', 'TuTh 11:00-12:15')];
  const candidates = [candidate('MATH105'), candidate('PHYS105'), { ...candidate('PHYS135', ['PHYS105']), creditHours: 1 }];
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, [], 6), ['MATH105', 'PHYS105', 'PHYS135']);
  // The class still counts without a lab that doesn't fit.
  const clash = [sections[0], section('PHYS135', 'Tu 11:00-12:50', { credit_hours: 1 }), sections[2]];
  assert.deepEqual(pickFittingCourses(candidates, clash, {}, [], 6), ['MATH105', 'PHYS105']);
});

test('a lecture that needs its lab is suggested along with it, or not at all', () => {
  const lab = section('ISEC324', 'Tu 14:00-15:50', { credit_hours: 1 });
  const sections = [section('ISEC322', 'MoWe 11:00-12:15'), lab, section('MATH105', 'TuTh 11:00-12:15')];
  const candidates = [candidate('ISEC322', ['ISEC324']), candidate('ISEC324', ['ISEC322']), candidate('MATH105')];
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, [], 4), ['ISEC322', 'ISEC324']);
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, ['ISEC324'], 4), ['ISEC324', 'ISEC322']);
  assert.deepEqual(pickFittingCourses(candidates, sections.filter((other) => other !== lab), {}, [], 4), ['MATH105']);
});

test('only one of two courses is suggested when either is enough', () => {
  const candidates = [candidate('CHEM111', [], ['BIOC100']), candidate('BIOC100', [], ['CHEM111']), candidate('MATH105')];
  const sections = [section('CHEM111', 'MoWe 11:00-12:15'), section('BIOC100', 'MoWe 14:00-15:15'), section('MATH105', 'TuTh 11:00-12:15')];
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, [], 9), ['CHEM111', 'MATH105']);
  assert.deepEqual(pickFittingCourses(candidates, sections, {}, ['BIOC100'], 9), ['BIOC100', 'MATH105']);
  assert.deepEqual(pickFittingCourses(candidates, sections.slice(1), {}, [], 9), ['BIOC100', 'MATH105']);
});

test('suggestions aim for the credits a student wants', () => {
  const times = ['MoWe 09:30-10:45', 'MoWe 11:00-12:15', 'MoWe 14:00-15:15', 'TuTh 09:30-10:45', 'TuTh 11:00-12:15', 'TuTh 14:00-15:15', 'TuTh 15:30-16:45'];
  const sections = times.map((time, i) => section(`C10${i}`, time, { credit_hours: i === 3 ? 4 : 3 }));
  const courses = sections.map((s) => s.course_tag);
  const pick = (target, selected = []) => pickFittingCourses(courses.map((tag) => candidate(tag)), sections, {}, selected, target);
  assert.deepEqual(pick(9), ['C100', 'C101', 'C102']);
  // The 4-credit course is skipped while something else fits exactly.
  assert.deepEqual(pick(12), ['C100', 'C101', 'C102', 'C104']);
  assert.deepEqual(pick(12, ['C103']), ['C103', 'C100', 'C101', 'C102']);
  assert.equal(pick(18).length, 6);
  assert.deepEqual(pick(3, ['C100', 'C101']), ['C100', 'C101']);
});

test('sixteen credits are five courses and a lab', () => {
  const times = ['MoWe 08:00-09:15', 'MoWe 09:30-10:45', 'MoWe 11:00-12:15', 'MoWe 14:00-15:15', 'TuTh 08:00-09:15', 'TuTh 09:30-10:45'];
  const courses = times.map((time, i) => section(`C10${i}`, time));
  const lab = section('LAB105', 'Tu 14:00-15:50', { credit_hours: 1 });
  const candidates = [...courses.map((s) => candidate(s.course_tag)), { ...candidate('LAB105', ['C105']), creditHours: 1 }];
  const pick = (target, sections = [...courses, lab]) => pickFittingCourses(candidates, sections, {}, [], target);
  assert.deepEqual(pick(16), ['C100', 'C101', 'C102', 'C103', 'C105', 'LAB105']);
  // Whole courses are enough here, so nothing goes over.
  assert.deepEqual(pick(15), ['C100', 'C101', 'C102', 'C103', 'C104']);
  // An early class stays, with its lab, when that only takes a credit more.
  const labFirst = [candidates[4], { ...candidates[6], together: ['C104'] }, ...candidates.slice(0, 4), candidates[5]];
  assert.deepEqual(pickFittingCourses(labFirst, [...courses, section('LAB105', 'Fr 14:00-15:50', { credit_hours: 1 })], {}, [], 12), ['C104', 'LAB105', 'C100', 'C101', 'C102']);
  // Without the lab, 15 is closer to 16 than 18 is, and 18 is closer to 17.
  assert.equal(pick(16, courses).length, 5);
  assert.equal(pick(17, courses).length, 6);
  // Fewer than 12 needs an approval.
  assert.equal(pick(13, courses).length, 4);
  assert.equal(pick(12, courses.slice(0, 3)).length, 3);
});

test('classes show their building once it is known', () => {
  assert.deepEqual(['C1 0012', 'H4 1003', 'F3', 'E1 2007'].map(buildingOf), ['C1', 'H4', 'F3', 'E1']);
  assert.deepEqual(['', 'Online', 'OFC', 'NRR 12'].map(buildingOf), [null, null, null, null]);
});

test('only classes that both female and male students can join are co-ed', () => {
  const choice = (campus, reserved) => ({ campus: reserved, main: { campus } });
  assert.equal(isCoEd(choice('Co-Education Classes', null)), true);
  assert.equal(isCoEd(choice('Co-Education Classes', 'female')), false);
  assert.equal(isCoEd(choice('Online', null)), false);
  assert.equal(isCoEd(choice('Male_Campus', 'male')), false);
});
