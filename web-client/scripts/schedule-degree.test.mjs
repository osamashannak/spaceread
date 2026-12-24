// The parts of a degree that a student chooses: a concentration, a minor and free electives.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG_YEARS, CURRENT_CATALOG } from '../src/lib/schedule/catalogs.ts';
import { courseLists } from '../src/lib/schedule/entries.ts';
import { fillWeek } from '../src/lib/schedule/fill.ts';
import { remainingNeeds, suggestionOrder } from '../src/lib/schedule/needs.ts';
import { electivesFor, placeholdersOf, withPlaceholders } from '../src/lib/schedule/open_courses.ts';
import { nextQuestion, reachable } from '../src/lib/schedule/questions.ts';
import { minorsFor, studiedDegree, tracksOf } from '../src/lib/schedule/tracks.ts';
import { listedHours } from './sync-degrees.mjs';

const block = (title, hours, ...courses) => ({ title, hours, courses });
const degree = {
  id: 'geography', name: 'Bachelor of Arts in Geography', college: 'humanities', credits: 48,
  groups: [
    { title: 'General Education', blocks: [block('Social Sciences', 3, 'PSYC100', 'GEO200'), { ...block('Languages', 6, 'FCH101', 'KOR101', 'FCH102', 'KOR102'), oneSubject: true }] },
    { title: 'Major Requirements', blocks: [block('', 6, 'GEO110', 'GEO210')] },
    { title: 'Concentration 1: Urban Planning', track: true, blocks: [block('', 6, 'GEO301', 'GEO302')] },
    { title: 'Urban Planning Elective Courses', track: true, blocks: [block('', 3, 'GEO401', 'GEO402')] },
    { title: 'Concentration 2: Geoinformatics', track: true, blocks: [block('', 9, 'GEO311', 'GEO312', 'GEO313')] },
    { title: 'Minor', blocks: [block('Minor', 18)] },
    { title: 'Free Electives', blocks: [block('Free electives', 6)] },
  ],
};
const other = { ...degree, id: 'law', groups: [{ title: 'General Education', blocks: [block('Health', 3, 'NUTR100', 'PHED201', 'PSYC100'), block('Arts', 3, 'MSC200', 'NUTR100', 'PHI101')] }] };
const minor = (name, ...courses) => ({ id: name, name, credits: 18, groups: [{ title: 'Required Courses', blocks: [block('', 12, ...courses.slice(0, 4))] }, { title: 'Elective Courses', blocks: [block('', 6, ...courses.slice(4))] }] });
const tourism = minor('Tourism', 'TOR101', 'TOR102', 'TOR103', 'TOR104', 'TOR201', 'TOR202', 'TOR203');
const maps = minor('Maps', 'GEO110', 'GEO210', 'GEO301', 'GEO302', 'TOR201', 'TOR202', 'TOR203');
const tags = [degree, other, tourism, maps].flatMap(({ groups }) => groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses)));
const catalog = withPlaceholders({ degrees: [degree, other], minors: [tourism, maps], courses: Object.fromEntries(tags.map((tag) => [tag, [tag, 3]])) });
const offered = {
  term: '202720', rules: [[]],
  courses: Array.from(new Set(tags), (tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Co-Education Classes', open: true, rules: 0 }] })),
};
const student = { campus: 'female', college: 'humanities', year: 2 };
const own = studiedDegree(degree, catalog, { track: 'Urban Planning', minor: 'Tourism' });
const needs = (passed, taking = [], of = own) => remainingNeeds({ degree: of, catalog, offered, student, passed: new Set(passed), taking });
const listed = (section) => section?.courses.map(({ tag }) => tag);
const find = (sections, title) => sections.find((section) => section.title === title);

test('a concentration comes with its own electives', () => {
  assert.deepEqual(tracksOf(degree).map(({ name, groups }) => [name, groups.length]), [['Urban Planning', 2], ['Geoinformatics', 1]]);
  assert.equal(listedHours(own), 48);
  assert.ok(suggestionOrder(needs([]), new Set()).some(({ tag }) => tag === 'GEO301'));
  // Nothing is suggested from one until there is a choice.
  const undecided = studiedDegree(degree, catalog, { track: '', minor: '' });
  assert.ok(!suggestionOrder(needs([], [], undecided), new Set()).some(({ tag }) => /^(GEO3|GEO4|TOR)/.test(tag)));
});

test('a minor fills the place that the degree leaves for it', () => {
  // Most of the other one is the major itself.
  assert.deepEqual(minorsFor(degree, catalog).map(({ name }) => name), ['Tourism']);
  assert.deepEqual(minorsFor(other, catalog), []);
  assert.deepEqual(listed(find(needs([]), 'Tourism minor')), ['TOR201', 'TOR202', 'TOR203']);
});

test('free electives come from other subjects, after everything else', () => {
  // The most common first, and nothing from the student's own subjects.
  assert.deepEqual(electivesFor(degree, catalog), ['NUTR100', 'PSYC100', 'FCH101', 'FCH102', 'KOR101', 'KOR102', 'MSC200', 'PHED201', 'PHI101']);
  // Psychology and the languages can still count for general education.
  assert.deepEqual(listed(find(needs([]), 'Free electives')), ['NUTR100', 'MSC200', 'PHED201', 'PHI101']);
  assert.deepEqual(listed(find(needs(['GEO200']), 'Free electives')), ['NUTR100', 'PSYC100', 'MSC200', 'PHED201', 'PHI101']);
  const passed = ['GEO301', 'GEO302'];
  assert.deepEqual(suggestionOrder(needs(passed), new Set(passed)).map(({ tag }) => tag).slice(-2), ['NUTR100', 'MSC200']);

  const line = (sections) => courseLists(sections, [])[0].now.find(({ title }) => title === 'Free electives');
  assert.deepEqual([line(needs([])).label, line(needs([])).several], ['Choose 2', true]);
  assert.deepEqual([line(needs(['FREE_A'])).label, line(needs(['FREE_A'])).several], ['Choose one', false]);
  assert.equal(line(needs(['FREE_A', 'FREE_B'])), undefined);
  // What is in the week already counts too.
  assert.equal(find(needs([], ['NUTR100']), 'Free electives').hoursLeft, 3);
});

test('finished electives and minors can be ticked without naming them', () => {
  assert.deepEqual(placeholdersOf(block('Free electives', 5)), ['FREE_A', 'FREE_B']);
  assert.equal(placeholdersOf(block('Minor', 18)).length, 6);
  assert.deepEqual(placeholdersOf(block('Free electives', 3, 'PSYC100')), []);
  assert.deepEqual(catalog.courses.FREE_B, ['Free elective 2', 3]);
});

test('another language does not undo the one that is finished', () => {
  const languages = (...courses) => courseLists(needs(...courses), []).flatMap(({ now, later }) => [...now, ...later]).find(({ title }) => title === 'Languages');
  assert.equal(languages(['FCH101', 'FCH102']), undefined);
  assert.equal(languages(['FCH101', 'FCH102'], ['KOR101']), undefined);
  assert.deepEqual(languages(['FCH101'], ['KOR101']).courses.map(({ tag }) => tag), ['FCH102']);
});

test('a language only counts once both halves are done', () => {
  const theme = (title, ...courses) => block(title, 3, ...courses);
  const degree = { ...tourism, groups: [{ title: 'General Education', hours: 9, blocks: [
    theme('Social Sciences', 'PSYC100'), theme('Humanities', 'PHI101'), theme('Health', 'NUTR100'),
    { ...block('Languages', 6, 'FCH101', 'KOR101', 'FCH102', 'KOR102'), oneSubject: true },
  ] }] };
  const section = (...passed) => remainingNeeds({ degree, catalog, offered, student, passed: new Set(passed) })[0];
  const suggested = (...passed) => suggestionOrder(remainingNeeds({ degree, catalog, offered, student, passed: new Set(passed) }), new Set(passed)).map(({ tag }) => tag);
  assert.equal(section('PSYC100', 'PHI101').hoursLeft, 3);
  assert.equal(section('FCH101').hoursLeft, 6);
  assert.equal(section('PSYC100', 'PHI101', 'FCH101').hoursLeft, 3);
  assert.equal(section('PSYC100', 'FCH101', 'FCH102'), undefined);
  assert.equal(section('PSYC100', 'PHI101', 'NUTR100'), undefined);
  // Nobody is signed up for a language, but one that is started gets finished.
  assert.deepEqual(suggested().sort(), ['NUTR100', 'PHI101', 'PSYC100']);
  assert.ok(section().courses.some(({ tag }) => tag === 'FCH101'));
  assert.deepEqual(suggested('PSYC100', 'FCH101'), ['FCH102']);
});

test('a course that does not fit is replaced by the next one', async () => {
  const at = (course, day, seats = 5) => ({ crn: course, course_tag: course, title: course, credit_hours: 3, seats_available: seats, campus: 'Co-Education Classes', schedule_type: 'Lecture', links: [], restrictions: [], instructors: [], linked: false, sequence: '01', meetings: [{ kind: 'class', days: [day], start: 600, end: 675, start_date: '2027-01-04', end_date: '2027-04-30' }] });
  // Nutrition is at the same time as the course that is already in the week.
  const days = { GEO210: 1, NUTR100: 1, MSC200: 2, PHED201: 3, PHI101: 4 };
  const passed = new Set(['GEO110', 'GEO200', 'GEO301', 'GEO302', 'GEO401', 'FCH101', 'FCH102', 'PSYC100', ...tourism.groups.flatMap(({ blocks }) => blocks[0].courses)]);
  const request = { degree: own, catalog, offered, student, passed, courses: ['GEO210'], goal: 9 };
  const loadSections = async (courses) => courses.filter((tag) => tag in days).map((tag) => at(tag, days[tag]));
  assert.deepEqual(await fillWeek({ ...request, loadSections }), ['GEO210', 'MSC200', 'PHED201']);
  assert.deepEqual(await fillWeek({ ...request, loadSections, skip: new Set(['MSC200']) }), ['GEO210', 'PHED201', 'PHI101']);
  assert.equal(await fillWeek({ ...request, loadSections: async () => undefined }), undefined);
});

test('the first screen only asks what the degree needs', () => {
  const nothing = { campus: null, since: null, track: null, minor: null, passed: null };
  const known = { ...nothing, campus: 'female', since: 2024 };
  const ask = (answers) => nextQuestion({ ...known, ...answers }, degree, catalog);
  assert.equal(nextQuestion(nothing, undefined, catalog), 'campus');
  assert.equal(ask({ since: null }), 'since');
  assert.equal(nextQuestion(known, undefined, catalog), 'major');
  assert.equal(ask({}), 'track');
  assert.equal(ask({ track: '' }), 'minor');
  assert.equal(ask({ track: 'Urban Planning', minor: 'Tourism' }), 'passed');
  assert.equal(ask({ track: 'Urban Planning', minor: 'Tourism', passed: [] }), null);
  assert.equal(nextQuestion(known, other, catalog), 'passed');
  // Later questions wait for the ones they depend on.
  assert.equal(reachable('passed', 'major'), 'major');
  assert.equal(reachable('since', 'major'), 'since');
});

test('the themes of the real plans are complete', () => {
  for (const year of CATALOG_YEARS) {
    const real = JSON.parse(readFileSync(new URL(`../src/generated/degrees${year === CURRENT_CATALOG ? '' : `-${year}`}.json`, import.meta.url), 'utf8'));
    for (const { name, groups } of real.degrees) {
      for (const { blocks } of groups.filter(({ title, hours }) => title === 'General Education' && hours)) {
        assert.ok(blocks.every(({ title }) => title), `${year} ${name}`);
        for (const { hours, courses } of blocks.filter(({ oneSubject }) => oneSubject)) {
          assert.ok(hours === 6 && courses.length >= 8, `${year} ${name}`);
        }
      }
    }
  }
});

test('every concentration and minor of the real plans can be chosen', () => {
  for (const year of CATALOG_YEARS) {
    const real = JSON.parse(readFileSync(new URL(`../src/generated/degrees${year === CURRENT_CATALOG ? '' : `-${year}`}.json`, import.meta.url), 'utf8'));
    for (const major of real.degrees) {
      const tracks = tracksOf(major);
      assert.notEqual(tracks.length, 1, `${year} ${major.name} has a choice of one`);
      assert.equal(new Set(tracks.map(({ name }) => name)).size, tracks.length);
      for (const { name } of tracks) {
        const chosen = studiedDegree(major, real, { track: name, minor: null });
        assert.ok(chosen.groups.every(({ track }) => !track));
        assert.ok(Math.abs(listedHours(chosen) - major.credits) <= 12, `${year} ${major.name}, ${name}: ${listedHours(chosen)} of ${major.credits}`);
      }
      const needsMinor = major.groups.some(({ blocks }) => blocks.some(({ title, courses }) => title === 'Minor' && !courses.length));
      const minors = minorsFor(major, real);
      assert.equal(minors.length > 10, needsMinor, `${year} ${major.name}`);
      for (const { name } of minors) {
        const chosen = studiedDegree(major, real, { track: null, minor: name });
        assert.equal(listedHours(chosen), listedHours(major), `${year} ${major.name}, ${name}`);
      }
    }
  }
});
