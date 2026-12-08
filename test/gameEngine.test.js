const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getAllowedThrows,
  createMatchState,
  submitTossCall,
  submitTossThrow,
  submitTossChoice,
  submitBallPick,
  startSecondInnings,
  computeWicketBreakdown,
  buildMatchHistoryEntry,
  sanitizeStateForPlayer
} = require('../gameEngine');

const PLAYERS = [
  { id: 'p1', name: 'Ali' },
  { id: 'p2', name: 'Zain' }
];

test('getAllowedThrows respects includeBigRuns flag', () => {
  assert.deepEqual(getAllowedThrows(true), [1, 2, 3, 4, 5, 6, 10, 20]);
  assert.deepEqual(getAllowedThrows(false), [1, 2, 3, 4, 5, 6]);
});

test('Head/Tail (Odd/Even) toss determines winner and allows bat/bowl choice', () => {
  const state = createMatchState({ players: PLAYERS, callerId: 'p1' });
  assert.equal(submitTossCall(state, 'p2', 'head').error !== undefined, true);
  assert.equal(submitTossCall(state, 'p1', 'head').ok, true);
  assert.equal(state.phase, 'toss-throw');

  // 3 + 4 = 7 (Odd -> head), so caller p1 wins
  assert.equal(submitTossThrow(state, 'p1', 3).resolved, false);
  const tossRes = submitTossThrow(state, 'p2', 4);
  assert.equal(tossRes.resolved, true);
  assert.equal(state.toss.outcome, 'head');
  assert.equal(state.toss.winnerId, 'p1');
  assert.equal(state.phase, 'toss-choice');

  assert.equal(submitTossChoice(state, 'p1', 'bat').ok, true);
  assert.equal(state.battingId, 'p1');
  assert.equal(state.bowlingId, 'p2');
  assert.equal(state.phase, 'playing');
});

