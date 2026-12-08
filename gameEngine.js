/**
 * Authoritative Hand Kirkat (Head-Tail Cricket) game engine.
 * Pure state transitions shared between the Socket.IO server, tests, and Solo AI.
 */

const CLASSIC_THROWS = [1, 2, 3, 4, 5, 6];
const BIG_RUN_THROWS = [1, 2, 3, 4, 5, 6, 10, 20];

/**
 * Returns the allowed throw values for a match.
 * @param {boolean} includeBigRuns
 * @returns {number[]}
 */
function getAllowedThrows(includeBigRuns = true) {
  return includeBigRuns ? [...BIG_RUN_THROWS] : [...CLASSIC_THROWS];
}

/**
 * Clamps configurable wickets between 1 and 10.
 * @param {number} wickets
 * @returns {number}
 */
function clampWickets(wickets) {
  const parsed = Number.parseInt(wickets, 10);
  if (Number.isNaN(parsed)) return 3;
  return Math.max(1, Math.min(10, parsed));
}

function createInningsScore() {
  return {
    runs: 0,
    wickets: 0,
    balls: 0,
    history: []
  };
}

/**
 * Creates a fresh match state for two players.
 * @param {object} options
 * @param {Array<{id: string, name: string}>} options.players
 * @param {number} [options.wickets=3]
 * @param {boolean} [options.includeBigRuns=true]
 * @param {number} [options.turnTimer=0]
 * @param {string} [options.callerId]
 */
function createMatchState({
  players,
  wickets = 3,
  includeBigRuns = true,
  turnTimer = 0,
  callerId
}) {
  if (!Array.isArray(players) || players.length !== 2) {
    throw new Error('Exactly 2 players are required to start a match.');
  }

  const normalizedPlayers = players.map((p) => ({
    id: String(p.id),
    name: String(p.name || 'Player')
  }));

  const selectedCaller = callerId && normalizedPlayers.some((p) => p.id === callerId)
    ? callerId
    : normalizedPlayers[0].id;

  return {
    players: normalizedPlayers,
    wickets: clampWickets(wickets),
    includeBigRuns: Boolean(includeBigRuns),
    turnTimer: Math.max(0, Number.parseInt(turnTimer, 10) || 0),
    phase: 'toss-call',
    toss: {
      callerId: selectedCaller,
      call: null,
      throws: {},
      winnerId: null,
      sum: null,
      outcome: null
    },
    innings: 1,
    battingId: null,
    bowlingId: null,
    target: null,
    scores: {
      1: createInningsScore(),
      2: createInningsScore()
    },
    pendingPicks: {},
    lastBall: null,
    result: null
  };
}

function getOtherPlayerId(state, playerId) {
  const other = state.players.find((p) => p.id !== playerId);
  return other ? other.id : null;
}

function getPlayerName(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  return player ? player.name : 'Player';
}

/**
 * Caller chooses 'head' (Odd) or 'tail' (Even).
 */
function submitTossCall(state, playerId, call) {
  if (state.phase !== 'toss-call') {
    return { error: 'Not currently waiting for a toss call.' };
  }
  if (playerId !== state.toss.callerId) {
    return { error: 'Only the toss caller can call Head or Tail.' };
  }
  if (call !== 'head' && call !== 'tail') {
    return { error: 'Toss call must be head or tail.' };
  }

  state.toss.call = call;
  state.toss.throws = {};
  state.phase = 'toss-throw';
  return { ok: true, state };
}

/**
 * Players throw 1..6 fingers for the Head/Tail toss.
 */
function submitTossThrow(state, playerId, value) {
  if (state.phase !== 'toss-throw') {
    return { error: 'Not currently waiting for toss throws.' };
  }
  if (!state.players.some((p) => p.id === playerId)) {
    return { error: 'Player is not in this match.' };
  }
  const num = Number(value);
  if (!CLASSIC_THROWS.includes(num)) {
    return { error: 'Toss throw must be between 1 and 6.' };
  }
  if (state.toss.throws[playerId] !== undefined) {
    return { error: 'You already locked in your toss throw.' };
  }

  state.toss.throws[playerId] = num;

  const p0 = state.players[0].id;
  const p1 = state.players[1].id;
  if (state.toss.throws[p0] !== undefined && state.toss.throws[p1] !== undefined) {
    const sum = state.toss.throws[p0] + state.toss.throws[p1];
    const outcome = sum % 2 === 1 ? 'head' : 'tail';
    const callerWon = outcome === state.toss.call;
    const winnerId = callerWon ? state.toss.callerId : getOtherPlayerId(state, state.toss.callerId);

    state.toss.sum = sum;
    state.toss.outcome = outcome;
    state.toss.winnerId = winnerId;
    state.phase = 'toss-choice';
    return { ok: true, resolved: true, state };
  }

  return { ok: true, resolved: false, state };
}

/**
 * Toss winner chooses 'bat' or 'bowl'.
 */
function submitTossChoice(state, playerId, choice) {
  if (state.phase !== 'toss-choice') {
    return { error: 'Not currently waiting for toss winner choice.' };
  }
  if (playerId !== state.toss.winnerId) {
    return { error: 'Only the toss winner can choose to bat or bowl.' };
  }
  if (choice !== 'bat' && choice !== 'bowl') {
    return { error: 'Choice must be bat or bowl.' };
  }

  const otherId = getOtherPlayerId(state, playerId);
  state.battingId = choice === 'bat' ? playerId : otherId;
  state.bowlingId = choice === 'bat' ? otherId : playerId;
  state.innings = 1;
  state.phase = 'playing';
  state.pendingPicks = {};
  state.lastBall = null;
  return { ok: true, state };
}

