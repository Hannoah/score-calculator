import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const match = html.match(/<script id="score-logic">([\s\S]*?)<\/script>/);
assert.ok(match, 'index.html에 #score-logic 스크립트가 있어야 합니다');

const mod = { exports: {} };
new Function('module', 'exports', match[1])(mod, mod.exports);

const {
  sanitizeInput,
  applyQuickDelta,
  addPlayer,
  renamePlayer,
  removePlayer,
  setScore,
  clearScore,
  resetScoresOnly,
  autoFillLastPlayer,
  getPlayerSummary,
  getGrandTotal,
  getRoundStatus,
  getRowCount,
  getRankings,
  parsePlayers,
} = mod.exports;

test('sanitizeInput handles digits, 0, 00, backspace, and max length', () => {
  assert.equal(sanitizeInput('', '0'), '0');
  assert.equal(sanitizeInput('', '00'), '');
  assert.equal(sanitizeInput('0', '0'), '0');
  assert.equal(sanitizeInput('0', '00'), '0');
  assert.equal(sanitizeInput('0', '5'), '5');
  assert.equal(sanitizeInput('0', 'back'), '');
  assert.equal(sanitizeInput('5', '00'), '500');
  assert.equal(sanitizeInput('500', 'back'), '50');
  assert.equal(sanitizeInput('123456789', '1'), '123456789');
  assert.equal(sanitizeInput('12345678', '00'), '12345678');
});

test('applyQuickDelta adds/subtracts signed amounts directly', () => {
  assert.deepEqual(applyQuickDelta('+', '', 100), { sign: '+', input: '100' });
  assert.deepEqual(applyQuickDelta('+', '100', 500), { sign: '+', input: '600' });
  assert.deepEqual(applyQuickDelta('+', '600', -1000), { sign: '-', input: '400' });
  assert.deepEqual(applyQuickDelta('-', '400', 400), { sign: '+', input: '' });
  assert.deepEqual(applyQuickDelta('-', '', -500), { sign: '-', input: '500' });
  assert.deepEqual(applyQuickDelta('+', '999999999', 100), { sign: '+', input: '999999999' });
  assert.deepEqual(applyQuickDelta('-', '1999999998', 5000), { sign: '-', input: '1999994998' });
});

test('multi-player add/rename/remove, scores, auto-sum, and rankings', () => {
  let players = [];
  players = addPlayer(players, '  ', 'x');
  assert.equal(players.length, 0);

  players = addPlayer(players, '아빠', 'p1');
  players = addPlayer(players, '엄마', 'p2');
  players = renamePlayer(players, 'p1', '할아버지');
  assert.equal(players[0].name, '할아버지');

  players = setScore(players, 'p1', 0, '+', '');
  assert.deepEqual(players[0].scores, []);

  players = setScore(players, 'p1', 0, '-', '0');
  assert.deepEqual(players[0].scores, [0]);
  assert.equal(Object.is(players[0].scores[0], 0), true);
  assert.equal(getRowCount(players), 2);

  players = setScore(players, 'p1', 0, '+', '100');
  players = setScore(players, 'p1', 1, '-', '30');
  players = setScore(players, 'p2', 0, '+', '70');
  assert.equal(getRowCount(players), 3);

  assert.deepEqual(getPlayerSummary(players[0]), {
    total: 70,
    plusTotal: 100,
    minusTotal: 30,
    count: 2,
  });

  const rankings = getRankings(players);
  assert.equal(rankings[0].rank, 1);
  assert.equal(rankings[1].rank, 1);
  assert.equal(getGrandTotal(players), 140);

  players = setScore(players, 'p2', 1, '-', '140');
  assert.equal(getGrandTotal(players), 0);

  players = clearScore(players, 'p1', 1);
  assert.deepEqual(players[0].scores, [100]);
  assert.equal(getRowCount(players), 3);

  players = resetScoresOnly(players);
  assert.equal(players.length, 2);
  assert.equal(getRowCount(players), 1);

  players = removePlayer(players, 'p2');
  assert.equal(players.length, 1);
});

test('autoFillLastPlayer fills the sole remaining player to make round sum 0', () => {
  let players = [];
  players = addPlayer(players, '아빠', 'p1');
  players = addPlayer(players, '엄마', 'p2');
  players = addPlayer(players, '민수', 'p3');

  players = setScore(players, 'p1', 0, '-', '1000');
  assert.equal(autoFillLastPlayer(players, 0).filled, null);

  players = setScore(players, 'p2', 0, '-', '500');
  const res = autoFillLastPlayer(players, 0);
  assert.deepEqual(res.filled, { playerId: 'p3', name: '민수', roundIndex: 0, value: 1500 });
  assert.equal(getGrandTotal(res.players), 0);
  assert.equal(autoFillLastPlayer(res.players, 0).filled, null);

  let tie = [];
  tie = addPlayer(tie, 'A', 'a');
  tie = addPlayer(tie, 'B', 'b');
  tie = addPlayer(tie, 'C', 'c');
  tie = setScore(tie, 'a', 0, '+', '500');
  tie = setScore(tie, 'b', 0, '-', '500');
  const tieRes = autoFillLastPlayer(tie, 0);
  assert.deepEqual(tieRes.filled, { playerId: 'c', name: 'C', roundIndex: 0, value: 0 });
  assert.equal(Object.is(tieRes.filled.value, 0), true);
});

test('getRoundStatus flags mismatch only for 2+ completed players', () => {
  let solo = addPlayer([], '혼자', 'p1');
  solo = setScore(solo, 'p1', 0, '+', '500');
  assert.deepEqual(getRoundStatus(solo, 0), { filled: 1, sum: 500, mismatch: false });

  let pair = addPlayer([], 'A', 'a');
  pair = addPlayer(pair, 'B', 'b');
  pair = setScore(pair, 'a', 0, '+', '500');
  assert.deepEqual(getRoundStatus(pair, 0), { filled: 1, sum: 500, mismatch: false });

  pair = setScore(pair, 'b', 0, '+', '200');
  assert.deepEqual(getRoundStatus(pair, 0), { filled: 2, sum: 700, mismatch: true });

  pair = setScore(pair, 'b', 0, '-', '500');
  assert.deepEqual(getRoundStatus(pair, 0), { filled: 2, sum: 0, mismatch: false });
});

test('parsePlayers handles corrupted storage safely', () => {
  assert.deepEqual(parsePlayers('bad-json'), []);
  const valid = parsePlayers(
    JSON.stringify([
      { id: '1', name: ' 민수 ', scores: [10, 0, -5, null] },
      { id: '2', name: '   ', scores: [5] },
    ])
  );
  assert.deepEqual(valid, [{ id: '1', name: '민수', scores: [10, 0, -5] }]);
});
