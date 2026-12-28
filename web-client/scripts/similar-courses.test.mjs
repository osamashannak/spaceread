import test from 'node:test';
import assert from 'node:assert/strict';
import { courseWithSameCode, similarCourses } from '../src/lib/similar_courses.ts';

const courses = ['CSBP119', 'MATH105', 'CSBP319', 'CSBP316', 'STAT210', 'CSBP421', 'CSBP461', 'CSBP499']
  .map((tag) => ({ tag, name: tag }));
const similar = (code) => similarCourses(courses, code).map(({ tag }) => tag);

test('a code written differently leads to its course', () => {
  for (const code of ['csbp-319', 'CSBP 319', 'csbp_319']) {
    assert.equal(courseWithSameCode(courses, code)?.tag, 'CSBP319');
  }
});

test('a course that was just not found is not opened again', () => {
  assert.equal(courseWithSameCode(courses, 'csbp319'), undefined);
  assert.equal(courseWithSameCode(courses, 'رياضيات'), undefined);
  assert.ok(!similar('CSBP319').includes('CSBP319'));
});

test('likely typos come first, then the most viewed courses in the subject', () => {
  assert.deepEqual(similar('CSBP318'), ['CSBP319', 'CSBP316', 'CSBP119', 'CSBP421', 'CSBP461']);
  assert.deepEqual(similar('CSPB319'), ['CSBP319']);
  assert.deepEqual(similar('STAT21'), ['STAT210']);
  assert.deepEqual(similar('MATH1055'), ['MATH105']);
});

test('nothing is offered for a code unlike any other', () => {
  assert.deepEqual(similar('COMP999'), []);
  assert.deepEqual(similar('رياضيات'), []);
});
