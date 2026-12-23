import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingPrerequisites } from '../src/lib/schedule/prerequisites.ts';
import { courseLists } from '../src/lib/schedule/entries.ts';
import { CATALOG_YEARS, CURRENT_CATALOG, findDegree, updateCodes, withoutInternships } from '../src/lib/schedule/catalogs.ts';
import { listedHours } from './sync-degrees.mjs';
import { alternativesIn, canTakeNow, describeOffered, groupChoices, isReadyFor, isTooEarly, remainingNeeds, suggestionOrder, wholeArea } from '../src/lib/schedule/needs.ts';

const readCatalog = (year) => JSON.parse(readFileSync(new URL(`../src/generated/degrees${year === CURRENT_CATALOG ? '' : `-${year}`}.json`, import.meta.url), 'utf8'));
const catalogs = CATALOG_YEARS.map((year) => [year, readCatalog(year)]);

const missing = (expression, ...passed) => missingPrerequisites(expression, new Set(passed));

test('prerequisites are read with their groups', () => {
  assert.deepEqual(missing(undefined), []);
  assert.deepEqual(missing('CSBP219'), [['CSBP219']]);
  assert.deepEqual(missing('CSBP219', 'CSBP219'), []);
  assert.deepEqual(missing('(MATH105|MATH115)&PHYS105'), [['MATH105', 'MATH115'], ['PHYS105']]);
  assert.deepEqual(missing('(MATH105|MATH115)&PHYS105', 'MATH115'), [['PHYS105']]);
  assert.deepEqual(missing('PRVT211|(PRVT2151&PRVT2152)', 'PRVT2151', 'PRVT2152'), []);
  assert.deepEqual(missing('PRVT211|(PRVT2151&PRVT2152)'), [['PRVT211']]);
  assert.deepEqual(missing('A100&B100|C100', 'C100'), []);
  assert.deepEqual(missing('MATH105|MATH115|MATH105'), [['MATH105', 'MATH115']]);
  assert.deepEqual(missing('((A100)|(B100))'), [['A100', 'B100']]);
});

test('requirements that cannot be checked are not reported as missing', () => {
  assert.deepEqual(missing('?'), []);
  assert.deepEqual(missing('?|MATH105'), []);
  assert.deepEqual(missing('?&MATH105'), [['MATH105']]);
});

const block = (title, hours, ...courses) => ({ title, hours, courses });
const degree = {
  id: 'law', name: 'Bachelor of Law', college: 'law', credits: 130,
  groups: [
    { title: 'General Education', blocks: [block('UAE National Identity', 3, 'GEEM110'), block('Innovation', 3, 'GEIT113')] },
    { title: 'General Education', hours: 6, blocks: [block('Humanities', 3, 'PHI101', 'HIS105'), block('Natural Sciences', 3, 'BIOC100'), block('Health', 3, 'PHED101')] },
    { title: 'Major Requirements', blocks: [block('', 9, 'PRVT113', 'PRVT214', 'PRVT302')] },
    { title: 'Internship', blocks: [block('', 6, 'PRVT495')] },
    { title: 'Elective Courses', blocks: [block('Arabic Group', 3, 'PUBL401', 'PUBL402')] },
    { title: 'Specialization Electives', hours: 3, blocks: [block('Group 1', 3, 'PUBL411'), block('Group 2', 3, 'PUBL412')] },
    { title: 'Commercial Track', track: true, blocks: [block('', 3, 'PRVT450')] },
    { title: 'Free Elective', blocks: [block('Free electives', 3)] },
  ],
};
const tags = degree.groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses));
const catalog = { degrees: [degree], courses: Object.fromEntries(tags.map((tag) => [tag, [tag, tag === 'PRVT495' ? 6 : 3]])) };
const course = (tag, overrides = {}) => ({
  tag, title: tag === 'PRVT495' ? 'Internship' : tag, credit_hours: catalog.courses[tag][1],
  options: [{ campus: 'Co-Education Classes', open: true, rules: 0 }], ...overrides,
});
const rules = [
  [],
  [{ kind: 'class_year', allowed: false, values: [{ name: 'First Year' }] }],
  [{ kind: 'campus', allowed: true, values: [{ name: 'Female_Campus' }] }],
];
const changes = {
  PRVT214: { prerequisites: 'PRVT113' },
  PRVT302: { prerequisites: 'PRVT214' },
  GEIT113: { options: [{ campus: 'Male_Campus', open: true, rules: 1 }, { campus: 'Female_Campus', open: true, rules: 2 }] },
  HIS105: { options: [{ campus: 'Male_Campus', open: false, rules: 0 }] },
};
const offered = {
  terms: [], term: '202720', updated_at: '', rules,
  courses: tags.filter((tag) => tag !== 'BIOC100').map((tag) => course(tag, changes[tag])),
};
const needs = (passed, student = { campus: 'male', college: 'law', year: 2 }) =>
  remainingNeeds({ degree, catalog, offered, student, passed: passed && new Set(passed) });
