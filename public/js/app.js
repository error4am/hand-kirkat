import { renderHandSvg } from './hands.js';
import { sound } from './sound.js';
import { SmartBot } from './ai.js';
import { createMultiplayerTransport } from './net.js';
import { buildMatchHistoryEntry, computeWicketBreakdown } from './engine.js';

const bot = new SmartBot();
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let net = null;

const KEY_LABELS = {
  1: '1',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  10: '7 / 0',
  20: '8'
};

const appState = {
  mode: 'home', // 'home' | 'lobby' | 'multiplayer' | 'solo'
  myId: null,
  room: null,
  match: null,
  soloRaw: null,
  settings: {
    wickets: 3,
    includeBigRuns: true,
    turnTimer: 0
  },
  isAnimatingReveal: false,
  lastAnimatedBallKey: null,
  lastAnimatedTossKey: null,
  timerInterval: null,
  roomHistory: [],
  chatMessages: [],
  soloHistory: [],
  soloChat: [],
  soloMatchRecorded: false,
  selectedBreakdownInnings: null
};

// DOM References
const els = {
  viewHome: document.getElementById('view-home'),
  viewLobby: document.getElementById('view-lobby'),
  viewArena: document.getElementById('view-arena'),
  toast: document.getElementById('toast-banner'),
  liveAnnouncer: document.getElementById('live-announcer'),
  soundToggle: document.getElementById('sound-toggle'),
  soundIcon: document.getElementById('sound-icon'),
  soundLabel: document.getElementById('sound-label'),
  rulesBtn: document.getElementById('rules-btn'),
  rulesDialog: document.getElementById('rules-dialog'),

  // Home
  playerName: document.getElementById('player-name'),
  homeWicketsGroup: document.getElementById('home-wickets-group'),
  homeBigRuns: document.getElementById('home-big-runs'),
  homeTimerGroup: document.getElementById('home-timer-group'),
  btnCreateRoom: document.getElementById('btn-create-room'),
  btnPlaySolo: document.getElementById('btn-play-solo'),
  joinCard: document.getElementById('join-card'),
  joinForm: document.getElementById('join-form'),
  roomCodeInput: document.getElementById('room-code-input'),
  joinError: document.getElementById('join-error'),

  // Lobby
  lobbyCode: document.getElementById('lobby-code'),
  btnCopyLink: document.getElementById('btn-copy-link'),
  btnCopyCode: document.getElementById('btn-copy-code'),
  lobbyP1Name: document.getElementById('lobby-p1-name'),
  lobbyP2Name: document.getElementById('lobby-p2-name'),
  lobbyP2Status: document.getElementById('lobby-p2-status'),
  lobbyWicketsGroup: document.getElementById('lobby-wickets-group'),
  lobbyBigRuns: document.getElementById('lobby-big-runs'),
  lobbyTimerGroup: document.getElementById('lobby-timer-group'),
  lobbySettingsHint: document.getElementById('lobby-settings-hint'),
  btnLeaveRoom: document.getElementById('btn-leave-room'),
  btnStartMatch: document.getElementById('btn-start-match'),

  // Arena
  inningsBadge: document.getElementById('innings-badge'),
  battingTeamLabel: document.getElementById('batting-team-label'),
  scoreReadout: document.getElementById('score-readout'),
  ballsReadout: document.getElementById('balls-readout'),
  chaseBanner: document.getElementById('chase-banner'),
  shotClockPill: document.getElementById('shot-clock-pill'),
  btnExitMatch: document.getElementById('btn-exit-match'),
  ballHistory: document.getElementById('ball-history'),
  leftPlayerCard: document.getElementById('left-player-card'),
  rightPlayerCard: document.getElementById('right-player-card'),
  leftPlayerName: document.getElementById('left-player-name'),
  rightPlayerName: document.getElementById('right-player-name'),
  leftRolePill: document.getElementById('left-role-pill'),
  rightRolePill: document.getElementById('right-role-pill'),
  leftHandBox: document.getElementById('left-hand-box'),
  rightHandBox: document.getElementById('right-hand-box'),
  leftStatusPill: document.getElementById('left-status-pill'),
  rightStatusPill: document.getElementById('right-status-pill'),
  stageCallout: document.getElementById('stage-callout'),
  stageSubtext: document.getElementById('stage-subtext'),
  emoteStage: document.getElementById('emote-stage'),
  emoteBar: document.getElementById('emote-bar'),

  // Trays
  trayTossCall: document.getElementById('tray-toss-call'),
  tossCallHeading: document.getElementById('toss-call-heading'),
  tossCallButtons: document.getElementById('toss-call-buttons'),
  trayTossThrow: document.getElementById('tray-toss-throw'),
  tossThrowHeading: document.getElementById('toss-throw-heading'),
  tossThrowPad: document.getElementById('toss-throw-pad'),
  trayTossChoice: document.getElementById('tray-toss-choice'),
  tossChoiceHeading: document.getElementById('toss-choice-heading'),
  tossChoiceButtons: document.getElementById('toss-choice-buttons'),
  trayPlay: document.getElementById('tray-play'),
  playPrompt: document.getElementById('play-prompt'),
  playThrowPad: document.getElementById('play-throw-pad'),
  trayInningsBreak: document.getElementById('tray-innings-break'),
  inningsBreakText: document.getElementById('innings-break-text'),
  btnStartChase: document.getElementById('btn-start-chase'),
  trayFinished: document.getElementById('tray-finished'),
  matchResultTitle: document.getElementById('match-result-title'),
  matchResultSummary: document.getElementById('match-result-summary'),
  matchScorecard: document.getElementById('match-scorecard'),
  btnRematch: document.getElementById('btn-rematch'),
  btnBackHome: document.getElementById('btn-back-home'),
  topWicketBadge: document.getElementById('top-wicket-badge'),
  wktTab1: document.getElementById('wkt-tab-1'),
  wktTab2: document.getElementById('wkt-tab-2'),
  wicketBreakdownList: document.getElementById('wicket-breakdown-list'),
  roomDock: document.getElementById('room-dock'),
  seriesTally: document.getElementById('series-tally'),
  matchHistoryList: document.getElementById('match-history-list'),
  chatModeBadge: document.getElementById('chat-mode-badge'),
  chatMessages: document.getElementById('chat-messages'),
  chatForm: document.getElementById('chat-form'),
  chatInput: document.getElementById('chat-input')
};

/* ---------- Utilities ---------- */

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function announce(text) {
  els.liveAnnouncer.textContent = '';
  requestAnimationFrame(() => {
    els.liveAnnouncer.textContent = text;
  });
}

