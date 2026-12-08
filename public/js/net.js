import {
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
} from './engine.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_EMOTES = new Set(['😂', '🔥', '😱', '👏', '🏏', '💀']);
const PEER_PREFIX = 'hkirkat-v1-';

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.addEventListener('load', () => {
      script.dataset.loaded = 'true';
      resolve();
    }, { once: true });
    script.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
    document.head.appendChild(script);
  });
}

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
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

function createSocketTransport(handlers) {
  let socket = null;

  const readyPromise = loadScriptOnce('/socket.io/socket.io.js').then(() => {
    socket = window.io();
    socket.on('connect', () => handlers.onConnect?.(socket.id));
    socket.on('room:update', (room) => handlers.onRoomUpdate?.(room));
    socket.on('match:state', (match) => handlers.onMatchState?.(match));
    socket.on('room:emote', (data) => handlers.onEmote?.(data));
    socket.on('room:chat', (msg) => handlers.onChatMessage?.(msg));
    socket.on('room:opponent-left', (data) => handlers.onOpponentLeft?.(data));
    return socket;
  });

  async function withSocket(fn) {
    try {
      const s = await readyPromise;
      return fn(s);
    } catch {
      return null;
    }
  }

  return {
    mode: 'socketio',
    createRoom(payload, ack) {
      withSocket((s) => s.emit('room:create', payload, ack));
    },
    joinRoom(payload, ack) {
      withSocket((s) => s.emit('room:join', payload, ack));
    },
    updateSettings(settings) {
      withSocket((s) => s.emit('room:settings', settings));
    },
    startMatch(ack) {
      withSocket((s) => s.emit('room:start', {}, ack));
    },
    tossCall(call) {
      withSocket((s) => s.emit('match:toss-call', { call }));
    },
    tossThrow(value) {
      withSocket((s) => s.emit('match:toss-throw', { value }));
    },
    tossChoice(choice) {
      withSocket((s) => s.emit('match:toss-choice', { choice }));
    },
    pickBall(value) {
      withSocket((s) => s.emit('match:pick', { value }));
    },
    nextInnings() {
      withSocket((s) => s.emit('match:next-innings'));
    },
    rematch() {
      withSocket((s) => s.emit('match:rematch'));
    },
    sendEmote(emoji) {
      withSocket((s) => s.emit('room:emote', { emoji }));
    },
    sendChat(text) {
      withSocket((s) => s.emit('room:chat', { text }));
    },
    leaveRoom() {
      withSocket((s) => s.emit('room:leave'));
    }
  };
}