const find = (sections, title) => sections.find((section) => section.title === title);
const listed = (section) => section.courses.map(({ tag }) => tag);

test('a new student sees everything, with what they can take first', () => {
  const sections = needs([]);
  assert.deepEqual(sections.map(({ kind }) => kind), ['required', 'general', 'general', 'choice', 'choice', 'track', 'free']);
  const required = find(sections, 'For your major');
  assert.deepEqual(listed(required), ['PRVT113', 'PRVT495', 'PRVT214', 'PRVT302']);
  assert.deepEqual(required.courses[2].missing, [['PRVT113']]);
  assert.equal(required.hoursLeft, 15);
  assert.equal(required.all, true);
  assert.equal(find(sections, 'Free electives').hoursLeft, 3);
});

test('passed courses are removed and lists that are done disappear', () => {
  const sections = needs(['PRVT113', 'PHI101', 'PUBL402', 'PUBL411', 'GEEM110', 'GEIT113']);
  const required = find(sections, 'For your major');
  assert.deepEqual(required.courses.filter(({ missing }) => !missing.length).map(({ tag }) => tag), ['PRVT214', 'PRVT495']);
  const choices = find(sections, 'General education choices');
  assert.equal(choices.hoursLeft, 3);
  assert.deepEqual(listed(choices), ['PHED101']);
  assert.deepEqual(choices.notOffered, ['BIOC100']);
  assert.equal(find(sections, 'General education'), undefined);
  assert.equal(find(sections, 'Elective Courses: Arabic Group'), undefined);
  assert.equal(find(sections, 'Specialization Electives'), undefined);
});

test('lists that share their hours are shown as one', () => {
  const electives = find(needs([]), 'Specialization Electives');
  assert.equal(electives.hoursLeft, 3);
  assert.deepEqual(electives.courses.map(({ tag, list }) => [tag, list]), [['PUBL411', 'Group 1'], ['PUBL412', 'Group 2']]);
});

test('campus and year decide what is offered', () => {
  const general = (student) => find(needs([], student), 'General education').courses.find(({ tag }) => tag === 'GEIT113');
  assert.equal(general({ campus: 'male', year: 1 }).restriction, 'year');
  assert.equal(general({ campus: 'male', year: 1 }).years, '2nd year and up');
  assert.equal(general({ campus: 'male', year: 2 }).restriction, null);
  assert.equal(general({ campus: 'female', year: 1 }).restriction, null);
  const choices = (student) => find(needs([], student), 'General education choices');
  assert.deepEqual(choices({ campus: 'female' }).notOffered, ['HIS105', 'BIOC100']);
  assert.equal(choices({ campus: 'male' }).courses.find(({ tag }) => tag === 'HIS105').open, false);
});

test('skipping passed courses says nothing about prerequisites', () => {
  assert.ok(needs(null).every(({ courses }) => courses.every(({ missing }) => !missing.length)));
});

test('suggestions are ready to take, mixed, and leave out internships', () => {
  const order = suggestionOrder(needs([]), null).map(({ tag }) => tag);
  assert.deepEqual(order, ['PRVT113', 'PUBL401', 'GEEM110', 'PUBL411', 'GEIT113', 'PHED101', 'PHI101', 'PUBL402']);
  assert.deepEqual(suggestionOrder(needs([]), new Set()).map(({ tag }) => tag), ['PRVT113', 'GEEM110', 'GEIT113', 'PHED101', 'PHI101', 'PUBL401', 'PUBL411', 'PUBL402']);
  assert.ok(suggestionOrder(needs(['PRVT113']), new Set(['PRVT113'])).slice(0, 2).some(({ tag }) => tag === 'PRVT214'));
  assert.deepEqual(suggestionOrder([], null), []);
});

test('advanced courses are too early for someone who only passed the first ones', () => {
  assert.equal(isTooEarly('FDSC454', new Set()), true);
  assert.equal(isTooEarly('CSBP119', new Set()), false);
  assert.equal(isTooEarly('CSBP219', new Set(['CSBP119'])), false);
  assert.equal(isTooEarly('CSBP319', new Set(['CSBP119'])), true);
  // Nothing is known about someone who skipped the question.
  assert.equal(isTooEarly('FDSC454', null), false);
});