function getPlayerName() {
  const saved = localStorage.getItem('hand-kirkat-name') || '';
  const inputVal = els.playerName.value.trim();
  const finalName = inputVal || saved || 'Player';
  if (inputVal) localStorage.setItem('hand-kirkat-name', inputVal);
  return finalName;
}

function showView(view) {
  els.viewHome.hidden = view !== 'home';
  els.viewLobby.hidden = view !== 'lobby';
  els.viewArena.hidden = view !== 'arena';
  els.roomDock.hidden = view === 'home';
  if (view !== 'home') {
    renderRoomDock();
  }
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    showToast(successMsg);
  } catch {
    showToast('Copy failed — copy the URL from your address bar.');
  }
}

/* ---------- Sound Toggle & Dialog ---------- */

const SOUND_ON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
const SOUND_OFF_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>';

function syncSoundUi() {
  const muted = sound.isMuted();
  els.soundToggle.setAttribute('aria-pressed', String(muted));
  els.soundIcon.innerHTML = muted ? SOUND_OFF_SVG : SOUND_ON_SVG;
  els.soundLabel.textContent = muted ? 'Muted' : 'Sound On';
}

els.soundToggle.addEventListener('click', () => {
  sound.setMuted(!sound.isMuted());
  syncSoundUi();
});

els.rulesBtn.addEventListener('click', () => {
  els.rulesDialog.showModal();
});

// Progressive enhancement fallback for <dialog closedby="any">
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

/* ---------- Pill Group Helpers ---------- */

function setActivePill(container, attr, value) {
  for (const btn of container.querySelectorAll('.pill-btn')) {
    const match = String(btn.dataset[attr]) === String(value);
    btn.classList.toggle('is-active', match);
    btn.setAttribute('aria-pressed', String(match));
  }
}

els.homeWicketsGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn) return;
  appState.settings.wickets = Number(btn.dataset.wickets);
  setActivePill(els.homeWicketsGroup, 'wickets', appState.settings.wickets);
});

els.homeBigRuns.addEventListener('change', () => {
  appState.settings.includeBigRuns = els.homeBigRuns.checked;
});

els.homeTimerGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn) return;
  appState.settings.turnTimer = Number(btn.dataset.timer);
  setActivePill(els.homeTimerGroup, 'timer', appState.settings.turnTimer);
});

/* ---------- Lobby Settings Sync ---------- */

function pushLobbySettings() {
  if (!net || !appState.room || appState.room.hostId !== appState.myId) return;
  net.updateSettings(appState.settings);
}

els.lobbyWicketsGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn || btn.disabled) return;
  appState.settings.wickets = Number(btn.dataset.wickets);
  setActivePill(els.lobbyWicketsGroup, 'wickets', appState.settings.wickets);
  pushLobbySettings();
});

els.lobbyBigRuns.addEventListener('change', () => {
  appState.settings.includeBigRuns = els.lobbyBigRuns.checked;
  pushLobbySettings();
});

els.lobbyTimerGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn || btn.disabled) return;
  appState.settings.turnTimer = Number(btn.dataset.timer);
  setActivePill(els.lobbyTimerGroup, 'timer', appState.settings.turnTimer);
  pushLobbySettings();
});

/* ---------- Home & Lobby Actions ---------- */

els.btnCreateRoom.addEventListener('click', () => {
  sound.ensureContext();
  els.btnCreateRoom.disabled = true;
  net.createRoom({
    name: getPlayerName(),
    wickets: appState.settings.wickets,
    includeBigRuns: appState.settings.includeBigRuns,
    turnTimer: appState.settings.turnTimer
  }, (res) => {
    els.btnCreateRoom.disabled = false;
    if (!res?.ok) {
      showToast(res?.error || 'Could not create room.');
      return;
    }
    appState.mode = 'lobby';
    appState.room = res.room;
    renderLobby();
    showView('lobby');
  });
});

els.joinForm.addEventListener('submit', (e) => {
  e.preventDefault();
  sound.ensureContext();
  const code = els.roomCodeInput.value.trim().toUpperCase();
  els.joinError.hidden = true;
  if (!code) {
    els.joinError.textContent = 'Enter a room code.';
    els.joinError.hidden = false;
    return;
  }

  const joinBtn = document.getElementById('btn-join-room');
  joinBtn.disabled = true;
  net.joinRoom({ code, name: getPlayerName() }, (res) => {
    joinBtn.disabled = false;
    if (!res?.ok) {
      els.joinError.textContent = res?.error || 'Unable to join room.';
      els.joinError.hidden = false;
      return;
    }
    appState.mode = 'lobby';
    appState.room = res.room;
    renderLobby();
    showView('lobby');
  });
});

els.btnCopyLink.addEventListener('click', () => {
  if (!appState.room) return;
  const inviteUrl = `${window.location.origin}/?room=${appState.room.code}`;
  copyText(inviteUrl, 'Invite link copied! Send it to your friend.');
});

els.btnCopyCode.addEventListener('click', () => {
  if (!appState.room) return;
  copyText(appState.room.code, `Room code ${appState.room.code} copied!`);
});

els.btnLeaveRoom.addEventListener('click', () => {
  net?.leaveRoom();
  resetToHome();
});

els.btnStartMatch.addEventListener('click', () => {
  net?.startMatch((res) => {
    if (res && !res.ok && res.error) showToast(res.error);
  });
});

function renderLobby() {
  const room = appState.room;
  if (!room) return;

  const isHost = room.hostId === appState.myId;
  els.lobbyCode.textContent = room.code;

  const p1 = room.players[0];
  const p2 = room.players[1];

  els.lobbyP1Name.textContent = p1 ? `${p1.name}${p1.id === appState.myId ? ' (You)' : ''}` : '—';
  if (p2) {
    els.lobbyP2Name.textContent = `${p2.name}${p2.id === appState.myId ? ' (You)' : ''}`;
    els.lobbyP2Status.textContent = 'Ready at crease';
    els.lobbyP2Status.classList.add('status-ready');
  } else {
    els.lobbyP2Name.textContent = 'Waiting for friend…';
    els.lobbyP2Status.textContent = 'Share invite link above';
    els.lobbyP2Status.classList.remove('status-ready');
  }

  appState.settings = { ...room.settings };
  setActivePill(els.lobbyWicketsGroup, 'wickets', room.settings.wickets);
  els.lobbyBigRuns.checked = Boolean(room.settings.includeBigRuns);
  setActivePill(els.lobbyTimerGroup, 'timer', room.settings.turnTimer);

  for (const btn of els.lobbyWicketsGroup.querySelectorAll('.pill-btn')) btn.disabled = !isHost;
  for (const btn of els.lobbyTimerGroup.querySelectorAll('.pill-btn')) btn.disabled = !isHost;
  els.lobbyBigRuns.disabled = !isHost;

  els.lobbySettingsHint.textContent = isHost ? '(Host controls)' : '(Controlled by host)';

  els.btnStartMatch.disabled = !(isHost && room.players.length === 2);
  els.btnStartMatch.textContent = isHost
    ? (room.players.length === 2 ? 'Start Match' : 'Waiting for Opponent…')
    : 'Waiting for Host to Start…';
}

