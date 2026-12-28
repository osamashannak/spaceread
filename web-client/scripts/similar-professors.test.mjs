import test from 'node:test';
import assert from 'node:assert/strict';
import { professorWithSameEmail, similarProfessors } from '../src/lib/similar_professors.ts';

const professors = [
  ['sara.haddad', 'Sara Haddad'],
  ['omar.saleh', 'Omar Saleh'],
  ['ylmansoori', 'Yousef Al Mansoori'],
  ['sara.almansoori', 'Sara Almansoori'],
  ['jawadh', 'Jawad Test'],
  ['201012345', 'Lina Haddad'],
  ['renee', 'Renée Dubois'],
].map(([address, name]) => ({ email: `${address}@uaeu.ac.ae`, name }));
const similar = (email) => similarProfessors(professors, email).map(({ name }) => name);

test('an address with a wrong ending leads to its professor', () => {
  for (const email of ['omar.saleh@uaeu.ac.a', 'Omar.Saleh@uaeu', 'omar.saleh @uaeu.ac.ae']) {
    assert.equal(professorWithSameEmail(professors, email)?.name, 'Omar Saleh');
  }
});

test('a professor who was just not found is not opened or offered again', () => {
  assert.equal(professorWithSameEmail(professors, 'Omar.Saleh@uaeu.ac.ae'), undefined);
  assert.ok(!similar('omar.saleh@uaeu.ac.ae').includes('Omar Saleh'));
});

test('likely typos come first, then the most viewed professors with the same names', () => {
  assert.deepEqual(similar('sara.hadad@uaeu.ac.ae'), ['Sara Haddad', 'Sara Almansoori', 'Lina Haddad']);
  assert.deepEqual(similar('omarsaleh@uaeu.ac.ae'), ['Omar Saleh']);
  assert.deepEqual(similar('sara.k.mansoori@uaeu.ac.ae'), ['Sara Almansoori', 'Sara Haddad', 'Yousef Al Mansoori']);
});

test('the last name is found after an initial', () => {
  assert.deepEqual(similar('kalmansoori@uaeu.ac.ae'), ['Yousef Al Mansoori', 'Sara Almansoori']);
  assert.deepEqual(similar('k_dubois@uaeu.ac.ae'), ['Renée Dubois']);
});

test('a memorial is never offered as a similar name', () => {
  assert.deepEqual(similar('jawad@uaeu.ac.ae'), []);
});

test('nothing is offered for an address unlike any other', () => {
  for (const email of ['zz@uaeu.ac.ae', '201099999@uaeu.ac.ae', 'محمد', '', '@']) {
    assert.deepEqual(similar(email), []);
  }
});