test('a lab goes with its lecture instead of after it', () => {
  const courses = { PHYS135: ['Physics Lab I', 1], CHEM115: ['Chemistry Lab', 1], MATH105: ['Calculus I', 3], CHEM113: ['Chemistry', 3], PHYS105: ['Physics I', 3] };
  const list = Object.keys(courses);
  const science = { ...degree, groups: [{ title: 'College Requirements', blocks: [{ title: '', hours: 11, courses: list }] }] };
  const request = {
    degree: science, catalog: { courses, degrees: [science] }, student: {},
    offered: { ...offered, courses: list.map((tag) => ({ tag, title: courses[tag][0], credit_hours: courses[tag][1], options: [{ campus: 'Online', open: true, rules: 0 }], prerequisites: { PHYS135: 'PHYS105', CHEM115: 'CHEM113' }[tag] })) },
  };
  const suggested = (passed) => suggestionOrder(remainingNeeds({ ...request, passed }), passed).map(({ tag }) => tag);
  const first = suggested(new Set());
  assert.deepEqual([...first].sort(), ['CHEM113', 'MATH105', 'PHYS105', 'PHYS135']);
  assert.equal(first.indexOf('PHYS135'), first.indexOf('PHYS105') + 1);
  assert.ok(suggested(new Set(['PHYS105'])).includes('PHYS135'));
  const lab = (passed) => remainingNeeds({ ...request, passed: new Set(passed) })[0].courses.find(({ tag }) => tag === 'PHYS135');
  assert.deepEqual([lab([]).missing, lab([]).together], [[], ['PHYS105']]);
  assert.deepEqual(lab(['PHYS105']).together, []);
});

const describeWith = (prerequisites, corequisites = {}) => {
  const tags = new Set([...Object.keys(prerequisites), ...Object.keys(corequisites)]);
  const courses = [...tags].map((tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }], prerequisites: prerequisites[tag], corequisites: corequisites[tag] }));
  return (tag, ...passed) => {
    const { missing, together } = describeOffered(courses.find((course) => course.tag === tag), { ...offered, courses }, {}, new Set(passed));
    return missing.length ? { needs: missing.map((options) => options.join(' or ')) } : { with: together };
  };
};

test('a lab waits until its lecture can be taken', () => {
  const describe = describeWith({
    PHYS105: undefined, PHYS110: 'PHYS105', PHYS135: 'PHYS105', PHYS140: 'PHYS110&PHYS135', PETE520: 'PETE315&PETE519',
    CSBP219: undefined, CSBP319: 'CSBP219', CSBP221: 'CSBP121&CSBP219', ELEC370: undefined, ELEC375: 'ELEC310&ELEC370', ELEC395: 'ELEC375',
  });
  assert.deepEqual(describe('PHYS140', 'PHYS135'), { needs: ['PHYS105'] });
  assert.deepEqual(describe('PHYS140', 'PHYS105', 'PHYS135'), { with: ['PHYS110'] });
  // The lecture isn't offered, so it can't be taken in the same semester.
  assert.deepEqual(describe('PETE520', 'PETE315'), { needs: ['PETE519'] });
  // The class schedule doesn't mention this lecture.
  assert.deepEqual(describe('CSBP221', 'CSBP121', 'CSBP219'), { with: ['CSBP319'] });
  // A lab that goes with another lab also goes with that one's lecture.
  assert.deepEqual(describe('ELEC395', 'ELEC310'), { with: ['ELEC375', 'ELEC370'] });
});

test('courses can list each other as prerequisites or corequisites', () => {
  const describe = describeWith({ ISEC322: 'ISEC312&ISEC324', ISEC324: 'ISEC322' }, { NUTR320: ['CHEM283', 'NUTR321'], NUTR321: ['CHEM283', 'NUTR320'], CHEM283: [] });
  assert.deepEqual(describe('ISEC322', 'ISEC312'), { with: ['ISEC324'] });
  assert.deepEqual(describe('ISEC324', 'ISEC312'), { with: ['ISEC322'] });
  assert.deepEqual(describe('ISEC324'), { needs: ['ISEC312'] });
  assert.deepEqual(describe('NUTR320'), { with: ['CHEM283', 'NUTR321'] });
  assert.deepEqual(describe('NUTR320', 'CHEM283', 'NUTR321'), { with: [] });
});

test('only as many corequisites as needed are asked for', () => {
  const describe = describeWith({ BIOL105: undefined, BIOL114: '(BIOC205|BIOL105)', CHME300: undefined, PETE290: undefined, CHME330: 'PHYS105&(CHME300|PETE290)' });
  assert.deepEqual(describe('BIOL114', 'BIOC205'), { with: [] });
  assert.deepEqual(describe('BIOL114'), { with: ['BIOL105'] });
  assert.deepEqual(describe('CHME330', 'PHYS105'), { with: ['CHME300'] });
  assert.deepEqual(describe('CHME330', 'PHYS105', 'PETE290'), { with: [] });
  assert.deepEqual(describe('CHME330'), { needs: ['PHYS105'] });
  const listed = describeWith({ NUTR375: undefined, NUTR378: undefined }, { NUTR443: ['NUTR375', 'NUTR378'] });
  assert.deepEqual([listed('NUTR443'), listed('NUTR443', 'NUTR378')], [{ with: ['NUTR375'] }, { with: [] }]);
});