test('Scoring 1..6, 10, and 20 plus matching 10=10 / 20=20 causing OUT', () => {
  const state = createMatchState({ players: PLAYERS, wickets: 3, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(state, 'p1', 'tail');
  submitTossThrow(state, 'p1', 2);
  submitTossThrow(state, 'p2', 2); // sum 4 -> tail -> p1 wins
  submitTossChoice(state, 'p1', 'bat');

  // Score 20
  submitBallPick(state, 'p1', 20);
  submitBallPick(state, 'p2', 6);
  assert.equal(state.scores[1].runs, 20);
  assert.equal(state.lastBall.eventType, 'mega20');

  // Score 10
  submitBallPick(state, 'p1', 10);
  submitBallPick(state, 'p2', 20);
  assert.equal(state.scores[1].runs, 30);
  assert.equal(state.lastBall.eventType, 'ten');

  // Match 10 = 10 -> OUT
  submitBallPick(state, 'p1', 10);
  submitBallPick(state, 'p2', 10);
  assert.equal(state.scores[1].wickets, 1);
  assert.equal(state.lastBall.isOut, true);

  // Match 20 = 20 -> OUT
  submitBallPick(state, 'p1', 20);
  submitBallPick(state, 'p2', 20);
  assert.equal(state.scores[1].wickets, 2);

  // Match 4 = 4 -> 3rd wicket -> innings break
  submitBallPick(state, 'p1', 4);
  submitBallPick(state, 'p2', 4);
  assert.equal(state.scores[1].wickets, 3);
  assert.equal(state.phase, 'innings-break');
  assert.equal(state.target, 31);
});

test('Disallowed 10 and 20 when includeBigRuns is false', () => {
  const state = createMatchState({ players: PLAYERS, wickets: 1, includeBigRuns: false, callerId: 'p1' });
  submitTossCall(state, 'p1', 'tail');
  submitTossThrow(state, 'p1', 2);
  submitTossThrow(state, 'p2', 2);
  submitTossChoice(state, 'p1', 'bat');

  const bad10 = submitBallPick(state, 'p1', 10);
  const bad20 = submitBallPick(state, 'p1', 20);
  assert.ok(bad10.error);
  assert.ok(bad20.error);
});

test('sanitizeStateForPlayer hides opponent pending picks before reveal', () => {
  const state = createMatchState({ players: PLAYERS, wickets: 1, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(state, 'p1', 'head');
  submitTossThrow(state, 'p1', 5);

  const p2ViewToss = sanitizeStateForPlayer(state, 'p2');
  assert.equal(p2ViewToss.toss.opponentLocked, true);
  assert.equal(p2ViewToss.toss.revealed, null);
  assert.equal(p2ViewToss.toss.myThrow, null);

  submitTossThrow(state, 'p2', 2); // 5+2=7 head -> p1 wins
  submitTossChoice(state, 'p1', 'bat');

  submitBallPick(state, 'p1', 20);
  const p2ViewPlay = sanitizeStateForPlayer(state, 'p2');
  assert.equal(p2ViewPlay.opponentLocked, true);
  assert.equal(p2ViewPlay.myPick, null);
  assert.equal(p2ViewPlay.pendingPicks, undefined);
  assert.equal(p2ViewPlay.lastBall, null);
});

test('Second innings chase victory, defender victory, and tie', () => {
  // 1. Chase victory
  const chaseState = createMatchState({ players: PLAYERS, wickets: 2, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(chaseState, 'p1', 'tail');
  submitTossThrow(chaseState, 'p1', 2);
  submitTossThrow(chaseState, 'p2', 2);
  submitTossChoice(chaseState, 'p1', 'bat');

  submitBallPick(chaseState, 'p1', 6);
  submitBallPick(chaseState, 'p2', 1); // 6 runs
  submitBallPick(chaseState, 'p1', 5);
  submitBallPick(chaseState, 'p2', 5); // wkt 1
  submitBallPick(chaseState, 'p1', 4);
  submitBallPick(chaseState, 'p2', 4); // wkt 2 -> target 7

  startSecondInnings(chaseState);
  assert.equal(chaseState.battingId, 'p2');
  submitBallPick(chaseState, 'p2', 10);
  submitBallPick(chaseState, 'p1', 3); // 10 >= 7 -> p2 wins
  assert.equal(chaseState.phase, 'finished');
  assert.equal(chaseState.result.winnerId, 'p2');
  assert.equal(chaseState.result.isTie, false);

  // 2. Defender victory
  const defState = createMatchState({ players: PLAYERS, wickets: 1, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(defState, 'p1', 'tail');
  submitTossThrow(defState, 'p1', 2);
  submitTossThrow(defState, 'p2', 2);
  submitTossChoice(defState, 'p1', 'bat');
  submitBallPick(defState, 'p1', 10);
  submitBallPick(defState, 'p2', 1);
  submitBallPick(defState, 'p1', 2);
  submitBallPick(defState, 'p2', 2); // target 11

  startSecondInnings(defState);
  submitBallPick(defState, 'p2', 6);
  submitBallPick(defState, 'p1', 6); // p2 out on 6
  assert.equal(defState.phase, 'finished');
  assert.equal(defState.result.winnerId, 'p1');

  // 3. Tie
  const tieState = createMatchState({ players: PLAYERS, wickets: 1, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(tieState, 'p1', 'tail');
  submitTossThrow(tieState, 'p1', 2);
  submitTossThrow(tieState, 'p2', 2);
  submitTossChoice(tieState, 'p1', 'bat');
  submitBallPick(tieState, 'p1', 6);
  submitBallPick(tieState, 'p2', 1);
  submitBallPick(tieState, 'p1', 3);
  submitBallPick(tieState, 'p2', 3); // 6 runs, target 7

  startSecondInnings(tieState);
  submitBallPick(tieState, 'p2', 6);
  submitBallPick(tieState, 'p1', 2); // 6 runs
  submitBallPick(tieState, 'p2', 4);
  submitBallPick(tieState, 'p1', 4); // out on 6 -> tie!
  assert.equal(tieState.phase, 'finished');
  assert.equal(tieState.result.isTie, true);
  assert.equal(tieState.result.winnerId, null);
});

test('Browser ES module public/js/engine.js matches scoring, OUT, and sanitization parity', async () => {
  const esm = await import('../public/js/engine.js');
  assert.deepEqual(esm.getAllowedThrows(true), [1, 2, 3, 4, 5, 6, 10, 20]);
  assert.deepEqual(esm.getAllowedThrows(false), [1, 2, 3, 4, 5, 6]);

  const s = esm.createMatchState({ players: PLAYERS, wickets: 2, includeBigRuns: true, callerId: 'p1' });
  esm.submitTossCall(s, 'p1', 'tail');
  esm.submitTossThrow(s, 'p1', 2);
  esm.submitTossThrow(s, 'p2', 4); // 6 -> tail -> p1 wins
  esm.submitTossChoice(s, 'p1', 'bat');

  esm.submitBallPick(s, 'p1', 20);
  const p2Hidden = esm.sanitizeStateForPlayer(s, 'p2');
  assert.equal(p2Hidden.opponentLocked, true);
  assert.equal(p2Hidden.myPick, null);

  esm.submitBallPick(s, 'p2', 1);
  assert.equal(s.scores[1].runs, 20);

  esm.submitBallPick(s, 'p1', 10);
  esm.submitBallPick(s, 'p2', 10);
  assert.equal(s.scores[1].wickets, 1);
  assert.equal(s.lastBall.isOut, true);

  const esmBreakdown = esm.computeWicketBreakdown(s.scores[1]);
  assert.equal(esmBreakdown.topWicket.wicketNumber, 1);
  assert.equal(esmBreakdown.topWicket.runs, 20);
  assert.equal(typeof esm.buildMatchHistoryEntry, 'function');
});

test('computeWicketBreakdown and buildMatchHistoryEntry identify highest-scoring wicket', () => {
  const state = createMatchState({ players: PLAYERS, wickets: 3, includeBigRuns: true, callerId: 'p1' });
  submitTossCall(state, 'p1', 'tail');
  submitTossThrow(state, 'p1', 2);
  submitTossThrow(state, 'p2', 2);
  submitTossChoice(state, 'p1', 'bat');

  // Wicket 1: 4 runs, out on 2
  submitBallPick(state, 'p1', 4);
  submitBallPick(state, 'p2', 1);
  submitBallPick(state, 'p1', 2);
  submitBallPick(state, 'p2', 2);

  // Wicket 2: 26 runs (20 + 6), out on 5 -> top wicket!
  submitBallPick(state, 'p1', 20);
  submitBallPick(state, 'p2', 3);
  submitBallPick(state, 'p1', 6);
  submitBallPick(state, 'p2', 1);
  submitBallPick(state, 'p1', 5);
  submitBallPick(state, 'p2', 5);

  // Wicket 3: 10 runs, out on 3
  submitBallPick(state, 'p1', 10);
  submitBallPick(state, 'p2', 4);
  submitBallPick(state, 'p1', 3);
  submitBallPick(state, 'p2', 3);

  const breakdown1 = computeWicketBreakdown(state.scores[1]);
  assert.equal(breakdown1.wickets.length, 3);
  assert.deepEqual(
    breakdown1.wickets.map((w) => [w.wicketNumber, w.runs, w.balls, w.dismissedOn, w.notOut]),
    [
      [1, 4, 2, 2, false],
      [2, 26, 3, 5, false],
      [3, 10, 2, 3, false]
    ]
  );
  assert.equal(breakdown1.topWicket.wicketNumber, 2);
  assert.equal(breakdown1.topWicket.runs, 26);

  // Finish 2nd innings quickly (p2 chases 41 with 20+20+6)
  startSecondInnings(state);
  submitBallPick(state, 'p2', 20);
  submitBallPick(state, 'p1', 1);
  submitBallPick(state, 'p2', 20);
  submitBallPick(state, 'p1', 2);
  submitBallPick(state, 'p2', 6);
  submitBallPick(state, 'p1', 3);
  assert.equal(state.phase, 'finished');

  const historyEntry = buildMatchHistoryEntry(state, 1);
  assert.equal(historyEntry.matchNumber, 1);
  assert.equal(historyEntry.winnerId, 'p2');
  assert.equal(historyEntry.innings[0].topWicket.wicketNumber, 2);
  assert.equal(historyEntry.innings[1].topWicket.notOut, true);
  assert.equal(historyEntry.bestWicket.batterId, 'p2');
  assert.equal(historyEntry.bestWicket.runs, 46);
});

