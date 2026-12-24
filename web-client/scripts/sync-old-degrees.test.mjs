import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCatalog } from './sync-old-degrees.mjs';

const HOURS = '                              (Required Credit Hours:';
const course = (tag, title, hours = 3) => `${tag.replace(/(?=\\d)/, '      ')}        ${title.padEnd(70)}${hours}`;
const program = (name, credits, ...lines) => [`                    Bachelor of ${name}`, '', '        Description', 'About it.', '', `Degree Requirements:       Total Credit Hours: ${credits}`, ...lines, ''];
const read = (...lines) => parseCatalog(['College of Science', ...lines, 'Description'].join('\n'));
const shape = ({ groups }) => groups.map(({ title, hours, track, blocks }) => [title, hours ?? null, Boolean(track), blocks.map((block) => [block.title, block.hours, block.courses.length])]);

test('areas, free electives and minors are read from the printed catalog', () => {
  const { courses, degrees } = read(...program('Science in Chemistry', 36,
    'General Education (Req. CH:6)', 'Cluster 1: Skills for the Future (Req. Ch:6)',
    'Area 1: Innovation', `${HOURS}3)`, course('GEIE222', 'Innovation & Entrepreneurship'),
    // One without its hours.
    'Area 2: Languages', course('KOR101', 'Korean 1'), course('SPN101', 'Spanish 1'),
    'Chemistry Major (Req. CH:6)', 'Required Courses', `${HOURS}6)`, course('CHEM111', 'General Chemistry I'), course('LW111', 'Law for Chemists'),
    'Minors (Req. CH:18)', 'Minor (1)', `${HOURS}18)`,
    'Free Electives', `${HOURS}6)`));
  assert.equal(degrees.length, 1);
  assert.deepEqual([degrees[0].id, degrees[0].college, degrees[0].credits], ['bachelor-of-science-in-chemistry', 'science', 36]);
  assert.deepEqual(shape(degrees[0])[0], ['General Education', null, false, [['Innovation', 3, 1], ['Languages', 3, 2]]]);
  assert.deepEqual(shape(degrees[0]).slice(1).flatMap(([, , , blocks]) => blocks).map(([title, hours]) => [title, hours]).slice(-2), [['Minor', 18], ['Free electives', 6]]);
  assert.deepEqual(courses.LW111, ['Law for Chemists', 3]);
});

test('the note above the languages is not one of them', () => {
  const { degrees } = read(...program('Science in Chemistry', 6,
    'Students shall register 6 CH from the 2 following themes (a maximum of 3 CH from each theme, except theme 11, where all 6 CHs should be taken for a particular language)',
    'Theme 10: Health', `${HOURS}3)`, course('NUTR100', 'Nutrition'),
    'Theme 11: Cultural Diversity', '(Registering in any of these courses (FCH101, KOR101) should be', 'followed by registering in the relevant complementary course (FCH102,', 'KOR102, respectively)',
    `${HOURS}3)`, course('FCH101', 'French 1'), course('KOR101', 'Korean 1'), course('FCH102', 'French 2'), course('KOR102', 'Korean 2')));
  assert.deepEqual(shape(degrees[0]), [['General Education', 6, false, [['Health', 3, 1], ['Cultural Diversity', 6, 4]]]]);
});

test('a degree without its total gets the hours of its lists, and the next one starts fresh', () => {
  const lists = ['Chemistry Major', 'Required Courses', `${HOURS}3)`, course('CHEM111', 'General Chemistry I')];
  const { degrees } = read(
    ...program('Science in Chemistry', 3, ...lists),
    ...program('Science in Physics', '', ...lists.slice(0, 3), course('PHYS105', 'General Physics I')),
  );
  assert.deepEqual(degrees.map(({ name, credits, groups }) => [name, credits, groups.flatMap(({ blocks }) => blocks.flatMap(({ courses }) => courses))]), [
    ['Bachelor of Science in Chemistry', 3, ['CHEM111']], ['Bachelor of Science in Physics', 3, ['PHYS105']],
  ]);
});

test('the second minor can be free electives, and minors are listed when a degree needs one', () => {
  const { degrees, minors } = read(
    '      Minor in Tourism ........................ 185', '      Minor in Mechatronics .................. 190',
    ...program('Arts in Geography', 60, 'Geography Major', 'Required Courses', `${HOURS}12)`, course('GEO110', 'Maps', 12),
      'Minors (Req. CH:36)', 'Minor (1)', `${HOURS}18)`, '', 'Minor (2)', '(Students can either take Minor (2) or 18 credit hours from any free elective courses.)', `${HOURS}18)`,
      'Free Electives', `${HOURS}12)`),
    '                    Minor in Tourism', 'Description', 'The Minor in Tourism is an 18-credit hour program.', '',
    'Degree Requirements:', 'Required Credit Hours: 18 hours', 'Tourism Requirements', 'Required Courses', `${HOURS}12)`, course('TOR101', 'Tourism', 12), 'Elective Courses', `${HOURS}6)`, course('TOR201', 'Hotels'), course('TOR202', 'Heritage'), course('TOR203', 'Museums'),
    '                    Minor in Mechatronics', 'Description', 'Required Courses for EE Major', `${HOURS}18)`, course('MECH101', 'Robots', 18),
  );
  assert.deepEqual(degrees[0].groups.flatMap(({ blocks }) => blocks).slice(-2).map(({ title, hours }) => [title, hours]), [['Minor', 18], ['Free electives', 30]]);
  // The other one depends on the student's major.
  assert.deepEqual(minors.map(({ name, groups }) => [name, groups.flatMap(({ blocks }) => blocks.map(({ hours, courses }) => [hours, courses.length]))]), [['Tourism', [[12, 1], [6, 3]]]]);
});