test('courses that need each other are suggested side by side', () => {
  const course = (tag, creditHours, ...together) => ({ tag, title: tag, creditHours, open: true, restriction: null, missing: [], together, either: [] });
  const order = (...courses) => suggestionOrder([{ kind: 'required', title: '', hoursLeft: 30, all: true, courses, notOffered: [] }], new Set(['A300'])).map(({ tag }) => tag);
  assert.deepEqual(order(course('LAB101', 1, 'LEC102'), course('LEC102', 3), course('ONE103', 3, 'TWO104'), course('SIX104', 3), course('TWO104', 1, 'ONE103')), ['LEC102', 'LAB101', 'ONE103', 'TWO104', 'SIX104']);
  // Without its partner, a course can't be registered.
  assert.deepEqual(order(course('ONE103', 3, 'TWO104'), course('SIX104', 3)), ['SIX104']);
});

test('a list that one course completes is a choice between its courses', () => {
  const groups = [
    { title: 'General Education', blocks: [block('Identity', 3, 'GEEM110'), block('Sustainability', 3, 'GESU121', 'CIVL290'), block('Languages', 3, 'CHIN101', 'FCH101', 'GER101', 'KOR101')] },
    { title: 'General Education', hours: 3, blocks: [block('Humanities', 3, 'PHI101', 'HIS105'), block('Health', 3, 'PHED101')] },
    { title: 'Elective Courses', blocks: [block('', 6, 'LNG401', 'LNG402', 'LNG403')] },
  ];
  const list = groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses));
  const engineering = { ...degree, groups };
  const request = {
    degree: engineering, student: {}, catalog: { degrees: [engineering], courses: Object.fromEntries(list.map((tag) => [tag, [tag, 3]])) },
    offered: { ...offered, courses: list.map((tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }] })) },
  };
  const sections = (passed, taking) => remainingNeeds({ ...request, passed: new Set(passed), taking });
  const show = (section) => section.courses.map(({ tag, either }) => [tag, ...either].join(' or '));
  const [general, choices, electives] = sections([]);
  assert.deepEqual([general.title, general.hoursLeft, show(general)], ['General education', 6, ['GEEM110', 'GESU121 or CIVL290', 'CIVL290 or GESU121']]);
  // Three of these hours are for a language, and three for either of the other areas.
  assert.deepEqual([choices.title, choices.hoursLeft], ['General education choices', 6]);
  assert.deepEqual(choices.courses.map(({ tag, list }) => `${tag} ${list}`), ['CHIN101 Languages', 'FCH101 Languages', 'GER101 Languages', 'HIS105 Humanities', 'KOR101 Languages', 'PHED101 Health', 'PHI101 Humanities']);
  assert.deepEqual(show(electives), ['LNG401', 'LNG402', 'LNG403']);
  assert.deepEqual(show(sections(['LNG402']).at(-1)), ['LNG401 or LNG403', 'LNG403 or LNG401']);
  assert.equal(find(sections(['CIVL290', 'GEEM110']), 'General education'), undefined);
  const together = (section) => groupChoices(section.courses).map((group) => [group[0].list, ...group.map(({ tag }) => tag)].filter(Boolean).join(' '));
  assert.deepEqual(together(general), ['GEEM110', 'Sustainability GESU121 CIVL290']);
  assert.deepEqual(together(choices), ['Languages CHIN101 FCH101 GER101 KOR101', 'Humanities HIS105 PHI101', 'Health PHED101']);
  assert.deepEqual(together(electives), ['LNG401', 'LNG402', 'LNG403']);

  // Courses picked for this semester complete their list too, without counting as passed.
  const suggested = (taking) => suggestionOrder(sections(['A300'], taking), new Set(['A300']), taking).map(({ tag }) => tag);
  assert.ok(suggested([]).indexOf('GESU121') > suggested([]).indexOf('GEEM110'));
  assert.deepEqual(suggested(['GESU121', 'KOR101', 'PHI101', 'LNG401', 'LNG402']), ['GEEM110']);
  assert.deepEqual(alternativesIn(engineering, request.catalog).map((options) => options.length), [2, 4, 2]);
});