/* ---------- Solo vs Smart AI Local Engine ---------- */

function createSoloMatch() {
  bot.reset();
  const playerName = getPlayerName();
  const includeBigRuns = appState.settings.includeBigRuns;
  const wickets = appState.settings.wickets;
  const callerId = Math.random() < 0.5 ? 'human' : 'bot';

  appState.mode = 'solo';
  appState.myId = 'human';
  appState.lastAnimatedBallKey = null;
  appState.lastAnimatedTossKey = null;
  appState.soloMatchRecorded = false;
  appState.selectedBreakdownInnings = null;

  appState.soloRaw = {
    players: [
      { id: 'human', name: playerName },
      { id: 'bot', name: 'Smart Bot' }
    ],
    wickets,
    includeBigRuns,
    allowedThrows: includeBigRuns ? [1, 2, 3, 4, 5, 6, 10, 20] : [1, 2, 3, 4, 5, 6],
    turnTimer: 0,
    phase: 'toss-call',
    toss: {
      callerId,
      call: null,
      myThrow: null,
      opponentLocked: false,
      revealed: null,
      winnerId: null,
      sum: null,
      outcome: null
    },
    innings: 1,
    battingId: null,
    bowlingId: null,
    target: null,
    scores: {
      1: { runs: 0, wickets: 0, balls: 0, history: [] },
      2: { runs: 0, wickets: 0, balls: 0, history: [] }
    },
    myPick: null,
    opponentLocked: false,
    lastBall: null,
    result: null
  };

  appState.match = appState.soloRaw;
  showView('arena');
  renderArena();

  if (callerId === 'bot') {
    setTimeout(() => {
      if (appState.mode !== 'solo' || !appState.soloRaw) return;
      appState.soloRaw.toss.call = bot.pickTossCall();
      appState.soloRaw.phase = 'toss-throw';
      renderArena();
    }, 650);
  }
}

els.btnPlaySolo.addEventListener('click', () => {
  sound.ensureContext();
  createSoloMatch();
});

function handleSoloTossCall(call) {
  const s = appState.soloRaw;
  if (!s || s.phase !== 'toss-call' || s.toss.callerId !== 'human') return;
  s.toss.call = call;
  s.phase = 'toss-throw';
  renderArena();
}

function handleSoloTossThrow(val) {
  const s = appState.soloRaw;
  if (!s || s.phase !== 'toss-throw' || s.toss.myThrow !== null) return;
  const botThrow = bot.pickTossThrow();
  const sum = val + botThrow;
  const outcome = sum % 2 === 1 ? 'head' : 'tail';
  const callerWon = outcome === s.toss.call;
  const winnerId = callerWon ? s.toss.callerId : (s.toss.callerId === 'human' ? 'bot' : 'human');

  s.toss.myThrow = val;
  s.toss.opponentLocked = true;
  s.toss.revealed = { human: val, bot: botThrow };
  s.toss.sum = sum;
  s.toss.outcome = outcome;
  s.toss.winnerId = winnerId;
  s.phase = 'toss-choice';

  renderArena();

  if (winnerId === 'bot') {
    setTimeout(() => {
      if (appState.mode !== 'solo' || !appState.soloRaw || appState.soloRaw.phase !== 'toss-choice') return;
      handleSoloTossChoice(bot.pickTossChoice(), 'bot');
    }, 1100);
  }
}

function handleSoloTossChoice(choice, actor = 'human') {
  const s = appState.soloRaw;
  if (!s || s.phase !== 'toss-choice' || s.toss.winnerId !== actor) return;
  const other = actor === 'human' ? 'bot' : 'human';
  s.battingId = choice === 'bat' ? actor : other;
  s.bowlingId = choice === 'bat' ? other : actor;
  s.phase = 'playing';
  renderArena();
}

function handleSoloBallPick(val) {
  const s = appState.soloRaw;
  if (!s || s.phase !== 'playing' || appState.isAnimatingReveal) return;

  const botIsBatting = s.battingId === 'bot';
  const botPick = bot.pickBall(s.allowedThrows, botIsBatting);
  bot.recordPlayerThrow(val);

  const batterPick = s.battingId === 'human' ? val : botPick;
  const bowlerPick = s.bowlingId === 'human' ? val : botPick;
  const isOut = batterPick === bowlerPick;
  const runsScored = isOut ? 0 : batterPick;

  const inn = s.scores[s.innings];
  inn.balls += 1;
  if (isOut) inn.wickets += 1;
  else inn.runs += runsScored;

  const entry = {
    ball: inn.balls,
    batterId: s.battingId,
    bowlerId: s.bowlingId,
    batterPick,
    bowlerPick,
    runsScored,
    isOut
  };
  inn.history.push(entry);

  s.lastBall = {
    ...entry,
    innings: s.innings,
    eventType: isOut ? 'out' : (runsScored === 20 ? 'mega20' : runsScored === 10 ? 'ten' : runsScored === 6 ? 'six' : 'runs')
  };
  s.wicketBreakdown = {
    1: computeWicketBreakdown(s.scores[1]),
    2: computeWicketBreakdown(s.scores[2])
  };
  s.myPick = null;
  s.opponentLocked = false;

  if (s.innings === 1 && inn.wickets >= s.wickets) {
    s.target = inn.runs + 1;
    s.phase = 'innings-break';
  } else if (s.innings === 2) {
    if (inn.runs >= s.target) {
      const wLeft = s.wickets - inn.wickets;
      const chaserName = s.players.find((p) => p.id === s.battingId).name;
      s.phase = 'finished';
      s.result = {
        winnerId: s.battingId,
        isTie: false,
        summary: `${chaserName} chased down ${s.target} with ${wLeft} wicket${wLeft === 1 ? '' : 's'} remaining!`
      };
    } else if (inn.wickets >= s.wickets) {
      const firstRuns = s.scores[1].runs;
      if (inn.runs === firstRuns) {
        s.phase = 'finished';
        s.result = { winnerId: null, isTie: true, summary: `Match tied on ${firstRuns} runs!` };
      } else {
        const margin = firstRuns - inn.runs;
        const defName = s.players.find((p) => p.id === s.bowlingId).name;
        s.phase = 'finished';
        s.result = {
          winnerId: s.bowlingId,
          isTie: false,
          summary: `${defName} defended ${firstRuns} and won by ${margin} run${margin === 1 ? '' : 's'}!`
        };
      }
    }
  }

  if (s.phase === 'finished' && !appState.soloMatchRecorded) {
    appState.soloMatchRecorded = true;
    appState.soloHistory.push(buildMatchHistoryEntry(s, appState.soloHistory.length + 1));
    if (appState.soloHistory.length > 25) {
      appState.soloHistory = appState.soloHistory.slice(-25);
    }
    renderRoomDock();
  }

  renderArena();
}

