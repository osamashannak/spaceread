import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EMOJI_LIST } from '../src/generated/emoji_list.ts';
import { emojiFromCode, findFirstEmoji, getEmojiCode } from '../src/lib/emoji.ts';
import { readPickerData, searchEmojis, SKIN_TONES, withSkinTone } from '../src/lib/emoji_picker.ts';
import { readEmojis, searchWords } from './sync-emojis.mjs';

const emojis = EMOJI_LIST.split(' ');
const picker = readPickerData(JSON.parse(readFileSync(new URL('../src/generated/emoji_picker.json', import.meta.url), 'utf8')));

function findAll(text) {
  const found = [];
  for (let match = findFirstEmoji(text); match; match = findFirstEmoji(text, match.endIndex)) found.push(match.emoji);
  return found;
}

test('every emoji is found whole, alone and between words', () => {
  assert.ok(emojis.length > 3900);
  for (const emoji of emojis) {
    assert.deepEqual(findFirstEmoji(emoji), { emoji, index: 0, endIndex: emoji.length }, emoji);
    assert.deepEqual(findFirstEmoji(`ab${emoji}c`), { emoji, index: 2, endIndex: 2 + emoji.length }, emoji);
  }
});

test('neighbouring emojis stay apart', () => {
  assert.deepEqual(findAll('👍🏽👍🇦🇪🇸🇦رائع👩‍🏫1️⃣'), ['👍🏽', '👍', '🇦🇪', '🇸🇦', '👩‍🏫', '1️⃣']);
});

test('joined emojis are found without the invisible style character', () => {
  assert.deepEqual(findAll('🏃‍♂ ❤‍🔥 👁‍🗨'), ['🏃‍♂️', '❤️‍🔥', '👁️‍🗨️']);
});

test('normal text stays text', () => {
  for (const text of ['', 'Great course', 'COMP350 # * 5', '© 2025 ™ ®', 'I ❤ it', '✔ done', '→ ☺', 'رائع ١٢٣', '日本', '🇦', '🏽']) {
    assert.equal(findFirstEmoji(text), null, text);
  }
});

test('the first part of a combination that does not exist still counts', () => {
  assert.deepEqual(findAll('😀🏽'), ['😀']);
  assert.deepEqual(findAll('😀‍🍕'), ['😀', '🍕']);
  assert.deepEqual(findAll('🇦🇦🇪'), ['🇦🇪']);
});

test('picture names', () => {
  assert.equal(getEmojiCode('😀'), '1f600');
  assert.equal(getEmojiCode('❤️'), '2764');
  assert.equal(getEmojiCode('1️⃣'), '31-20e3');
  assert.equal(getEmojiCode('❤️‍🔥'), '2764-fe0f-200d-1f525');
  assert.equal(getEmojiCode('👁️‍🗨️'), '1f441-200d-1f5e8');
});

test('a picture name leads back to its emoji', () => {
  for (const emoji of emojis) assert.equal(emojiFromCode(getEmojiCode(emoji)), emoji);
});

test('the picker shows each emoji once, without skin tones', () => {
  const shown = picker.flatMap((group) => group.emojis.map(({ emoji }) => emoji));
  assert.equal(new Set(shown).size, shown.length);
  assert.deepEqual(shown, emojis.filter((emoji) => !/[\u{1F3FB}-\u{1F3FF}]/u.test(emoji)));
});

test('skin tones', () => {
  assert.equal(withSkinTone('👍', '🏽'), '👍🏽');
  assert.equal(withSkinTone('✌️', '🏿'), '✌🏿');
  assert.equal(withSkinTone('👩‍🏫', '🏻'), '👩🏻‍🏫');
  assert.equal(withSkinTone('🧑‍🤝‍🧑', '🏾'), '🧑🏾‍🤝‍🧑🏾');
  assert.equal(withSkinTone('😀', '🏽'), '😀');
  assert.equal(withSkinTone('👍', ''), '👍');
  for (const { tone } of SKIN_TONES) {
    for (const { emoji } of picker.flatMap((group) => group.emojis)) assert.ok(emojis.includes(withSkinTone(emoji, tone)));
  }
});

test('search', () => {
  const find = (query) => searchEmojis(picker, query).map(({ emoji }) => emoji);
  assert.ok(find('love').includes('❤️'));
  assert.ok(find('peace').includes('✌️'));
  assert.ok(find('  Emirates FLAG ').includes('🇦🇪'));
  assert.ok(find('Türkiye').includes('🇹🇷'));
  assert.ok(find('weather').includes('🌧️'));
  assert.deepEqual(find('👍'), ['👍']);
  assert.deepEqual(find('nothing like this'), []);
});

test('reading the Unicode list', () => {
  const file = `# group: Smileys & Emotion
# subgroup: heart
2764 FE0F                                              ; fully-qualified     # ❤️ E0.6 red heart
2764                                                   ; unqualified         # ❤ E0.6 red heart
# group: Component
1F3FB                                                  ; component           # 🏻 E1.0 light skin tone`;
  const groups = readEmojis(file);
  assert.deepEqual(groups, [{ name: 'Smileys & Emotion', emojis: [{ emoji: '❤️', name: 'red heart', subgroup: 'heart' }] }]);
  assert.equal(searchWords(groups[0].emojis[0], groups[0].name, { '❤': { default: ['heart', 'love'] } }), 'love smileys emotion');
});