function createPeerTransport(handlers) {
  let peer = null;
  let guestConn = null;
  let hostConn = null;
  let role = null; // 'host' | 'guest'
  let myId = null;
  let room = null;

  function clearRoomTimers() {
    if (!room) return;
    if (room.timerHandle) {
      clearTimeout(room.timerHandle);
      room.timerHandle = null;
    }
    if (room.inningsBreakHandle) {
      clearTimeout(room.inningsBreakHandle);
      room.inningsBreakHandle = null;
    }
  }

  function getPublicRoomPayload() {
    if (!room) return null;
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

  function sendToGuest(type, payload) {
    if (guestConn && guestConn.open) {
      guestConn.send({ type, payload });
    }
  }

  function emitRoomUpdate() {
    const payload = getPublicRoomPayload();
    if (!payload) return;
    handlers.onRoomUpdate?.(payload);
    sendToGuest('room:update', payload);
  }

  function emitMatchState() {
    if (!room || !room.matchState) return;
    const rematchVotes = room.players.filter((p) => p.rematch).map((p) => p.id);

    for (const player of room.players) {
      const payload = sanitizeStateForPlayer(room.matchState, player.id);
      payload.turnDeadline = room.turnDeadline || null;
      payload.rematchVotes = rematchVotes;

      if (player.id === myId) {
        handlers.onMatchState?.(payload);
      } else {
        sendToGuest('match:state', payload);
      }
    }
  }

  function scheduleTurnTimerIfNeeded() {
    if (!room) return;
    if (room.timerHandle) {
      clearTimeout(room.timerHandle);
      room.timerHandle = null;
    }
    room.turnDeadline = null;

    const state = room.matchState;
    if (!state || state.turnTimer <= 0) return;
    if (state.phase !== 'playing' && state.phase !== 'toss-throw') return;

    const durationMs = state.turnTimer * 1000;
    room.turnDeadline = Date.now() + durationMs;

    room.timerHandle = setTimeout(() => {
      room.timerHandle = null;
      room.turnDeadline = null;
      if (!room || !room.matchState) return;

      if (room.matchState.phase === 'toss-throw') {
        for (const p of room.players) {
          if (room.matchState.toss.throws[p.id] === undefined) {
            const rand = CLASSIC_THROWS[Math.floor(Math.random() * CLASSIC_THROWS.length)];
            submitTossThrow(room.matchState, p.id, rand);
          }
        }
        emitMatchState();
        scheduleTurnTimerIfNeeded();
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
        emitMatchState();
        handlePostBallTransitions();
      }
    }, durationMs);
  }

  function handlePostBallTransitions() {
    if (!room || !room.matchState) return;

    if (room.matchState.phase === 'innings-break') {
      if (room.timerHandle) {
        clearTimeout(room.timerHandle);
        room.timerHandle = null;
        room.turnDeadline = null;
      }
      if (room.inningsBreakHandle) clearTimeout(room.inningsBreakHandle);
      room.inningsBreakHandle = setTimeout(() => {
        room.inningsBreakHandle = null;
        if (room && room.matchState && room.matchState.phase === 'innings-break') {
          startSecondInnings(room.matchState);
          scheduleTurnTimerIfNeeded();
          emitMatchState();
        }
      }, 5000);
      emitMatchState();
      return;
    }

    if (room.matchState.phase === 'finished') {
      clearRoomTimers();
      room.turnDeadline = null;
      if (!room.matchRecorded) {
        room.matchRecorded = true;
        const entry = buildMatchHistoryEntry(room.matchState, room.matchHistory.length + 1);
        room.matchHistory.push(entry);
        if (room.matchHistory.length > 25) {
          room.matchHistory = room.matchHistory.slice(-25);
        }
        emitRoomUpdate();
      }
      emitMatchState();
      return;
    }

    scheduleTurnTimerIfNeeded();
    emitMatchState();
  }

  function handleHostAction(playerId, type, payload = {}) {
    if (!room) return;

    if (type === 'match:toss-call' && room.matchState) {
      const res = submitTossCall(room.matchState, playerId, payload.call);
      if (!res.error) {
        scheduleTurnTimerIfNeeded();
        emitMatchState();
      }
      return;
    }

    if (type === 'match:toss-throw' && room.matchState) {
      const res = submitTossThrow(room.matchState, playerId, payload.value);
      if (!res.error) {
        if (res.resolved) {
          clearRoomTimers();
          room.turnDeadline = null;
        }
        emitMatchState();
      }
      return;
    }

    if (type === 'match:toss-choice' && room.matchState) {
      const res = submitTossChoice(room.matchState, playerId, payload.choice);
      if (!res.error) {
        scheduleTurnTimerIfNeeded();
        emitMatchState();
      }
      return;
    }

    if (type === 'match:pick' && room.matchState) {
      const res = submitBallPick(room.matchState, playerId, payload.value);
      if (!res.error) {
        if (res.resolved) handlePostBallTransitions();
        else emitMatchState();
      }
      return;
    }

    if (type === 'match:next-innings' && room.matchState?.phase === 'innings-break') {
      if (room.inningsBreakHandle) {
        clearTimeout(room.inningsBreakHandle);
        room.inningsBreakHandle = null;
      }
      startSecondInnings(room.matchState);
      scheduleTurnTimerIfNeeded();
      emitMatchState();
      return;
    }

    if (type === 'match:rematch' && room.matchState?.phase === 'finished') {
      const player = room.players.find((p) => p.id === playerId);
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
      emitMatchState();
      return;
    }

    if (type === 'room:emote' && ALLOWED_EMOTES.has(payload.emoji)) {
      const msg = { senderId: playerId, emoji: payload.emoji };
      handlers.onEmote?.(msg);
      sendToGuest('room:emote', msg);
      return;
    }

    if (type === 'room:chat') {
      const sender = room.players.find((p) => p.id === playerId);
      const cleaned = String(payload.text || '').trim().slice(0, 160);
      if (!sender || !cleaned) return;
      const chatMsg = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        senderId: playerId,
        senderName: sender.name,
        text: cleaned,
        timestamp: Date.now()
      };
      room.chatMessages.push(chatMsg);
      if (room.chatMessages.length > 60) {
        room.chatMessages = room.chatMessages.slice(-60);
      }
      handlers.onChatMessage?.(chatMsg);
      sendToGuest('room:chat', chatMsg);
    }
  }

  function handleGuestDisconnected(reason = 'disconnected') {
    if (!room) return;
    clearRoomTimers();
    const departing = room.players.find((p) => p.id !== myId);
    room.players = room.players.filter((p) => p.id === myId);
    room.matchState = null;
    room.players.forEach((p) => {
      p.rematch = false;
    });
    guestConn = null;
    emitRoomUpdate();
    if (departing) {
      handlers.onOpponentLeft?.({ name: departing.name, reason });
    }
  }

  function cleanupPeer() {
    clearRoomTimers();
    if (guestConn) {
      try { guestConn.close(); } catch { /* ignore */ }
      guestConn = null;
    }
    if (hostConn) {
      try { hostConn.close(); } catch { /* ignore */ }
      hostConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch { /* ignore */ }
      peer = null;
    }
    role = null;
    room = null;
  }

  async function ensurePeerLoaded() {
    if (window.Peer) return;
    await loadScriptOnce('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js');
  }

  function attachGuestConnHandlers(conn, hostPeerRef) {
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'room:join-ack') {
        if (!msg.payload?.ok) {
          cleanupPeer();
        }
        return;
      }
      if (msg.type === 'room:update') {
        handlers.onRoomUpdate?.(msg.payload);
        return;
      }
      if (msg.type === 'match:state') {
        handlers.onMatchState?.(msg.payload);
        return;
      }
      if (msg.type === 'room:emote') {
        handlers.onEmote?.(msg.payload);
        return;
      }
      if (msg.type === 'room:chat') {
        handlers.onChatMessage?.(msg.payload);
        return;
      }
      if (msg.type === 'room:opponent-left') {
        handlers.onOpponentLeft?.(msg.payload);
      }
    });

    conn.on('close', () => {
      if (role === 'guest' && peer === hostPeerRef) {
        handlers.onOpponentLeft?.({ name: 'Host', reason: 'disconnected' });
      }
    });
  }

  return {
    mode: 'peerjs',

    async createRoom(payload = {}, ack) {
      cleanupPeer();
      try {
        await ensurePeerLoaded();
      } catch {
        ack?.({ ok: false, error: 'Could not load P2P multiplayer library. Check your connection.' });
        return;
      }

      const code = generateRoomCode();
      const hostPeerId = `${PEER_PREFIX}${code}`;
      const p = new window.Peer(hostPeerId);
      peer = p;
      role = 'host';

      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanupPeer();
        ack?.({ ok: false, error: 'Timed out creating multiplayer room.' });
      }, 10000);

      p.on('open', (id) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        myId = id;
        handlers.onConnect?.(id);

        room = {
          code,
          hostId: id,
          settings: normalizeSettings(payload),
          players: [{ id, name: sanitizeName(payload.name, 'Player 1'), connected: true, rematch: false }],
          matchState: null,
          matchHistory: [],
          chatMessages: [],
          matchRecorded: false,
          timerHandle: null,
          inningsBreakHandle: null,
          turnDeadline: null
        };

        const publicRoom = getPublicRoomPayload();
        handlers.onRoomUpdate?.(publicRoom);
        ack?.({ ok: true, room: publicRoom });
      });

      p.on('connection', (conn) => {
        conn.on('open', () => {
          if (!room || room.players.length >= 2 || room.matchState) {
            conn.send({
              type: 'room:join-ack',
              payload: { ok: false, error: room?.matchState ? 'Match already in progress.' : 'Room is already full (2/2 players).' }
            });
            setTimeout(() => {
              try { conn.close(); } catch { /* ignore */ }
            }, 150);
            return;
          }

          guestConn = conn;
          const guestId = conn.peer;

          conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;
            if (msg.type === 'room:join') {
              const guestName = sanitizeName(msg.payload?.name, 'Player 2');
              if (!room.players.some((pl) => pl.id === guestId)) {
                room.players.push({ id: guestId, name: guestName, connected: true, rematch: false });
              }
              const publicRoom = getPublicRoomPayload();
              conn.send({ type: 'room:join-ack', payload: { ok: true, room: publicRoom } });
              emitRoomUpdate();
              return;
            }
            if (msg.type === 'room:leave') {
              handleGuestDisconnected('left');
              return;
            }
            handleHostAction(guestId, msg.type, msg.payload);
          });

          conn.on('close', () => {
            if (guestConn === conn) {
              handleGuestDisconnected('disconnected');
            }
          });
        });
      });

      p.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          cleanupPeer();
          ack?.({ ok: false, error: err?.message || 'Unable to create P2P room.' });
        }
      });
    },

    async joinRoom(payload = {}, ack) {
      const code = String(payload.code || '').trim().toUpperCase();
      if (!code) {
        ack?.({ ok: false, error: 'Enter a room code.' });
        return;
      }

      cleanupPeer();
      try {
        await ensurePeerLoaded();
      } catch {
        ack?.({ ok: false, error: 'Could not load P2P multiplayer library. Check your connection.' });
        return;
      }

      const p = new window.Peer();
      peer = p;
      role = 'guest';

      let settled = false;
      const fail = (message) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        cleanupPeer();
        ack?.({ ok: false, error: message });
      };

      const timeout = setTimeout(() => {
        fail('Room not found or host is offline. Check the code or ask for a new link.');
      }, 10000);

      p.on('open', (id) => {
        myId = id;
        handlers.onConnect?.(id);

        const conn = p.connect(`${PEER_PREFIX}${code}`, { reliable: true });
        hostConn = conn;
        attachGuestConnHandlers(conn, p);

        conn.on('open', () => {
          conn.send({
            type: 'room:join',
            payload: { name: sanitizeName(payload.name, 'Player 2') }
          });
        });

        conn.on('data', (msg) => {
          if (msg?.type === 'room:join-ack' && !settled) {
            settled = true;
            clearTimeout(timeout);
            if (!msg.payload?.ok) {
              cleanupPeer();
              ack?.({ ok: false, error: msg.payload?.error || 'Unable to join room.' });
              return;
            }
            handlers.onRoomUpdate?.(msg.payload.room);
            ack?.({ ok: true, room: msg.payload.room });
          }
        });

        conn.on('error', () => {
          fail('Could not connect to room host.');
        });
      });

      p.on('error', (err) => {
        if (err?.type === 'peer-unavailable') {
          fail('Room not found. Check the code or ask your friend to keep the lobby tab open.');
        } else {
          fail(err?.message || 'Unable to join room.');
        }
      });
    },

    updateSettings(settings) {
      if (role !== 'host' || !room || room.matchState) return;
      room.settings = normalizeSettings(settings);
      emitRoomUpdate();
    },

    startMatch(ack) {
      if (!room) {
        ack?.({ ok: false, error: 'Room not found.' });
        return;
      }
      if (role !== 'host') {
        ack?.({ ok: false, error: 'Only the host can start the match.' });
        return;
      }
      if (room.players.length !== 2) {
        ack?.({ ok: false, error: 'Waiting for a second player to join.' });
        return;
      }

      clearRoomTimers();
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

      emitRoomUpdate();
      emitMatchState();
      ack?.({ ok: true });
    },

    tossCall(call) {
      if (role === 'host') handleHostAction(myId, 'match:toss-call', { call });
      else hostConn?.send({ type: 'match:toss-call', payload: { call } });
    },

    tossThrow(value) {
      if (role === 'host') handleHostAction(myId, 'match:toss-throw', { value });
      else hostConn?.send({ type: 'match:toss-throw', payload: { value } });
    },

    tossChoice(choice) {
      if (role === 'host') handleHostAction(myId, 'match:toss-choice', { choice });
      else hostConn?.send({ type: 'match:toss-choice', payload: { choice } });
    },

    pickBall(value) {
      if (role === 'host') handleHostAction(myId, 'match:pick', { value });
      else hostConn?.send({ type: 'match:pick', payload: { value } });
    },

    nextInnings() {
      if (role === 'host') handleHostAction(myId, 'match:next-innings');
      else hostConn?.send({ type: 'match:next-innings', payload: {} });
    },

    rematch() {
      if (role === 'host') handleHostAction(myId, 'match:rematch');
      else hostConn?.send({ type: 'match:rematch', payload: {} });
    },

    sendEmote(emoji) {
      if (role === 'host') handleHostAction(myId, 'room:emote', { emoji });
      else hostConn?.send({ type: 'room:emote', payload: { emoji } });
    },

    sendChat(text) {
      if (role === 'host') handleHostAction(myId, 'room:chat', { text });
      else hostConn?.send({ type: 'room:chat', payload: { text } });
    },

    leaveRoom() {
      if (role === 'host') {
        sendToGuest('room:opponent-left', {
          name: room?.players?.[0]?.name || 'Host',
          reason: 'left'
        });
      } else if (hostConn && hostConn.open) {
        hostConn.send({ type: 'room:leave', payload: {} });
      }
      cleanupPeer();
    }
  };
}

/**
 * Automatically selects Socket.IO when backed by server.js (`window.__HK_SERVER__ === true`)
 * or PeerJS WebRTC on static hosting (e.g., Vercel).
 */
export function createMultiplayerTransport(handlers) {
  if (window.__HK_SERVER__ === true) {
    return createSocketTransport(handlers);
  }
  return createPeerTransport(handlers);
}
