const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const { Server } = require('socket.io');
const {
  CLASSIC_THROWS,
  buildMatchHistoryEntry,
  clampWickets,
  createMatchState,
  getAllowedThrows,
  sanitizeStateForPlayer,
  startSecondInnings,
  submitBallPick,
  submitTossCall,
  submitTossChoice,
  submitTossThrow
} = require('./gameEngine');

const PORT = Number(process.env.PORT) || 3000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_EMOTES = new Set(['😂', '🔥', '😱', '👏', '🏏', '💀']);

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.get('/env.js', (_req, res) => {
  res.type('application/javascript').send('window.__HK_SERVER__ = true;\n');
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

/** @type {Map<string, object>} */
const rooms = new Map();

function generateRoomCode() {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 5; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  } while (rooms.has(code));
  return code;
}

function sanitizeName(name, fallback = 'Player') {
  const cleaned = String(name || '').trim().slice(0, 18);
  return cleaned || fallback;
}

function normalizeSettings(raw = {}) {
  const timer = Number.parseInt(raw.turnTimer, 10);
  const allowedTimers = [0, 10, 15];
  return {
    wickets: clampWickets(raw.wickets ?? 3),
    includeBigRuns: raw.includeBigRuns !== undefined ? Boolean(raw.includeBigRuns) : true,
    turnTimer: allowedTimers.includes(timer) ? timer : 0
  };
}

function clearRoomTimers(room) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = null;
  }
  if (room.inningsBreakHandle) {
    clearTimeout(room.inningsBreakHandle);
    room.inningsBreakHandle = null;
  }
}

function getPublicRoomPayload(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    settings: room.settings,
    inMatch: Boolean(room.matchState),
    matchHistory: room.matchHistory || [],
    chatMessages: room.chatMessages || [],
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      rematch: Boolean(p.rematch)
    }))
  };
}

function emitRoomUpdate(room) {
  io.to(room.code).emit('room:update', getPublicRoomPayload(room));
}

function emitMatchState(room) {
  if (!room.matchState) return;
  for (const player of room.players) {
    const payload = sanitizeStateForPlayer(room.matchState, player.id);
    payload.turnDeadline = room.turnDeadline || null;
    payload.rematchVotes = room.players.filter((p) => p.rematch).map((p) => p.id);
    io.to(player.id).emit('match:state', payload);
  }
}

function scheduleTurnTimerIfNeeded(room) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = null;
  }
  room.turnDeadline = null;

  const state = room.matchState;
  if (!state || state.turnTimer <= 0) return;

  if (state.phase !== 'playing' && state.phase !== 'toss-throw') {
    return;
  }

  const durationMs = state.turnTimer * 1000;
  room.turnDeadline = Date.now() + durationMs;

  room.timerHandle = setTimeout(() => {
    room.timerHandle = null;
    room.turnDeadline = null;
    if (!room.matchState) return;

    if (room.matchState.phase === 'toss-throw') {
      for (const p of room.players) {
        if (room.matchState.toss.throws[p.id] === undefined) {
          const rand = CLASSIC_THROWS[Math.floor(Math.random() * CLASSIC_THROWS.length)];
          submitTossThrow(room.matchState, p.id, rand);
        }
      }
      emitMatchState(room);
      scheduleTurnTimerIfNeeded(room);
      return;
    }

    if (room.matchState.phase === 'playing') {
      const allowed = getAllowedThrows(room.matchState.includeBigRuns);
      for (const p of room.players) {
        if (room.matchState.pendingPicks[p.id] === undefined) {
          const rand = allowed[Math.floor(Math.random() * allowed.length)];
          submitBallPick(room.matchState, p.id, rand);
        }
      }
      emitMatchState(room);
      handlePostBallTransitions(room);
    }
  }, durationMs);
}