function handleSoloNextInnings() {
  const s = appState.soloRaw;
  if (!s || s.phase !== 'innings-break') return;
  const prev = s.battingId;
  s.battingId = s.bowlingId;
  s.bowlingId = prev;
  s.innings = 2;
  s.phase = 'playing';
  renderArena();
}

/* ---------- Action Dispatchers (Solo + Multiplayer) ---------- */

function dispatchTossCall(call) {
  sound.playLock();
  if (appState.mode === 'solo') handleSoloTossCall(call);
  else net?.tossCall(call);
}

function dispatchTossThrow(value) {
  sound.playLock();
  if (appState.mode === 'solo') handleSoloTossThrow(value);
  else net?.tossThrow(value);
}

function dispatchTossChoice(choice) {
  sound.playLock();
  if (appState.mode === 'solo') handleSoloTossChoice(choice, appState.myId);
  else net?.tossChoice(choice);
}

function dispatchBallPick(value) {
  if (appState.isAnimatingReveal) return;
  sound.playLock();
  if (appState.mode === 'solo') handleSoloBallPick(value);
  else net?.pickBall(value);
}

els.tossCallButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-call]');
  if (!btn || btn.disabled) return;
  dispatchTossCall(btn.dataset.call);
});

els.tossChoiceButtons.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-choice]');
  if (!btn || btn.disabled) return;
  dispatchTossChoice(btn.dataset.choice);
});

els.btnStartChase.addEventListener('click', () => {
  if (appState.mode === 'solo') handleSoloNextInnings();
  else net?.nextInnings();
});

els.btnRematch.addEventListener('click', () => {
  if (appState.mode === 'solo') {
    createSoloMatch();
  } else {
    net?.rematch();
    els.btnRematch.disabled = true;
    els.btnRematch.textContent = 'Waiting for Opponent…';
  }
});

els.btnBackHome.addEventListener('click', () => {
  if (appState.mode === 'multiplayer') net?.leaveRoom();
  resetToHome();
});

els.btnExitMatch.addEventListener('click', () => {
  if (appState.mode === 'multiplayer') net?.leaveRoom();
  resetToHome();
});

els.emoteBar.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-emote]');
  if (!btn || appState.mode !== 'multiplayer') return;
  net?.sendEmote(btn.dataset.emote);
});

function spawnEmote(emoji) {
  const node = document.createElement('span');
  node.className = 'floating-emote';
  node.textContent = emoji;
  els.emoteStage.appendChild(node);
  setTimeout(() => node.remove(), 1600);
}

function resetToHome() {
  clearInterval(appState.timerInterval);
  appState.timerInterval = null;
  appState.mode = 'home';
  appState.room = null;
  appState.match = null;
  appState.soloRaw = null;
  appState.roomHistory = [];
  appState.chatMessages = [];
  appState.soloHistory = [];
  appState.soloChat = [];
  appState.soloMatchRecorded = false;
  appState.selectedBreakdownInnings = null;
  appState.isAnimatingReveal = false;
  showView('home');
}

/* ---------- Throw Pad Rendering ---------- */

function buildThrowPad(container, values, selectedValue, disabled, onPick) {
  container.innerHTML = '';
  for (const val of values) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'throw-btn';
    if (val === 10) btn.classList.add('is-ten');
    if (val === 20) btn.classList.add('is-twenty');
    if (selectedValue === val) btn.classList.add('is-selected');
    btn.disabled = disabled;
    btn.dataset.throwVal = String(val);

    const keyLabel = KEY_LABELS[val] || String(val);
    btn.setAttribute('aria-label', `Throw ${val} (Key ${keyLabel})`);

    btn.innerHTML = `
      <span class="throw-mini-hand">${renderHandSvg(val, { decorative: true, cuffColor: (val === 20 || val === 10) ? '#f59e0b' : '#52525b' })}</span>
      <span class="throw-value">${val}</span>
      <span class="throw-key">[${keyLabel}]</span>
    `;

    btn.addEventListener('click', () => onPick(val));
    container.appendChild(btn);
  }
}

/* ---------- Arena Rendering & Reveal Pump ---------- */

function getLeftRightPlayers(match) {
  const me = match.players.find((p) => p.id === appState.myId) || match.players[0];
  const opp = match.players.find((p) => p.id !== me.id) || match.players[1];
  return { me, opp };
}

function updateHandsStatic(match, me, opp, leftVal, rightVal, revealPop = false) {
  const leftCuff = match.battingId === me.id ? '#10b981' : '#52525b';
  const rightCuff = match.battingId === opp.id ? '#10b981' : '#52525b';

  els.leftHandBox.className = `hand-visual${revealPop ? ' is-revealed' : ''}`;
  els.rightHandBox.className = `hand-visual${revealPop ? ' is-revealed' : ''}`;

  els.leftHandBox.innerHTML = renderHandSvg(leftVal, {
    side: 'left',
    cuffColor: leftCuff,
    playerLabel: `${me.name}'s`
  });
  els.rightHandBox.innerHTML = renderHandSvg(rightVal, {
    side: 'right',
    cuffColor: rightCuff,
    playerLabel: `${opp.name}'s`
  });
}

function runPumpReveal(match, me, opp, leftVal, rightVal, onRevealed) {
  if (prefersReducedMotion.matches) {
    updateHandsStatic(match, me, opp, leftVal, rightVal, false);
    onRevealed();
    return;
  }

  appState.isAnimatingReveal = true;
  updateHandsStatic(match, me, opp, 'fist', 'fist', false);
  els.leftHandBox.classList.add('is-pumping-left');
  els.rightHandBox.classList.add('is-pumping-right');
  els.stageCallout.className = 'stage-callout';
  els.stageCallout.textContent = '1... 2... 3...';
  els.stageSubtext.textContent = 'THROW!';

  sound.playPumpTick(0);
  setTimeout(() => sound.playPumpTick(1), 220);
  setTimeout(() => sound.playPumpTick(2), 440);

  setTimeout(() => {
    appState.isAnimatingReveal = false;
    updateHandsStatic(match, me, opp, leftVal, rightVal, true);
    onRevealed();
  }, 690);
}