test('both language courses have to be in the same language', () => {
  const list = ['CHIN101', 'CHIN102', 'KOR101', 'KOR102'];
  const languages = { ...degree, groups: [{ title: 'General Education', hours: 6, blocks: [{ ...block('Cultural Diversity', 6, ...list), oneSubject: true }] }] };
  const options = (...passed) => remainingNeeds({
    degree: languages, student: {}, passed: new Set(passed), catalog: { degrees: [languages], courses: Object.fromEntries(list.map((tag) => [tag, [tag, 3]])) },
    offered: { ...offered, courses: list.map((tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }], prerequisites: tag.endsWith('2') ? tag.replace('2', '1') : undefined })) },
  }).flatMap(({ courses }) => groupChoices(courses.filter(canTakeNow)).map((group) => group.map(({ tag }) => tag).join(' or ')));
  assert.deepEqual(options(), ['CHIN101 or KOR101']);
  assert.deepEqual(options('KOR101'), ['KOR102']);
  assert.deepEqual(options('KOR101', 'KOR102'), []);
});

test('either of two sciences is enough', () => {
  const courses = { BIOC100: ['Biology', 3], CHEM111: ['Chemistry', 3], MATH105: ['Calculus', 3] };
  const list = Object.keys(courses);
  const computing = { ...degree, groups: [{ title: 'College Requirements', blocks: [{ title: '', hours: 6, courses: list }] }], either: [['CHEM111', 'BIOC100']] };
  const needs = (...passed) => remainingNeeds({
    degree: computing, catalog: { courses, degrees: [computing] }, student: {}, passed: new Set(passed),
    offered: { ...offered, courses: list.map((tag) => ({ tag, title: courses[tag][0], credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }] })) },
  }).flatMap(({ courses }) => courses.map(({ tag, either }) => [tag, ...either].join(' or ')));
  assert.deepEqual(needs().sort(), ['BIOC100 or CHEM111', 'CHEM111 or BIOC100', 'MATH105']);
  assert.deepEqual(needs('CHEM111'), ['MATH105']);
  assert.deepEqual(needs('MATH105').sort(), ['BIOC100 or CHEM111', 'CHEM111 or BIOC100']);
});

test('required lists with a few alternatives still count as required', () => {
  const engineering = { ...degree, groups: [{ title: 'College Requirements', blocks: [block('', 9, 'PRVT113', 'PRVT214', 'PRVT302', 'PUBL401')] }] };
  const list = (passed) => remainingNeeds({ degree: engineering, catalog, offered, student: {}, passed: new Set(passed) });
  assert.deepEqual(list([]).map(({ title, hoursLeft }) => [title, hoursLeft]), [['For your major', 9]]);
  assert.deepEqual(list(['PRVT113', 'PRVT214', 'PUBL401']), []);
});

for (const [year, real] of catalogs) test(`every real degree produces a usable list (${year})`, () => {
  const everything = {
    ...offered, rules: [[]],
    courses: Object.entries(real.courses).map(([tag, [title, credit_hours]]) => ({ tag, title, credit_hours, options: [{ campus: 'Online', open: true, rules: 0 }] })),
  };
  const colleges = new Set(['agriculture', 'business', 'computing', 'education', 'engineering', 'humanities', 'law', 'medicine', 'science']);
  assert.ok(real.degrees.length >= 45);
  for (const entry of real.degrees) {
    assert.ok(colleges.has(entry.college), entry.name);
    const request = { degree: entry, catalog: real, offered: everything, student: { college: entry.college } };
    const sections = remainingNeeds({ ...request, passed: new Set() });
    assert.ok(sections.some(({ kind }) => kind === 'required'), entry.name);
    assert.ok(sections.every(({ title, hoursLeft }) => title && hoursLeft > 0), entry.name);
    assert.ok(suggestionOrder(sections, null).length >= 5, entry.name);
    const all = new Set(entry.groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses)));
    assert.deepEqual(remainingNeeds({ ...request, passed: all }).filter(({ kind }) => kind !== 'free'), [], entry.name);
  }
});

for (const [year, real] of catalogs) test(`an area of general education never gets two courses when one is enough (${year})`, () => {
  const hoursOf = (tag) => real.courses[tag]?.[1] ?? 0;
  const everything = {
    ...offered, rules: [[]],
    courses: Object.keys(real.courses).map((tag) => ({ tag, title: tag, credit_hours: hoursOf(tag) || 3, options: [{ campus: 'Online', open: true, rules: 0 }] })),
  };
  let areas = 0;
  for (const entry of real.degrees) {
    const request = { degree: entry, catalog: real, offered: everything, student: { college: entry.college }, passed: new Set() };
    const needs = remainingNeeds(request);
    const byTag = new Map(needs.flatMap(({ courses }) => courses).map((course) => [course.tag, course]));
    const filled = [];
    for (const course of suggestionOrder(needs, request.passed)) {
      if (!course.either.some((other) => filled.includes(other))) filled.push(course.tag);
    }
    const blocks = entry.groups.filter(({ title }) => title === 'General Education').flatMap(({ blocks }) => blocks);
    for (const { title, hours, courses } of blocks) {
      if (courses.length < 2 || !courses.every((tag) => !hoursOf(tag) || hoursOf(tag) >= hours)) continue;
      areas++;
      const name = `${entry.name}: ${title}`;
      // Whichever one is added, it takes the place of any other.
      for (const tag of courses) {
        const others = courses.filter((other) => other !== tag && byTag.get(other)?.list === byTag.get(tag).list);
        assert.deepEqual(others.filter((other) => !byTag.get(tag).either.includes(other)), [], `${name}, ${tag}`);
      }
      assert.ok(filled.filter((tag) => courses.includes(tag) && byTag.get(tag).list === title).length <= 1, `${name}: ${filled}`);
      const left = remainingNeeds({ ...request, taking: [courses.find(hoursOf)] }).flatMap(({ courses }) => courses);
      assert.deepEqual(left.filter(({ list, tag }) => list === title && courses.includes(tag)), [], name);
    }
  }
  assert.ok(areas > 2 * real.degrees.length, `${areas}`);
});