function classifyEvent(runsScored, isOut) {
  if (isOut) return 'out';
  if (runsScored === 20) return 'mega20';
  if (runsScored === 10) return 'ten';
  if (runsScored === 6) return 'six';
  return 'runs';
}

/**
 * Submits a secret ball pick during active play.
 * Resolves the delivery once both players have submitted.
 */
function submitBallPick(state, playerId, value) {
  if (state.phase !== 'playing') {
    return { error: 'Match is not actively playing a ball.' };
  }
  if (!state.players.some((p) => p.id === playerId)) {
    return { error: 'Player is not in this match.' };
  }

  const allowed = getAllowedThrows(state.includeBigRuns);
  const num = Number(value);
  if (!allowed.includes(num)) {
    return { error: `Throw must be one of: ${allowed.join(', ')}.` };
  }
  if (state.pendingPicks[playerId] !== undefined) {
    return { error: 'You already locked in your throw for this ball.' };
  }

  state.pendingPicks[playerId] = num;

  const batterId = state.battingId;
  const bowlerId = state.bowlingId;

  if (state.pendingPicks[batterId] === undefined || state.pendingPicks[bowlerId] === undefined) {
    return { ok: true, resolved: false, state };
  }

  const batterPick = state.pendingPicks[batterId];
  const bowlerPick = state.pendingPicks[bowlerId];
  const isOut = batterPick === bowlerPick;
  const runsScored = isOut ? 0 : batterPick;

  const inningsScore = state.scores[state.innings];
  inningsScore.balls += 1;
  if (isOut) {
    inningsScore.wickets += 1;
  } else {
    inningsScore.runs += runsScored;
  }

  const ballEntry = {
    ball: inningsScore.balls,
    batterId,
    bowlerId,
    batterPick,
    bowlerPick,
    runsScored,
    isOut
  };
  inningsScore.history.push(ballEntry);

  state.lastBall = {
    ...ballEntry,
    innings: state.innings,
    eventType: classifyEvent(runsScored, isOut)
  };
  state.pendingPicks = {};

  if (state.innings === 1) {
    if (inningsScore.wickets >= state.wickets) {
      state.target = inningsScore.runs + 1;
      state.phase = 'innings-break';
    }
  } else {
    // 2nd innings chase
    if (inningsScore.runs >= state.target) {
      const wicketsLeft = state.wickets - inningsScore.wickets;
      const chaserName = getPlayerName(state, batterId);
      state.phase = 'finished';
      state.result = {
        winnerId: batterId,
        isTie: false,
        summary: `${chaserName} chased down ${state.target} with ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'} remaining!`
      };
    } else if (inningsScore.wickets >= state.wickets) {
      const firstRuns = state.scores[1].runs;
      if (inningsScore.runs === firstRuns) {
        state.phase = 'finished';
        state.result = {
          winnerId: null,
          isTie: true,
          summary: `Match tied! Both sides finished on ${firstRuns} runs.`
        };
      } else {
        const margin = firstRuns - inningsScore.runs;
        const defenderName = getPlayerName(state, bowlerId);
        state.phase = 'finished';
        state.result = {
          winnerId: bowlerId,
          isTie: false,
          summary: `${defenderName} defended ${firstRuns} and won by ${margin} run${margin === 1 ? '' : 's'}!`
        };
      }
    }
  }

  return { ok: true, resolved: true, state };
}

/**
 * Transitions from innings break to the 2nd innings chase.
 */
function startSecondInnings(state) {
  if (state.phase !== 'innings-break') {
    return { error: 'Not at innings break.' };
  }
  const prevBatter = state.battingId;
  state.battingId = state.bowlingId;
  state.bowlingId = prevBatter;
  state.innings = 2;
  state.phase = 'playing';
  state.pendingPicks = {};
  return { ok: true, state };
}

/**
 * Strips opponent's secret pending picks / toss throws so clients cannot cheat.
 * Keeps `opponentLocked` boolean and exposes revealed throws after resolution.
 */
function sanitizeStateForPlayer(state, playerId) {
  const opponentId = getOtherPlayerId(state, playerId);
  const myPick = state.pendingPicks[playerId] ?? null;
  const opponentLocked = opponentId ? state.pendingPicks[opponentId] !== undefined : false;

  const sanitizeTossThrows = () => {
    if (state.phase === 'toss-throw') {
      return {
        myThrow: state.toss.throws[playerId] ?? null,
        opponentLocked: opponentId ? state.toss.throws[opponentId] !== undefined : false,
        revealed: null
      };
    }
    return {
      myThrow: state.toss.throws[playerId] ?? null,
      opponentLocked: true,
      revealed: { ...state.toss.throws }
    };
  };

  return {
    players: state.players,
    wickets: state.wickets,
    includeBigRuns: state.includeBigRuns,
    allowedThrows: getAllowedThrows(state.includeBigRuns),
    turnTimer: state.turnTimer,
    phase: state.phase,
    toss: {
      callerId: state.toss.callerId,
      call: state.toss.call,
      winnerId: state.toss.winnerId,
      sum: state.toss.sum,
      outcome: state.toss.outcome,
      ...sanitizeTossThrows()
    },
    innings: state.innings,
    battingId: state.battingId,
    bowlingId: state.bowlingId,
    target: state.target,
    scores: state.scores,
    myPick,
    opponentLocked,
    lastBall: state.lastBall,
    result: state.result
  };
}

module.exports = {
  CLASSIC_THROWS,
  BIG_RUN_THROWS,
  getAllowedThrows,
  clampWickets,
  createMatchState,
  submitTossCall,
  submitTossThrow,
  submitTossChoice,
  submitBallPick,
  startSecondInnings,
  sanitizeStateForPlayer
};
