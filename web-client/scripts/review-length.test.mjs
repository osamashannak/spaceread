import test from 'node:test';
import assert from 'node:assert/strict';
import { isReviewTooLong, reviewLength } from '../src/lib/review_length.ts';

test('review length counts an emoji like the server does', () => {
  assert.equal(reviewLength('hi 😅'), 4);
  assert.equal(isReviewTooLong('😅'.repeat(350)), false);
  assert.equal(isReviewTooLong('😅'.repeat(351)), true);
});