function handlePostBallTransitions(room) {
  if (!room.matchState) return;

  if (room.matchState.phase === 'innings-break') {
    if (room.timerHandle) {
      clearTimeout(room.timerHandle);
      room.timerHandle = null;
      room.turnDeadline = null;
    }
    if (room.inningsBreakHandle) clearTimeout(room.inningsBreakHandle);
    room.inningsBreakHandle = setTimeout(() => {
      room.inningsBreakHandle = null;
      if (room.matchState && room.matchState.phase === 'innings-break') {
        startSecondInnings(room.matchState);
        scheduleTurnTimerIfNeeded(room);
        emitMatchState(room);
      }
    }, 5000);
    emitMatchState(room);
    return;
  }

  if (room.matchState.phase === 'finished') {
    clearRoomTimers(room);
    room.turnDeadline = null;
    if (!room.matchRecorded) {
      room.matchRecorded = true;
      const entry = buildMatchHistoryEntry(room.matchState, room.matchHistory.length + 1);
      room.matchHistory.push(entry);
      if (room.matchHistory.length > 25) {
        room.matchHistory = room.matchHistory.slice(-25);
      }
      emitRoomUpdate(room);
    }
    emitMatchState(room);
    return;
  }

  scheduleTurnTimerIfNeeded(room);
  emitMatchState(room);
}

function leaveCurrentRoom(socket, reason = 'left') {
  const code = socket.data.roomCode;
  if (!code) return;

  const room = rooms.get(code);
  socket.leave(code);
  socket.data.roomCode = null;
  if (!room) return;

  clearRoomTimers(room);
  const departing = room.players.find((p) => p.id === socket.id);
  room.players = room.players.filter((p) => p.id !== socket.id);

  if (room.players.length === 0) {
    rooms.delete(code);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = room.players[0].id;
  }
  room.matchState = null;
  room.players.forEach((p) => {
    p.rematch = false;
  });

  emitRoomUpdate(room);
  io.to(room.code).emit('room:opponent-left', {
    name: departing ? departing.name : 'Opponent',
    reason
  });
}