function renderScoreboardAndBalls(match, me, opp) {
  const innScore = match.scores[match.innings];
  const batter = match.players.find((p) => p.id === match.battingId);

  if (match.phase === 'toss-call' || match.phase === 'toss-throw' || match.phase === 'toss-choice') {
    els.inningsBadge.textContent = 'TOSS';
    els.battingTeamLabel.textContent = `${me.name} vs ${opp.name}`;
    els.scoreReadout.textContent = `${match.wickets} Wkt${match.wickets === 1 ? '' : 's'}`;
    els.ballsReadout.textContent = match.includeBigRuns ? '1–6 + 10 & 20' : 'Classic 1–6';
    els.chaseBanner.hidden = true;
  } else {
    els.inningsBadge.textContent = match.innings === 1 ? '1ST INNINGS' : '2ND INNINGS';
    els.battingTeamLabel.textContent = batter ? `${batter.name} Batting` : '';
    els.scoreReadout.textContent = `${innScore.runs} / ${innScore.wickets} (${match.wickets})`;
    els.ballsReadout.textContent = `${innScore.balls} ball${innScore.balls === 1 ? '' : 's'}`;

    if (match.innings === 2 && match.target !== null) {
      const need = Math.max(0, match.target - innScore.runs);
      els.chaseBanner.hidden = false;
      els.chaseBanner.textContent = need > 0
        ? `Target ${match.target} · Need ${need}`
        : `Target ${match.target} Reached!`;
    } else {
      els.chaseBanner.hidden = true;
    }
  }

  // Ball chips
  els.ballHistory.innerHTML = '';
  const recent = innScore.history.slice(-14);
  if (recent.length === 0) {
    const empty = document.createElement('span');
    empty.className = 'muted-note';
    empty.textContent = 'No balls bowled yet';
    els.ballHistory.appendChild(empty);
  } else {
    for (const b of recent) {
      const chip = document.createElement('span');
      chip.className = 'ball-chip';
      if (b.isOut) {
        chip.classList.add('is-out');
        chip.textContent = 'W';
      } else {
        if (b.runsScored === 6) chip.classList.add('is-six');
        if (b.runsScored === 10) chip.classList.add('is-ten');
        if (b.runsScored === 20) chip.classList.add('is-twenty');
        chip.textContent = String(b.runsScored);
      }
      els.ballHistory.appendChild(chip);
    }
  }
}

function renderRolePills(match, me, opp) {
  els.leftPlayerName.textContent = `${me.name} (You)`;
  els.rightPlayerName.textContent = opp.name;

  if (!match.battingId) {
    els.leftRolePill.hidden = true;
    els.rightRolePill.hidden = true;
    els.leftPlayerCard.classList.remove('is-active-turn');
    els.rightPlayerCard.classList.remove('is-active-turn');
    return;
  }

  const meBat = match.battingId === me.id;
  els.leftRolePill.hidden = false;
  els.rightRolePill.hidden = false;
  els.leftRolePill.textContent = meBat ? 'Batting' : 'Bowling';
  els.rightRolePill.textContent = meBat ? 'Bowling' : 'Batting';
  els.leftRolePill.className = `role-pill ${meBat ? 'is-bat' : 'is-bowl'}`;
  els.rightRolePill.className = `role-pill ${meBat ? 'is-bowl' : 'is-bat'}`;
  els.leftPlayerCard.classList.toggle('is-active-turn', meBat);
  els.rightPlayerCard.classList.toggle('is-active-turn', !meBat);
}

function renderTrays(match, me, opp) {
  els.trayTossCall.hidden = match.phase !== 'toss-call';
  els.trayTossThrow.hidden = match.phase !== 'toss-throw';
  els.trayTossChoice.hidden = match.phase !== 'toss-choice';
  els.trayPlay.hidden = match.phase !== 'playing';
  els.trayInningsBreak.hidden = match.phase !== 'innings-break';
  els.trayFinished.hidden = match.phase !== 'finished';

  els.emoteBar.hidden = appState.mode !== 'multiplayer';

  if (match.phase === 'toss-call') {
    const iAmCaller = match.toss.callerId === me.id;
    const caller = match.players.find((p) => p.id === match.toss.callerId);
    els.tossCallHeading.textContent = iAmCaller
      ? 'You call the toss: Head (Odd) or Tail (Even)?'
      : `Waiting for ${caller?.name || 'opponent'} to call Head or Tail…`;
    for (const btn of els.tossCallButtons.querySelectorAll('button')) {
      btn.disabled = !iAmCaller;
    }
  }

  if (match.phase === 'toss-throw') {
    const locked = match.toss.myThrow !== null;
    els.tossThrowHeading.textContent = locked
      ? `Locked in ${match.toss.myThrow}! Waiting for ${opp.name}…`
      : `Toss is ${match.toss.call?.toUpperCase()}! Throw 1–6 fingers:`;
    buildThrowPad(els.tossThrowPad, [1, 2, 3, 4, 5, 6], match.toss.myThrow, locked, dispatchTossThrow);
  }

  if (match.phase === 'toss-choice') {
    const iWon = match.toss.winnerId === me.id;
    const winner = match.players.find((p) => p.id === match.toss.winnerId);
    els.tossChoiceHeading.textContent = iWon
      ? 'You won the toss! Choose to Bat or Bowl first:'
      : `${winner?.name || 'Opponent'} won the toss and is choosing…`;
    for (const btn of els.tossChoiceButtons.querySelectorAll('button')) {
      btn.disabled = !iWon;
    }
  }

  if (match.phase === 'playing') {
    const iBat = match.battingId === me.id;
    const locked = match.myPick !== null;
    els.playPrompt.textContent = locked
      ? `Locked in ${match.myPick}! Waiting for ${opp.name}…`
      : (iBat ? 'You are BATTING — Pick your runs!' : `You are BOWLING — Guess ${opp.name}'s throw!`);
    buildThrowPad(
      els.playThrowPad,
      match.allowedThrows,
      match.myPick,
      locked || appState.isAnimatingReveal,
      dispatchBallPick
    );
  }

  if (match.phase === 'innings-break') {
    const first = match.scores[1];
    const firstBatter = match.players.find((p) => p.id === match.battingId);
    els.inningsBreakText.textContent =
      `${firstBatter?.name || '1st Innings'} scored ${first.runs}/${first.wickets} in ${first.balls} balls. Target to win: ${match.target} runs!`;
  }

  if (match.phase === 'finished' && match.result) {
    const iWon = match.result.winnerId === me.id;
    els.matchResultTitle.textContent = match.result.isTie
      ? 'Match Tied'
      : (iWon ? 'Victory' : 'Match Complete');
    els.matchResultSummary.textContent = match.result.summary;

    const p1Inn = match.scores[1];
    const p2Inn = match.scores[2];
    const inn1BatId = p1Inn.history[0]?.batterId;
    const inn2BatId = p2Inn.history[0]?.batterId || (inn1BatId === me.id ? opp.id : me.id);
    const inn1Name = match.players.find((p) => p.id === inn1BatId)?.name || '1st Innings';
    const inn2Name = match.players.find((p) => p.id === inn2BatId)?.name || '2nd Innings';

    const b1 = match.wicketBreakdown?.[1] || computeWicketBreakdown(p1Inn);
    const b2 = match.wicketBreakdown?.[2] || computeWicketBreakdown(p2Inn);
    const top1Text = b1.topWicket ? ` · Top: W${b1.topWicket.wicketNumber} (${b1.topWicket.runs}r)` : '';
    const top2Text = b2.topWicket ? ` · Top: W${b2.topWicket.wicketNumber} (${b2.topWicket.runs}r)` : '';

    els.matchScorecard.innerHTML = `
      <div class="scorecard-box">
        <strong>1st Innings · ${inn1Name}</strong>
        <span>${p1Inn.runs} / ${p1Inn.wickets} (${p1Inn.balls} balls)${top1Text}</span>
      </div>
      <div class="scorecard-box">
        <strong>2nd Innings · ${inn2Name}</strong>
        <span>${p2Inn.runs} / ${p2Inn.wickets} (${p2Inn.balls} balls)${top2Text}</span>
      </div>
    `;

    const myRematch = match.rematchVotes?.includes(me.id);
    els.btnRematch.disabled = Boolean(myRematch);
    els.btnRematch.textContent = myRematch ? 'Waiting for Opponent…' : 'Play Again / Rematch';
  }
}

