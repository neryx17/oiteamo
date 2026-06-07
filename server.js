const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

// ── Deck helpers ──────────────────────────────────────────────
const COLORS = ['red', 'blue', 'green', 'yellow'];

function buildDeck() {
  const d = [];
  COLORS.forEach(c => {
    d.push({ c, v: '0' });
    ['1','2','3','4','5','6','7','8','9','skip','reverse','draw2'].forEach(v => {
      d.push({ c, v }); d.push({ c, v });
    });
  });
  for (let i = 0; i < 4; i++) {
    d.push({ c: 'wild', v: 'wild' });
    d.push({ c: 'wild', v: 'wild4' });
  }
  return d;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function canPlay(card, top, activeColor) {
  if (card.c === 'wild') return true;
  if (card.c === activeColor) return true;
  if (card.v === top.v) return true;
  return false;
}

function cardPoints(c) {
  if (['wild', 'wild4'].includes(c.v)) return 50;
  if (['skip', 'reverse', 'draw2'].includes(c.v)) return 20;
  return parseInt(c.v) || 0;
}

// ── Room state ────────────────────────────────────────────────
// room = { players: [socketId, socketId], names: [], hands: [[],[]], deck, top, activeColor,
//          turn: 0, direction: 1, scores: [0,0], saidUno: [false,false], started: false }
const rooms = {};
const socketRoom = {}; // socketId -> roomId

function getOrCreateRoom() {
  // find a waiting room
  for (const [id, room] of Object.entries(rooms)) {
    if (room.players.length === 1 && !room.started) return id;
  }
  const id = Math.random().toString(36).slice(2, 8).toUpperCase();
  rooms[id] = { players: [], names: [], hands: [[], []], deck: [], top: null, activeColor: null,
                turn: 0, direction: 1, scores: [0, 0], saidUno: [false, false], started: false,
                pendingWild: false };
  return id;
}

function startGame(roomId) {
  const room = rooms[roomId];
  const deck = shuffle(buildDeck());
  let top = deck.pop();
  while (top.c === 'wild') { deck.unshift(top); top = deck.pop(); }
  room.deck = deck;
  room.top = top;
  room.activeColor = top.c;
  room.hands = [deck.splice(0, 7), deck.splice(0, 7)];
  room.turn = 0;
  room.direction = 1;
  room.saidUno = [false, false];
  room.pendingWild = false;
  room.started = true;
}

function broadcastState(roomId) {
  const room = rooms[roomId];
  room.players.forEach((sid, idx) => {
    const opp = 1 - idx;
    io.to(sid).emit('state', {
      yourHand: room.hands[idx],
      oppCount: room.hands[opp].length,
      top: room.top,
      activeColor: room.activeColor,
      yourTurn: room.turn === idx,
      direction: room.direction,
      scores: room.scores,
      names: room.names,
      yourIndex: idx,
      pendingWild: room.pendingWild && room.turn === idx
    });
  });
}

function nextTurn(room) {
  room.turn = 1 - room.turn;
}

function applyCardEffect(room, card, playedByIdx) {
  const opp = 1 - playedByIdx;
  if (card.v === 'skip') {
    // skip opponent → stay same player
  } else if (card.v === 'reverse') {
    room.direction *= -1;
    // in 2-player reverse acts like skip
  } else if (card.v === 'draw2') {
    for (let i = 0; i < 2; i++) room.hands[opp].push(room.deck.pop() || { c: 'red', v: '1' });
    // skip opponent
  } else if (card.v === 'wild4') {
    for (let i = 0; i < 4; i++) room.hands[opp].push(room.deck.pop() || { c: 'red', v: '1' });
    room.pendingWild = true;
    // stay same player to pick color
  } else if (card.v === 'wild') {
    room.pendingWild = true;
    // stay same player to pick color
  } else {
    nextTurn(room);
  }
}

// ── Socket events ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log('connect', socket.id);

  socket.on('join', ({ name }) => {
    const roomId = getOrCreateRoom();
    const room = rooms[roomId];
    const idx = room.players.length;
    room.players.push(socket.id);
    room.names.push(name || (idx === 0 ? 'Maju' : 'Caim'));
    socketRoom[socket.id] = roomId;
    socket.join(roomId);

    socket.emit('joined', { roomId, playerIndex: idx });

    if (room.players.length === 2) {
      startGame(roomId);
      io.to(roomId).emit('start', { names: room.names });
      broadcastState(roomId);
    } else {
      socket.emit('waiting', { roomId });
    }
  });

  socket.on('play', ({ cardIndex }) => {
    const roomId = socketRoom[socket.id];
    if (!roomId) return;
    const room = rooms[roomId];
    const idx = room.players.indexOf(socket.id);
    if (room.turn !== idx) return;
    const card = room.hands[idx][cardIndex];
    if (!card || !canPlay(card, room.top, room.activeColor)) return;

    room.hands[idx].splice(cardIndex, 1);
    room.top = card;
    if (card.c !== 'wild') room.activeColor = card.c;

    // UNO check
    if (room.hands[idx].length === 1 && !room.saidUno[idx]) {
      room.hands[idx].push(room.deck.pop() || { c: 'red', v: '1' });
      io.to(roomId).emit('chat', { msg: `${room.names[idx]} esqueceu o UNO! +1 carta de penalidade.` });
    }
    room.saidUno[idx] = false;

    if (room.hands[idx].length === 0) {
      const pts = room.hands[1 - idx].reduce((s, c) => s + cardPoints(c), 0);
      room.scores[idx] += pts;
      io.to(roomId).emit('win', { winner: room.names[idx], pts, scores: room.scores, names: room.names });
      return;
    }

    applyCardEffect(room, card, idx);
    if (!room.pendingWild) broadcastState(roomId);
    else broadcastState(roomId); // still send so client shows color picker
  });

  socket.on('chooseColor', ({ color }) => {
    const roomId = socketRoom[socket.id];
    if (!roomId) return;
    const room = rooms[roomId];
    const idx = room.players.indexOf(socket.id);
    if (!room.pendingWild || room.turn !== idx) return;
    room.activeColor = color;
    room.pendingWild = false;
    nextTurn(room);
    broadcastState(roomId);
  });

  socket.on('draw', () => {
    const roomId = socketRoom[socket.id];
    if (!roomId) return;
    const room = rooms[roomId];
    const idx = room.players.indexOf(socket.id);
    if (room.turn !== idx) return;
    if (!room.deck.length) return;
    const card = room.deck.pop();
    room.hands[idx].push(card);
    if (!canPlay(card, room.top, room.activeColor)) nextTurn(room);
    broadcastState(roomId);
  });

  socket.on('uno', () => {
    const roomId = socketRoom[socket.id];
    if (!roomId) return;
    const room = rooms[roomId];
    const idx = room.players.indexOf(socket.id);
    if (room.hands[idx].length === 1) {
      room.saidUno[idx] = true;
      io.to(roomId).emit('chat', { msg: `${room.names[idx]} gritou UNO! 💜` });
    }
  });

  socket.on('rematch', () => {
    const roomId = socketRoom[socket.id];
    if (!roomId) return;
    const room = rooms[roomId];
    if (!room.rematchVotes) room.rematchVotes = new Set();
    room.rematchVotes.add(socket.id);
    if (room.rematchVotes.size === 2) {
      room.rematchVotes = new Set();
      startGame(roomId);
      io.to(roomId).emit('start', { names: room.names });
      broadcastState(roomId);
    } else {
      const idx = room.players.indexOf(socket.id);
      io.to(roomId).emit('chat', { msg: `${room.names[idx]} quer uma revanche! Aguardando o outro...` });
    }
  });

  socket.on('disconnect', () => {
    const roomId = socketRoom[socket.id];
    if (roomId) {
      const room = rooms[roomId];
      if (room) {
        const idx = room.players.indexOf(socket.id);
        if (idx !== -1) {
          const name = room.names[idx] || 'Jogador';
          io.to(roomId).emit('chat', { msg: `${name} desconectou. Aguardando reconexão...` });
        }
        // Clean up if both gone
        room.players = room.players.filter(id => id !== socket.id);
        if (room.players.length === 0) delete rooms[roomId];
      }
      delete socketRoom[socket.id];
    }
    console.log('disconnect', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`UNO server running on http://localhost:${PORT}`));
