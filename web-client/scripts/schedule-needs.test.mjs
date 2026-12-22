import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingPrerequisites } from '../src/lib/schedule/prerequisites.ts';
import { describeOffered, remainingNeeds, suggestionOrder } from '../src/lib/schedule/needs.ts';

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
  assert.deepEqual(order, ['PRVT113', 'PUBL401', 'GEEM110', 'PUBL411', 'GEIT113', 'PHED101', 'PHI101']);
  assert.deepEqual(suggestionOrder(needs([]), new Set()).map(({ tag }) => tag), ['PRVT113', 'GEEM110', 'GEIT113', 'PHED101', 'PHI101', 'PUBL401', 'PUBL411']);
  assert.ok(suggestionOrder(needs(['PRVT113']), new Set(['PRVT113'])).slice(0, 2).some(({ tag }) => tag === 'PRVT214'));
  assert.deepEqual(suggestionOrder([], null), []);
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

test('a lab waits until its lecture can be taken', () => {
  const prerequisites = {
    PHYS140: 'PHYS110&PHYS135', PHYS110: 'PHYS105', PHYS135: 'PHYS105', PETE520: 'PETE315&PETE519', BIOL114: '(BIOC205|BIOL105)',
    ISEC322: 'ISEC312&ISEC324', ISEC324: 'ISEC322', CSBP221: 'CSBP121&CSBP219', CSBP319: 'CSBP219',
  };
  const tags = [...Object.keys(prerequisites), 'PHYS105', 'BIOL105'];
  const courses = tags.map((tag) => ({ tag, title: tag, credit_hours: 3, options: [{ campus: 'Online', open: true, rules: 0 }], prerequisites: prerequisites[tag] }));
  const describe = (tag, ...passed) => {
    const { missing, together, labs } = describeOffered(courses.find((course) => course.tag === tag), { ...offered, courses }, {}, new Set(passed));
    return { missing, together, labs };
  };
  assert.deepEqual(describe('PHYS140', 'PHYS135'), { missing: [['PHYS105']], together: [], labs: [] });
  assert.deepEqual(describe('PHYS140', 'PHYS105', 'PHYS135'), { missing: [], together: ['PHYS110'], labs: [] });
  // The lecture isn't offered, so it can't be taken in the same semester.
  assert.deepEqual(describe('PETE520', 'PETE315'), { missing: [['PETE519']], together: [], labs: [] });
  // Another course counts instead of the lecture.
  assert.deepEqual(describe('BIOL114', 'BIOC205'), { missing: [], together: [], labs: [] });
  // These list each other as prerequisites.
  assert.deepEqual(describe('ISEC322', 'ISEC312'), { missing: [], together: [], labs: ['ISEC324'] });
  assert.deepEqual(describe('ISEC324', 'ISEC312'), { missing: [], together: ['ISEC322'], labs: [] });
  assert.deepEqual(describe('ISEC324'), { missing: [['ISEC312']], together: [], labs: [] });
  // The class schedule doesn't mention this lecture.
  assert.deepEqual(describe('CSBP221', 'CSBP121', 'CSBP219'), { missing: [], together: ['CSBP319'], labs: [] });
});

test('required lists with a few alternatives still count as required', () => {
  const engineering = { ...degree, groups: [{ title: 'College Requirements', blocks: [block('', 9, 'PRVT113', 'PRVT214', 'PRVT302', 'PUBL401')] }] };
  const list = (passed) => remainingNeeds({ degree: engineering, catalog, offered, student: {}, passed: new Set(passed) });
  assert.deepEqual(list([]).map(({ title, hoursLeft }) => [title, hoursLeft]), [['For your major', 9]]);
  assert.deepEqual(list(['PRVT113', 'PRVT214', 'PUBL401']), []);
});

test('every real degree produces a usable list', () => {
  const real = JSON.parse(readFileSync(new URL('../src/generated/degrees.json', import.meta.url), 'utf8'));
  const everything = {
    ...offered, rules: [[]],
    courses: Object.entries(real.courses).map(([tag, [title, credit_hours]]) => ({ tag, title, credit_hours, options: [{ campus: 'Online', open: true, rules: 0 }] })),
  };
  const colleges = new Set(['agriculture', 'business', 'computing', 'education', 'engineering', 'humanities', 'law', 'medicine', 'science']);
  assert.ok(real.degrees.length >= 50);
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