function updateTimerDisplay(match) {
  clearInterval(appState.timerInterval);
  appState.timerInterval = null;

  if (!match.turnDeadline || (match.phase !== 'playing' && match.phase !== 'toss-throw')) {
    els.shotClockPill.hidden = true;
    return;
  }

  const refresh = () => {
    const secs = Math.max(0, Math.ceil((match.turnDeadline - Date.now()) / 1000));
    els.shotClockPill.hidden = false;
    els.shotClockPill.textContent = `${secs}s`;
    if (secs <= 0) clearInterval(appState.timerInterval);
  };
  refresh();
  appState.timerInterval = setInterval(refresh, 250);
}

/* ---------- Wicket Breakdown, Room History & Chat ---------- */

function renderWicketBreakdown(match) {
  if (!match) return;

  const hasInn2 = match.innings === 2 || match.scores[2].balls > 0;
  let activeInn = appState.selectedBreakdownInnings || match.innings || 1;
  if (activeInn === 2 && !hasInn2) activeInn = 1;

  els.wktTab1.classList.toggle('is-active', activeInn === 1);
  els.wktTab1.setAttribute('aria-pressed', String(activeInn === 1));
  els.wktTab2.classList.toggle('is-active', activeInn === 2);
  els.wktTab2.setAttribute('aria-pressed', String(activeInn === 2));
  els.wktTab2.disabled = !hasInn2;

  const breakdown = match.wicketBreakdown?.[activeInn] || computeWicketBreakdown(match.scores[activeInn]);
  els.wicketBreakdownList.innerHTML = '';

  if (breakdown.wickets.length === 0) {
    els.topWicketBadge.hidden = true;
    const empty = document.createElement('p');
    empty.className = 'muted-note';
    empty.textContent = 'No deliveries recorded for this innings yet.';
    els.wicketBreakdownList.appendChild(empty);
    return;
  }

  const top = breakdown.topWicket;
  if (top) {
    els.topWicketBadge.hidden = false;
    els.topWicketBadge.textContent = `TOP: W${top.wicketNumber} · ${top.runs}r`;
  } else {
    els.topWicketBadge.hidden = true;
  }

  const maxRuns = Math.max(1, ...breakdown.wickets.map((w) => w.runs));

  for (const w of breakdown.wickets) {
    const isTop = Boolean(top && w.wicketNumber === top.wicketNumber && (w.runs > 0 || breakdown.wickets.length === 1));
    const row = document.createElement('div');
    row.className = `wicket-row${isTop ? ' is-top' : ''}`;

    const idEl = document.createElement('div');
    idEl.className = 'wicket-id';
    idEl.textContent = `W${w.wicketNumber}`;
    if (isTop) {
      const topPill = document.createElement('span');
      topPill.className = 'wicket-top-pill';
      topPill.textContent = 'TOP';
      idEl.appendChild(topPill);
    }

    const barWrap = document.createElement('div');
    barWrap.className = 'wicket-bar-wrap';

    const track = document.createElement('div');
    track.className = 'wicket-bar-track';
    const fill = document.createElement('div');
    fill.className = 'wicket-bar-fill';
    fill.style.width = w.runs === 0 ? '4%' : `${Math.max(8, Math.round((w.runs / maxRuns) * 100))}%`;
    track.appendChild(fill);

    const submeta = document.createElement('div');
    submeta.className = 'wicket-submeta';
    const statusText = w.notOut ? 'NOT OUT' : `OUT on ${w.dismissedOn}`;
    const bestShotText = w.highestShot > 0 ? ` · Best ${w.highestShot}` : '';
    submeta.textContent = `${w.balls}b · ${statusText}${bestShotText}`;

    barWrap.appendChild(track);
    barWrap.appendChild(submeta);

    const scoreEl = document.createElement('div');
    scoreEl.className = 'wicket-score';
    scoreEl.textContent = `${w.runs}r`;

    row.appendChild(idEl);
    row.appendChild(barWrap);
    row.appendChild(scoreEl);
    els.wicketBreakdownList.appendChild(row);
  }
}

els.wktTab1.addEventListener('click', () => {
  appState.selectedBreakdownInnings = 1;
  if (appState.match) renderWicketBreakdown(appState.match);
});

els.wktTab2.addEventListener('click', () => {
  if (els.wktTab2.disabled) return;
  appState.selectedBreakdownInnings = 2;
  if (appState.match) renderWicketBreakdown(appState.match);
});