test('an area shows its other courses too, even when only one has seats', () => {
  const list = ['PSYC100', 'GEO200', 'GEO201', 'CURR103', 'HSR140', 'PHI226'];
  const social = { ...degree, groups: [{ title: 'General Education', hours: 3, blocks: [block('Social Sciences', 3, ...list), block('Health', 3, 'PHED201', 'NUTR100')] }] };
  const course = (tag, open = true, prerequisites) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open, rules: 0 }], prerequisites });
  const needs = remainingNeeds({
    degree: social, student: {}, passed: new Set(), catalog: { degrees: [social], courses: Object.fromEntries([...list, 'PHED201', 'NUTR100'].map((tag) => [tag, [tag, 3]])) },
    offered: { ...offered, courses: [course('PSYC100'), course('GEO200', false), course('CURR103', false), course('GEO201', true, 'GEO200'), course('PHI226', true, 'PHI101'), course('PHED201')] },
  });
  const rows = (...selected) => needs.flatMap(({ courses }) => groupChoices(courses.filter(canTakeNow))).map((group) => wholeArea(group, needs, selected).map(({ tag }) => tag).join(' '));
  assert.deepEqual(rows(), ['PSYC100 CURR103 GEO200 PHI226', 'PHED201']);
  // A full course is still the student's to take, unlike one that needs another first.
  const ready = needs.flatMap(({ courses }) => courses).filter(isReadyFor).map(({ tag }) => tag);
  assert.deepEqual(ready, ['PSYC100', 'PHED201', 'CURR103', 'GEO200']);
  // The next one of two is no choice, unless the student picked it anyway.
  assert.deepEqual(rows('GEO201'), ['PSYC100 CURR103 GEO200 GEO201 PHI226', 'PHED201']);
});

test('the course list has one line for each choice, in two lists', () => {
  const lines = (entries) => entries.map(({ title, label, courses }) => courses.length === 1 ? courses[0].tag : `${title}: ${label}`);
  const [major, general] = courseLists(needs([]), []);
  assert.equal(major.title, 'Your major');
  assert.ok(lines(major.now).includes('PRVT113'));
  assert.ok(lines(major.later).includes('PRVT214'));
  assert.equal(general.title, 'General education');
  // Two areas are needed, and two are offered.
  assert.equal(general.pick, null);
  const withSciences = { ...offered, courses: [...offered.courses, course('BIOC100')] };
  const student = { campus: 'male', college: 'law', year: 2 };
  assert.equal(courseLists(remainingNeeds({ degree, catalog, offered: withSciences, student, passed: new Set() }), [])[1].pick, '2');
});

for (const [year, real] of catalogs) test(`nothing gets lost in the course list, and only what has to wait is at the end (${year})`, () => {
  // Full courses too, and languages that build on each other.
  const everything = {
    ...offered,
    courses: Object.entries(real.courses).map(([tag, [title, hours]], i) => ({
      tag, title, credit_hours: hours, options: [{ campus: 'Co-Education Classes', open: i % 3 > 0, rules: 0 }],
      ...(tag === 'KOR102' && { prerequisites: 'KOR101' }),
    })),
  };
  // Without saying what they've finished, every language course is ready.
  for (const [one, passed] of real.degrees.flatMap((entry) => [[entry, new Set()], [entry, null]])) {
    const all = remainingNeeds({ degree: one, catalog: real, offered: everything, student: { campus: 'female', college: one.college, year: 1 }, passed });
    const lists = courseLists(all, []);
    const listed = new Set(lists.flatMap(({ now, later }) => [...now, ...later]).flatMap(({ courses }) => courses.map(({ tag }) => tag)));
    assert.deepEqual(all.filter(({ kind }) => kind !== 'free').flatMap(({ courses }) => courses).filter(({ tag }) => !listed.has(tag)), [], one.name);
    for (const { now, later } of lists) {
      assert.ok(now.every(({ courses }) => courses.some(isReadyFor)), one.name);
      assert.ok(!later.some(({ courses }) => courses.some(isReadyFor)), one.name);
      const names = now.map(({ title, courses }) => title ?? courses[0].tag);
      assert.equal(new Set(names).size, names.length, one.name);
    }
  }
});

