import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNamedCookies,
  mergeUnlockTokens,
  parseGuestToken,
  parseUnlockTokens,
  removeUnlockToken,
  selectUnlockTokens,
  splitSetCookieHeader,
} from './unlockTokens';

test('parseUnlockTokens reads the bridge cookie list and drops malformed entries', () => {
  const tokens = parseUnlockTokens(' 5732.a1b2 , broken, 5678.c3d4.5 ,,');
  assert.deepEqual(
    tokens.map((token) => token.templateId),
    ['5732', '5678'],
  );
  assert.equal(tokens[1].value, '5678.c3d4.5');
  assert.deepEqual(parseUnlockTokens(undefined), []);
});

test('selectUnlockTokens forwards only the token of the requested template', () => {
  const stored = parseUnlockTokens('9999.stale,5732.fresh');
  const selected = selectUnlockTokens(stored, '5732');
  assert.deepEqual(
    selected.map((token) => token.value),
    ['5732.fresh'],
  );
});

test('selectUnlockTokens prefers the newest token for a template', () => {
  const stored = parseUnlockTokens('5732.old,5732.new');
  const selected = selectUnlockTokens(stored, '5732');
  assert.equal(selected[0].value, '5732.new');
});

test('selectUnlockTokens sends nothing for a template without a token', () => {
  const stored = parseUnlockTokens('9999.stale');
  assert.deepEqual(selectUnlockTokens(stored, '5732'), []);
});

test('selectUnlockTokens forwards the newest tokens when no template id is known', () => {
  const stored = parseUnlockTokens('1111.a,2222.b,3333.c,4444.d,5555.e');
  const selected = selectUnlockTokens(stored);
  assert.deepEqual(
    selected.map((token) => token.value),
    ['5555.e', '4444.d', '3333.c', '2222.b'],
  );
});

test('mergeUnlockTokens replaces an older token for the same template', () => {
  const merged = mergeUnlockTokens(parseUnlockTokens('5732.old,5678.other'), ['5732.new']);
  assert.deepEqual(
    merged.map((token) => token.value),
    ['5678.other', '5732.new'],
  );
});

test('removeUnlockToken strips rejected tokens without touching other templates', () => {
  const cleaned = removeUnlockToken(parseUnlockTokens('1119.dead,5678.valid'), '1119');
  assert.deepEqual(
    cleaned.map((token) => token.value),
    ['5678.valid'],
  );
});

test('parseGuestToken validates templateviral_guest token shapes', () => {
  assert.equal(
    parseGuestToken('79ed1f65523468a495d51f7a31f523823d834a86bdc8182933c4015c48d18ec7'),
    '79ed1f65523468a495d51f7a31f523823d834a86bdc8182933c4015c48d18ec7',
  );
  assert.equal(parseGuestToken('short'), null);
  assert.equal(parseGuestToken('bad;cookie=value'), null);
});

test('splitSetCookieHeader and extractNamedCookies preserve Expires commas and extract guest/unlocked cookies', () => {
  const combined =
    'templateviral_guest=79ed1f65523468a495d51f7a31f52382; Path=/api; Expires=Wed, 16 Dec 2026 11:51:38 GMT; HttpOnly, templateviral_unlocked=1122.86fcb4f6; Path=/api; Expires=Fri, 15 Jan 2027 11:44:55 GMT; HttpOnly';
  const parts = splitSetCookieHeader(combined);
  assert.equal(parts.length, 2);
  assert.deepEqual(extractNamedCookies(parts, 'templateviral_guest'), [
    '79ed1f65523468a495d51f7a31f52382',
  ]);
  assert.deepEqual(extractNamedCookies(parts, 'templateviral_unlocked'), ['1122.86fcb4f6']);
});