function renderRoomDock() {
  const isSolo = appState.mode === 'solo';
  const history = isSolo ? appState.soloHistory : appState.roomHistory;
  const messages = isSolo ? appState.soloChat : appState.chatMessages;

  els.chatModeBadge.textContent = isSolo ? 'SOLO' : 'LIVE';

  // Series tally
  const winCounts = new Map();
  let ties = 0;
  for (const h of history) {
    if (h.isTie) ties += 1;
    else if (h.winnerName) {
      winCounts.set(h.winnerName, (winCounts.get(h.winnerName) || 0) + 1);
    }
  }
  const tallyParts = [...winCounts.entries()].map(([name, count]) => `${name} ${count}`);
  if (ties > 0) tallyParts.push(`${ties} tie${ties === 1 ? '' : 's'}`);
  els.seriesTally.textContent = history.length === 0
    ? '0 matches'
    : `${history.length} match${history.length === 1 ? '' : 'es'}${tallyParts.length ? ` · ${tallyParts.join(' — ')}` : ''}`;

  // History list (newest first)
  els.matchHistoryList.innerHTML = '';
  if (history.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'muted-note';
    empty.textContent = 'Finished matches in this room appear here.';
    els.matchHistoryList.appendChild(empty);
  } else {
    for (const item of [...history].reverse()) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const topRow = document.createElement('div');
      topRow.className = 'history-top-row';

      const numSpan = document.createElement('span');
      numSpan.className = 'history-match-num';
      numSpan.textContent = `MATCH #${item.matchNumber}`;

      const winSpan = document.createElement('span');
      winSpan.className = `history-winner${item.isTie ? ' is-tie' : ''}`;
      winSpan.textContent = item.isTie ? 'Tie' : `${item.winnerName || 'Winner'} won`;

      topRow.appendChild(numSpan);
      topRow.appendChild(winSpan);

      const scoresEl = document.createElement('div');
      scoresEl.className = 'history-scores';
      const i1 = item.innings[0];
      const i2 = item.innings[1];
      scoresEl.textContent = `${i1.batterName}: ${i1.runs}/${i1.wickets} (${i1.balls}b) · ${i2.batterName}: ${i2.runs}/${i2.wickets} (${i2.balls}b)`;

      li.appendChild(topRow);
      li.appendChild(scoresEl);

      if (item.bestWicket) {
        const bestEl = document.createElement('div');
        bestEl.className = 'history-best-wkt';
        bestEl.textContent = `Top Wicket: ${item.bestWicket.batterName} W${item.bestWicket.wicketNumber} (${item.bestWicket.runs} runs in ${item.bestWicket.balls}b)`;
        li.appendChild(bestEl);
      }

      els.matchHistoryList.appendChild(li);
    }
  }

  // Chat messages
  els.chatMessages.innerHTML = '';
  if (messages.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted-note';
    empty.textContent = isSolo ? 'Chat with Smart Bot during your session.' : 'Say hello to your opponent.';
    els.chatMessages.appendChild(empty);
  } else {
    for (const msg of messages) {
      const row = document.createElement('div');
      row.className = `chat-msg${msg.senderId === appState.myId ? ' is-mine' : ''}`;

      const sender = document.createElement('span');
      sender.className = 'chat-sender';
      sender.textContent = `${msg.senderName}:`;

      const text = document.createElement('span');
      text.className = 'chat-text';
      text.textContent = msg.text;

      row.appendChild(sender);
      row.appendChild(text);
      els.chatMessages.appendChild(row);
    }
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
}

const BOT_REPLIES = [
  'Watch out for the next delivery.',
  'Read that throw cleanly.',
  'High stakes on 10 and 20!',
  'Good contest so far.',
  'Let us see what you throw next.'
];

els.chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = els.chatInput.value.trim().slice(0, 160);
  if (!text) return;
  els.chatInput.value = '';

  if (appState.mode === 'solo') {
    appState.soloChat.push({
      id: `${Date.now()}`,
      senderId: appState.myId,
      senderName: getPlayerName(),
      text
    });
    if (appState.soloChat.length > 60) appState.soloChat = appState.soloChat.slice(-60);
    renderRoomDock();

    setTimeout(() => {
      if (appState.mode !== 'solo') return;
      const reply = BOT_REPLIES[Math.floor(Math.random() * BOT_REPLIES.length)];
      appState.soloChat.push({
        id: `${Date.now()}-bot`,
        senderId: 'bot',
        senderName: 'Smart Bot',
        text: reply
      });
      if (appState.soloChat.length > 60) appState.soloChat = appState.soloChat.slice(-60);
      renderRoomDock();
    }, 450);
    return;
  }

  net?.sendChat(text);
});