test('the lists of every plan add up to its credit hours', () => {
  // UAEU's own pages are off by a few hours for these.
  const known = ['Political Science', 'Veterinary Medicine', 'Communication Engineering', 'Electrical Engineering', 'Speech Language Pathology'];
  for (const [year, { degrees }] of catalogs) {
    for (const one of degrees) {
      const listed = listedHours(one);
      const tracks = one.groups.some(({ track }) => track);
      assert.ok(known.some((name) => one.name.endsWith(name)) || (tracks ? listed < one.credits : listed === one.credits), `${year} ${one.name}: ${listed} of ${one.credits}`);
    }
  }
});

test('courses of an earlier year get their current code, or are left for the advisor', () => {
  const group = (title, hours, courses, more) => ({ title, blocks: [{ title, hours, courses, ...more }] });
  const current = { degrees: [], courses: { PSYC100: ['Introduction to Psychology', 3], ART200: ['Seminar', 3], HIS200: ['Seminar', 3], MATH105: ['Calculus I', 3] } };
  const earlier = {
    courses: { PSY100: ['Introduction to  Psychology', 3], LIT200: ['Seminar', 3], GEIT112: ['Fourth Industrial Revolution', 3], HSS105: ['Emirates Studies', 3], MATH105: ['Calculus I', 3], OLD101: ['Calculus I', 4], BIO1: ['Biology', 3] },
    degrees: [{
      id: 'a', name: 'A', college: 'science', credits: 27, either: [['PSY100', 'BIO1']],
      groups: [
        group('Major', 12, ['PSY100', 'LIT200', 'MATH105', 'BIO1']),
        group('General Education', 3, ['GEIT112']),
        group('General Education', 3, ['HSS105']),
        group('Electives', 3, ['OLD101', 'BIO1', 'PSY100', 'MATH105']),
        { title: 'Minor', blocks: [{ title: 'Minor', hours: 18, courses: [] }] },
      ],
    }],
  };
  const classes = { terms: [], term: '', updated_at: '', rules: [[]], courses: ['PSYC100', 'MATH105', 'BIO1', 'GEEM110'].map((tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }], ...(tag === 'BIO1' && { prerequisites: '(PSY100|?)&PUBL310&LIT200' }) })) };
  const { degrees: updated, offered: updatedClasses } = updateCodes(earlier, current, classes);
  assert.deepEqual(updated.degrees[0].groups[0].blocks[0].courses, ['PSYC100', 'LIT200', 'MATH105', 'BIO1']);
  assert.deepEqual(updated.degrees[0].either, [['PSYC100', 'BIO1']]);
  // Two current courses are called Seminar, and Calculus has other hours.
  assert.deepEqual(updated.retired, ['LIT200', 'GEIT112', 'OLD101']);
  // Emirates Studies has another name now.
  assert.deepEqual(updated.degrees[0].groups[2].blocks[0].courses, ['GEEM110']);
  assert.equal(updatedClasses.courses.find(({ tag }) => tag === 'BIO1').prerequisites, '(PSYC100|?)&PUBL311&LIT200');
  assert.equal(earlier.degrees[0].groups[0].blocks[0].courses[0], 'PSY100');

  const sections = remainingNeeds({ degree: updated.degrees[0], catalog: updated, offered: classes, student: {}, passed: new Set() });
  assert.deepEqual(sections.flatMap(({ retired }) => retired), ['LIT200']);
  assert.deepEqual(sections.flatMap(({ notOffered }) => notOffered), []);
  assert.deepEqual(sections.filter(({ kind }) => kind === 'free').map(({ title, hoursLeft }) => [title, hoursLeft]), [['Minor', 18]]);
});

test('older plans ask for the English and Emirates courses that are taught now', () => {
  const taught = { 'English Communication': ['GEAE101', 'GEAE102'], 'Emirates Society': ['GEEM110'] };
  for (const [year, plans] of catalogs) {
    const { degrees: updated } = updateCodes(plans, readCatalog(CURRENT_CATALOG), { ...offered, courses: [] });
    assert.ok(!/Introduction/.test(updated.courses.GEAE101[0]), `${year} ${updated.courses.GEAE101[0]}`);
    for (const one of updated.degrees) {
      for (const { title, courses } of one.groups.flatMap(({ blocks }) => blocks)) {
        const [, expected] = Object.entries(taught).find(([area]) => title.endsWith(area)) ?? [];
        assert.ok(!expected || courses.every((tag) => expected.includes(tag)), `${year} ${one.name}: ${title} ${courses}`);
        assert.ok(!courses.includes('GEAE102') || one.id === 'bachelor-of-law', `${year} ${one.name}`);
      }
    }
  }
});