io.on('connection', (socket) => {
  socket.on('room:create', (payload = {}, ack) => {
    leaveCurrentRoom(socket);

    const code = generateRoomCode();
    const settings = normalizeSettings(payload);
    const playerName = sanitizeName(payload.name, 'Player 1');

    const room = {
      code,
      hostId: socket.id,
      settings,
      players: [{ id: socket.id, name: playerName, connected: true, rematch: false }],
      matchState: null,
      matchHistory: [],
      chatMessages: [],
      matchRecorded: false,
      timerHandle: null,
      inningsBreakHandle: null,
      turnDeadline: null,
      createdAt: Date.now()
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    emitRoomUpdate(room);
    if (typeof ack === 'function') {
      ack({ ok: true, room: getPublicRoomPayload(room) });
    }
  });

  socket.on('room:join', (payload = {}, ack) => {
    const code = String(payload.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room not found. Check the code or ask for a new link.' });
      return;
    }
    if (room.players.length >= 2) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room is already full (2/2 players).' });
      return;
    }
    if (room.matchState) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Match already in progress.' });
      return;
    }

    leaveCurrentRoom(socket);

    const playerName = sanitizeName(payload.name, 'Player 2');
    room.players.push({ id: socket.id, name: playerName, connected: true, rematch: false });
    socket.join(code);
    socket.data.roomCode = code;

    emitRoomUpdate(room);
    if (typeof ack === 'function') {
      ack({ ok: true, room: getPublicRoomPayload(room) });
    }
  });

  socket.on('room:settings', (payload = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.matchState) return;
    room.settings = normalizeSettings(payload);
    emitRoomUpdate(room);
  });

  socket.on('room:start', (_payload, ack) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Room not found.' });
      return;
    }
    if (room.hostId !== socket.id) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Only the host can start the match.' });
      return;
    }
    if (room.players.length !== 2) {
      if (typeof ack === 'function') ack({ ok: false, error: 'Waiting for a second player to join.' });
      return;
    }

    clearRoomTimers(room);
    room.matchRecorded = false;
    room.players.forEach((p) => {
      p.rematch = false;
    });
    const caller = room.players[Math.floor(Math.random() * 2)];
    room.matchState = createMatchState({
      players: room.players,
      wickets: room.settings.wickets,
      includeBigRuns: room.settings.includeBigRuns,
      turnTimer: room.settings.turnTimer,
      callerId: caller.id
    });

    emitRoomUpdate(room);
    emitMatchState(room);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('match:toss-call', ({ call } = {}, ack) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState) return;
    const res = submitTossCall(room.matchState, socket.id, call);
    if (res.error) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    scheduleTurnTimerIfNeeded(room);
    emitMatchState(room);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('match:toss-throw', ({ value } = {}, ack) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState) return;
    const res = submitTossThrow(room.matchState, socket.id, value);
    if (res.error) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    if (res.resolved) {
      clearRoomTimers(room);
      room.turnDeadline = null;
    }
    emitMatchState(room);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('match:toss-choice', ({ choice } = {}, ack) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState) return;
    const res = submitTossChoice(room.matchState, socket.id, choice);
    if (res.error) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    scheduleTurnTimerIfNeeded(room);
    emitMatchState(room);
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('match:pick', ({ value } = {}, ack) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState) return;
    const res = submitBallPick(room.matchState, socket.id, value);
    if (res.error) {
      if (typeof ack === 'function') ack({ ok: false, error: res.error });
      return;
    }
    if (res.resolved) {
      handlePostBallTransitions(room);
    } else {
      emitMatchState(room);
    }
    if (typeof ack === 'function') ack({ ok: true });
  });

  socket.on('match:next-innings', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState || room.matchState.phase !== 'innings-break') return;
    if (room.inningsBreakHandle) {
      clearTimeout(room.inningsBreakHandle);
      room.inningsBreakHandle = null;
    }
    startSecondInnings(room.matchState);
    scheduleTurnTimerIfNeeded(room);
    emitMatchState(room);
  });

  socket.on('match:rematch', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !room.matchState || room.matchState.phase !== 'finished') return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;
    player.rematch = true;

    if (room.players.length === 2 && room.players.every((p) => p.rematch)) {
      room.matchRecorded = false;
      room.players.forEach((p) => {
        p.rematch = false;
      });
      const caller = room.players[Math.floor(Math.random() * 2)];
      room.matchState = createMatchState({
        players: room.players,
        wickets: room.settings.wickets,
        includeBigRuns: room.settings.includeBigRuns,
        turnTimer: room.settings.turnTimer,
        callerId: caller.id
      });
    }
    emitMatchState(room);
  });

  socket.on('room:chat', ({ text } = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;
    const cleaned = String(text || '').trim().slice(0, 160);
    if (!cleaned) return;

    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: socket.id,
      senderName: player.name,
      text: cleaned,
      timestamp: Date.now()
    };
    room.chatMessages.push(msg);
    if (room.chatMessages.length > 60) {
      room.chatMessages = room.chatMessages.slice(-60);
    }
    io.to(room.code).emit('room:chat', msg);
  });

  socket.on('room:emote', ({ emoji } = {}) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || !ALLOWED_EMOTES.has(emoji)) return;
    io.to(room.code).emit('room:emote', {
      senderId: socket.id,
      emoji
    });
  });

  socket.on('room:leave', () => {
    leaveCurrentRoom(socket, 'left');
  });

  socket.on('disconnect', () => {
    leaveCurrentRoom(socket, 'disconnected');
  });
});

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];
  for (const entries of Object.values(interfaces)) {
    for (const iface of entries || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Hand Kirkat server listening on http://localhost:${PORT}`);
    const lanUrls = getLanUrls(PORT);
    for (const url of lanUrls) {
      console.log(`LAN invite URL base: ${url}`);
    }
    console.log('Tip: Share a ?room=CODE link over LAN, or expose this port via a tunnel for internet play.');
  });
}

module.exports = { app, server, io, rooms };