function renderArena() {
  const match = appState.match;
  if (!match) return;

  const { me, opp } = getLeftRightPlayers(match);
  renderScoreboardAndBalls(match, me, opp);
  renderRolePills(match, me, opp);
  renderWicketBreakdown(match);
  updateTimerDisplay(match);

  // Lock status pills
  const myLocked = match.phase === 'toss-throw' ? match.toss.myThrow !== null : match.myPick !== null;
  const oppLocked = match.phase === 'toss-throw' ? match.toss.opponentLocked : match.opponentLocked;

  els.leftStatusPill.textContent = myLocked ? 'LOCKED' : 'CHOOSING';
  els.leftStatusPill.className = `lock-pill${myLocked ? ' is-locked' : ''}`;
  els.rightStatusPill.textContent = oppLocked ? 'LOCKED' : 'THINKING';
  els.rightStatusPill.className = `lock-pill${oppLocked ? ' is-locked' : ''}`;

  // Check if a toss throw or ball just resolved so we can run the 1-2-3 pump reveal
  const tossKey = match.toss.revealed ? `${match.toss.revealed[me.id]}-${match.toss.revealed[opp.id]}` : null;
  const ballKey = match.lastBall ? `${match.lastBall.innings}-${match.lastBall.ball}` : null;

  if (match.phase === 'toss-choice' && tossKey && appState.lastAnimatedTossKey !== tossKey) {
    appState.lastAnimatedTossKey = tossKey;
    const leftVal = match.toss.revealed[me.id];
    const rightVal = match.toss.revealed[opp.id];
    const winner = match.players.find((p) => p.id === match.toss.winnerId);

    runPumpReveal(match, me, opp, leftVal, rightVal, () => {
      els.stageCallout.className = 'stage-callout';
      els.stageCallout.textContent = `${match.toss.sum} (${match.toss.outcome.toUpperCase()})!`;
      els.stageSubtext.textContent = `${winner?.name || 'Winner'} won the toss!`;
      sound.playRun(6);
      announce(`Toss total ${match.toss.sum}, ${match.toss.outcome}. ${winner?.name} won the toss.`);
    });
    renderTrays(match, me, opp);
    return;
  }

  if (match.lastBall && ballKey && appState.lastAnimatedBallKey !== ballKey) {
    appState.lastAnimatedBallKey = ballKey;
    const b = match.lastBall;
    const leftVal = b.batterId === me.id ? b.batterPick : b.bowlerPick;
    const rightVal = b.batterId === opp.id ? b.batterPick : b.bowlerPick;
    const batter = match.players.find((p) => p.id === b.batterId);

    renderTrays(match, me, opp);
    runPumpReveal(match, me, opp, leftVal, rightVal, () => {
      if (b.isOut) {
        els.stageCallout.className = 'stage-callout is-out';
        els.stageCallout.textContent = `OUT · ${b.batterPick}`;
        els.stageSubtext.textContent = `${batter?.name || 'Batter'} matched ${b.bowlerPick}`;
        sound.playOut();
        announce(`Out! Both showed ${b.batterPick}. ${batter?.name} is out.`);
      } else {
        const isMega = b.runsScored === 20 || b.runsScored === 10;
        els.stageCallout.className = `stage-callout ${isMega ? 'is-mega' : 'is-runs'}`;
        els.stageCallout.textContent = `+${b.runsScored}`;
        els.stageSubtext.textContent = `${batter?.name || 'Batter'} showed ${b.batterPick} vs ${b.bowlerPick}`;
        sound.playRun(b.runsScored);
        announce(`${batter?.name} scored ${b.runsScored} runs. Bowler showed ${b.bowlerPick}.`);
      }

      if (match.phase === 'finished' && match.result?.winnerId === me.id) {
        setTimeout(() => sound.playVictory(), 350);
      }
      renderTrays(match, me, opp);
    });
    return;
  }

  // Static stage state
  if (match.phase === 'toss-call') {
    updateHandsStatic(match, me, opp, 'fist', 'fist');
    els.stageCallout.className = 'stage-callout';
    els.stageCallout.textContent = 'TOSS TIME';
    els.stageSubtext.textContent = 'Call Head (Odd) or Tail (Even)';
  } else if (match.phase === 'toss-throw') {
    updateHandsStatic(match, me, opp, 'fist', 'fist');
    els.stageCallout.className = 'stage-callout';
    els.stageCallout.textContent = `${match.toss.call?.toUpperCase() || ''} CALLED`;
    els.stageSubtext.textContent = 'Throw 1–6 fingers';
  } else if (match.phase === 'innings-break') {
    els.stageCallout.className = 'stage-callout';
    els.stageCallout.textContent = `TARGET: ${match.target}`;
    els.stageSubtext.textContent = 'Sides swapping for the chase!';
  } else if (match.phase === 'finished') {
    els.stageCallout.className = 'stage-callout is-mega';
    els.stageCallout.textContent = match.result?.isTie ? 'TIE MATCH!' : 'MATCH OVER';
    els.stageSubtext.textContent = match.result?.summary || '';
  } else if (match.phase === 'playing' && !match.lastBall) {
    updateHandsStatic(match, me, opp, 'fist', 'fist');
    els.stageCallout.className = 'stage-callout';
    els.stageCallout.textContent = 'PLAY BALL!';
    els.stageSubtext.textContent = 'Pick your throw below';
  }

  renderTrays(match, me, opp);
}

/* ---------- Keyboard Shortcuts ---------- */

document.addEventListener('keydown', (e) => {
  if (els.rulesDialog.open) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (appState.mode !== 'solo' && appState.mode !== 'multiplayer') return;
  const match = appState.match;
  if (!match) return;

  const key = e.key.toLowerCase();

  if (match.phase === 'toss-call' && match.toss.callerId === appState.myId) {
    if (key === 'h') dispatchTossCall('head');
    if (key === 't') dispatchTossCall('tail');
    return;
  }

  if (match.phase === 'toss-throw' && match.toss.myThrow === null) {
    const n = Number(key);
    if (n >= 1 && n <= 6) dispatchTossThrow(n);
    return;
  }

  if (match.phase === 'playing' && match.myPick === null) {
    const map = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 10, 0: 10, 8: 20 };
    const val = map[key];
    if (val && match.allowedThrows.includes(val)) {
      dispatchBallPick(val);
    }
  }
});

/* ---------- Multiplayer Transport Listeners ---------- */

net = createMultiplayerTransport({
  onConnect(id) {
    appState.myId = id;
  },

  onRoomUpdate(room) {
    appState.room = room;
    if (Array.isArray(room.matchHistory)) {
      appState.roomHistory = room.matchHistory;
    }
    if (Array.isArray(room.chatMessages)) {
      appState.chatMessages = room.chatMessages;
    }
    if (!room.inMatch) {
      appState.mode = 'lobby';
      appState.match = null;
      appState.lastAnimatedBallKey = null;
      appState.lastAnimatedTossKey = null;
      appState.selectedBreakdownInnings = null;
      renderLobby();
      showView('lobby');
    } else if (!els.roomDock.hidden) {
      renderRoomDock();
    }
  },

  onMatchState(match) {
    appState.mode = 'multiplayer';
    appState.match = match;
    if (!match.lastBall && match.phase === 'toss-call') {
      appState.lastAnimatedBallKey = null;
      appState.lastAnimatedTossKey = null;
      appState.selectedBreakdownInnings = null;
    }
    showView('arena');
    renderArena();
  },

  onEmote({ emoji }) {
    spawnEmote(emoji);
  },

  onChatMessage(msg) {
    appState.chatMessages.push(msg);
    if (appState.chatMessages.length > 60) {
      appState.chatMessages = appState.chatMessages.slice(-60);
    }
    renderRoomDock();
  },

  onOpponentLeft({ name }) {
    showToast(`${name} left the room.`);
    appState.match = null;
    if (appState.room) {
      appState.mode = 'lobby';
      renderLobby();
      showView('lobby');
    } else {
      resetToHome();
    }
  }
});

/* ---------- Boot ---------- */

function init() {
  syncSoundUi();
  const savedName = localStorage.getItem('hand-kirkat-name');
  if (savedName) els.playerName.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const invitedCode = params.get('room');
  if (invitedCode) {
    els.roomCodeInput.value = invitedCode.trim().toUpperCase().slice(0, 6);
    els.joinCard.classList.add('is-highlighted');
    els.playerName.focus();
    showToast(`Invited to room ${els.roomCodeInput.value}! Enter your name & click Join.`);
  }
  showView('home');
}

init();
