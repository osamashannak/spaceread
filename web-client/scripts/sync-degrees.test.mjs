import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDegree, parseIndex, syncDegrees } from './sync-degrees.mjs';

const row = (tag, title, hours = 3) => `<tr><td style="width:100px">${tag}</td><td><a href="#">${title}</a></td><td style="text-align:right">${hours}</td></tr>`;
const table = (title, ...rows) => `<table class="table"><thead><tr><th colspan="2">${title} </th><th>Credit Hours</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
const page = (...parts) => `<h4>Program Objectives</h4><h4>Required Credit Hours : minimum 120 hours</h4>${parts.join('<br />')}`;
const groups = (...parts) => parseDegree(page(...parts)).groups;

test('the index lists degrees by college and skips minors', () => {
  const link = (slug, name) => `<li><a href="/en/catalog/undergraduate/programs/${slug}.shtml" title="..." class="details">${name}</a></li>`;
  assert.deepEqual(parseIndex(`
    ${link('bachelor-of-menu', 'In the menu')}
    <h2>College of Law</h2>${link('bachelor-of-law', 'Bachelor of Law')}${link('minor-in-law', 'Minor in Law')}
    <h2>College of Medicine and Health Sciences</h2>${link('doctor-of-medicine', 'Doctor of Medicine')}`), [
    { id: 'bachelor-of-law', name: 'Bachelor of Law', college: 'law' },
    { id: 'doctor-of-medicine', name: 'Doctor of Medicine', college: 'medicine' },
  ]);
});

test('required lists, choices and shared general education hours', () => {
  const { credits, courses, groups: parsed } = parseDegree(page(
    '<h4>General Education (Req. CH: 21)</h4>', table('Theme 1: UAE National Identity (3 hours)', row('GEEM110', 'Contemporary Emirati Studies')),
    '<h4>Students shall register 6 CH from the 6 following themes (a maximum of 3 CH from each theme)</h4>',
    table('Theme 7: Humanities (3 hours)', row('PHI101', 'Philosophy'), row('HIS105', 'Heritage &amp; Culture<sup>1</sup>')),
    '<h4>Major Electives (Req. CH: 6)</h4>', table('Students should select two courses from the list below: (6 hours)', row('LAW1', 'Not a course'), row('PRVT401', 'A'), row('PRVT402', 'B'), row('PRVT403', 'C')),
    '<h4>Free Elective</h4>', table('Free Elective (12 hours)'),
  ));
  assert.equal(credits, 120);
  assert.deepEqual(courses.HIS105, ['Heritage & Culture', 3]);
  assert.deepEqual(parsed, [
    { title: 'General Education', blocks: [{ title: 'UAE National Identity', hours: 3, courses: ['GEEM110'] }] },
    { title: 'General Education', blocks: [{ title: 'Humanities', hours: 3, courses: ['PHI101', 'HIS105'] }] },
    { title: 'Major Electives', blocks: [{ title: '', hours: 6, courses: ['PRVT401', 'PRVT402', 'PRVT403'] }] },
    { title: 'Free Elective', blocks: [{ title: 'Free electives', hours: 12, courses: [] }] },
  ]);
});

test('notes about either of a few courses are kept', () => {
  const note = (text) => `<tr><td colspan="3"><div class="exception">1 : ${text}</div></td></tr>`;
  const { either } = parseDegree(page(
    '<h4>College Requirements</h4>', table('Required Courses (3 hours)', row('CHEM111', 'Chemistry'), row('BIOC100', 'Biology'), note('Either CHEM 111 or BIOC 100 or PHYS 105 should be taken')),
    '<h4>Internship</h4>', table('Internship', row('ENTR415', 'Startup'), row('GBUS460', 'Internship'), note('Student should either take ENTR 415 or GBUS 460')),
    note('ELEC 485 and ELEC 490 are required in two different summers OR both in any of the regular semesters'),
  ));
  assert.deepEqual(either, [['CHEM111', 'BIOC100', 'PHYS105'], ['ENTR415', 'GBUS460']]);
});

test('general education areas follow the rule above them', () => {
  const [, pool] = parseDegree(page(
    '<h4>General Education Requirements</h4>', table('Theme 1: Identity (3 hours)', row('GEEM110', 'Emirati Studies')),
    '<h4>Students shall register 6 CH from the 3 following themes (a maximum of 3 CH from each theme, except theme 11, where all 6 CHs should be taken for a particular language)</h4>',
    table('Theme 7: Humanities (3 hours)', row('PHI101', 'Philosophy'), row('HIS105', 'History')),
    table('Theme 10: Health and Wellness', row('NUTR100', 'Nutrition'), row('PHED201', 'Fitness'), row('SLP101', 'Speech')),
    table('Theme 11: Cultural Diversity (3 hours)', row('CHIN101', 'Chinese 1'), row('CHIN102', 'Chinese 2'), row('KOR101', 'Korean 1'), row('KOR102', 'Korean 2')),
  )).groups;
  assert.equal(pool.hours, 6);
  assert.deepEqual(pool.blocks.map(({ hours, oneSubject }) => [hours, oneSubject]), [[3, undefined], [3, undefined], [6, true]]);
});

test('concentrations are separate from what everyone needs', () => {
  const required = (tag) => table('Required Courses (3 hours)', row(tag, tag));
  const parsed = groups(
    '<h4>Concentration Requirements</h4>', table('Students should take one of the following concentrations: (6 hours)'),
    '<h4>Concentration 1: Statistics (Req. CH: 9)</h4>', required('STAT401'), '<h4>Statistics Elective Courses</h4>', required('STAT402'),
    '<h4>2- Gifted and Talented</h4>', required('SPED401'),
    '<h4>Supporting Requirements</h4>', required('MATH105'), '<h4>FinTech Concentration</h4>', required('FINC401'),
  );
  assert.deepEqual(parsed.map(({ title, track }) => [title, track ?? false]), [
    ['Concentration 1: Statistics', true], ['Statistics Elective Courses', true], ['Gifted and Talented', true],
    ['Supporting Requirements', false], ['FinTech Concentration', true],
  ]);
});

test('hours shared by several lists are kept together', () => {
  const basket = (tag) => table('A student must complete 6 credit hours (not necessarily from one basket) (6 hours)', row(tag, tag), row(`${tag.slice(0, -1)}9`, 'x'));
  const parsed = groups(
    '<h4>CE Electives</h4>', table('A student must complete 6 credit hours from the following baskets (6 hours)'),
    '<h4>CE Electives: Structures</h4>', basket('CIVL401'), '<h4>CE Electives: Water</h4>', basket('CIVL411'),
    '<h4>Elective Courses: (3 Cr. Hrs.)</h4>', table('Cluster 1: Trade (Must take 3)', row('ECON401', 'A')), table('Cluster (2) Growth (Must take 3)', row('ECON402', 'B')),
  );
  assert.deepEqual(parsed.map(({ title, hours, blocks }) => [title, hours, blocks.map((b) => b.title)]), [
    ['CE Electives', 6, ['Structures', 'Water']], ['Elective Courses', 3, ['Cluster 1: Trade', 'Cluster 2 Growth']],
  ]);
});

test('a page without requirements stops the import', async () => {
  assert.throws(() => parseDegree('<h1>404</h1>'), /no requirements/);
  const index = '<h2>College of Law</h2><a href="/undergraduate/programs/bachelor-of-law.shtml">Bachelor of Law</a>';
  await assert.rejects(syncDegrees(async (url) => (url.endsWith('index.shtml') ? index : page())), /bachelor-of-law/);
});