test('a course that UAEU removed is never asked for', () => {
  assert.deepEqual(missingPrerequisites('GEIE222&GEIT112', new Set()), [['GEIE222']]);
  assert.deepEqual(missingPrerequisites('GEIE222&GEIT112', new Set(['GEIE222'])), []);
  const classes = { ...offered, courses: [] };
  for (const [year, plans] of catalogs) {
    const { degrees: updated } = updateCodes(plans, readCatalog(CURRENT_CATALOG), classes);
    for (const one of updated.degrees) {
      const sections = remainingNeeds({ degree: one, catalog: updated, offered: classes, student: {}, passed: new Set() });
      assert.ok(!sections.some(({ retired, notOffered }) => [...retired, ...notOffered].includes('GEIT112')), `${year} ${one.name}`);
      // These only got another code, so they're never listed as unavailable.
      assert.ok(!sections.some(({ notOffered }) => notOffered.includes('HSR120') || notOffered.includes('HSR130')), `${year} ${one.name}`);
      assert.ok(one.name.includes('Medicine') || one.groups.some(({ title }) => title === 'General Education'), `${year} ${one.name}`);
    }
  }
});

test('internships are left out, without asking for something else instead', () => {
  const group = (title, hours, courses, more) => ({ title, ...more, blocks: [{ title: '', hours, courses }] });
  const plans = {
    courses: {
      A101: ['Algebra', 3], A102: ['Analysis', 3], A103: ['Geometry', 3], A490: ['Internship', 6], A495: ['Industrial Training', 3], A415: ['Venture', 6],
      A200: ['International Law', 3], A201: ['Internal Auditing', 3], A202: ['Practicum', 3],
    },
    degrees: [{
      id: 'a', name: 'A', college: 'science', credits: 30, groups: [
        // Only one of the first two is needed.
        group('Major', 9, ['A101', 'A102', 'A490']), group('Internship', 3, ['A495']), group('Experience', 6, ['A490', 'A415']),
        group('Choices', 6, ['A200', 'A201', 'A202', 'A495']), group('Free', 3, []),
      ],
    }],
  };
  const classes = { ...offered, courses: Object.entries(plans.courses).map(([tag, [title, credit_hours]]) => ({ tag, title, credit_hours, options: [], ...(tag === 'A103' && { prerequisites: 'A490&A101' }) })) };
  const result = withoutInternships(plans, { courses: { A202: ['Practicum', 3] }, degrees: [] }, classes);
  assert.deepEqual(result.degrees.degrees[0].groups.map(({ title, blocks }) => [title, blocks[0].hours, blocks[0].courses]), [
    ['Major', 3, ['A101', 'A102']], ['Choices', 6, ['A200', 'A201', 'A202']], ['Free', 3, []],
  ]);
  assert.deepEqual(result.offered.courses.map(({ tag }) => tag), ['A101', 'A102', 'A103', 'A415', 'A200', 'A201', 'A202']);
  assert.equal(result.offered.courses.find(({ tag }) => tag === 'A103').prerequisites, '?&A101');

  for (const [year, real] of catalogs) {
    const everything = { ...offered, courses: Object.entries(real.courses).map(([tag, [title, credit_hours]]) => ({ tag, title, credit_hours, options: [] })) };
    const { degrees: updated } = withoutInternships(real, readCatalog(CURRENT_CATALOG), everything);
    for (const { name, groups } of updated.degrees) {
      const tags = groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses));
      assert.deepEqual(tags.filter((tag) => /internship|industrial training/i.test(real.courses[tag][0])), [], `${year} ${name}`);
      assert.ok(groups.every(({ hours, blocks }) => hours !== 0 && blocks.length && blocks.every((block) => block.hours > 0)), `${year} ${name}`);
    }
  }
});

test('a major is found again in another year, also when it was renamed', () => {
  const [recent, old] = [readCatalog(CURRENT_CATALOG), readCatalog(2023)];
  assert.equal(findDegree('bachelor-of-science-in-cybersecurity', old).id, 'bachelor-of-science-in-information-security');
  assert.equal(findDegree('bachelor-of-science-in-information-security', recent).id, 'bachelor-of-science-in-cybersecurity');
  assert.equal(findDegree('bachelor-of-law', old).id, 'bachelor-of-law');
  assert.equal(findDegree('bachelor-of-science-in-speech-language-pathology', recent), undefined);
  assert.equal(findDegree(null, old), undefined);
});
