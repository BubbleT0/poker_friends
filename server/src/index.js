import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import http from 'http';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  createRoom,
  joinRoom,
  resumeRoom,
  startGame,
  playerAction,
  timeoutAction,
  addChat,
  disconnect,
  getRoom,
  getPlayerIdBySocket,
  view
} from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
app.use(cors());
app.use(express.json());
app.get('/health', (_, res) => res.json({ ok: true }));
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), err => { if (err) res.status(404).send('Client not built yet. Run npm run build first, or use npm run dev.'); });
});
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });
const timers = new Map();
function emitRoom(room) { for (const p of room.players) if (p.socketId) io.to(p.socketId).emit('room:update', view(room, p.id)); }
function clearTurnTimer(room) { const old = timers.get(room.code); if (old) clearTimeout(old); timers.delete(room.code); }
function scheduleTurnTimer(room) {
  clearTurnTimer(room);
  if (!room || room.status !== 'PLAYING' || !room.currentTurnId || !room.turnDeadline) return;
  const delay = Math.max(0, room.turnDeadline - Date.now());
  const expectedPlayerId = room.currentTurnId, expectedDeadline = room.turnDeadline;
  const timer = setTimeout(() => {
    const updated = autoAction(room.code, expectedPlayerId, expectedDeadline);
    if (updated) { emitRoom(updated); scheduleTurnTimer(updated); }
  }, delay + 80);
  timers.set(room.code, timer);
}
function emitAndSchedule(room) { emitRoom(room); scheduleTurnTimer(room); }
function fail(socket, message) { socket.emit('toast', { type: 'error', message }); }
function playerTokenFor(socket, code) { const room = getRoom(code); return getPlayerBySocket(room, socket.id)?.id; }

io.on('connection', socket => {
  socket.on('room:create', payload => {
    try {
      const { room, playerToken } = createRoom(socket.id, payload.nickname, payload);
      socket.join(room.code); socket.emit('identity', { code: room.code, playerToken }); socket.emit('room:created', { code: room.code, playerToken }); emitAndSchedule(room);
    } catch (e) { fail(socket, e.message); }
  });
  socket.on('room:join', ({ code, nickname, playerToken }) => {
    try {
      const { room, playerToken: token } = joinRoom(code, socket.id, nickname, { playerToken });
      socket.join(room.code); socket.emit('identity', { code: room.code, playerToken: token }); socket.emit('room:joined', { code: room.code, playerToken: token }); emitAndSchedule(room);
    } catch (e) { fail(socket, e.message); }
  });
  socket.on('room:reconnect', ({ code, playerToken, nickname }) => {
    try {
      if (!code || !playerToken) return;
      const { room, playerToken: token } = reconnectRoom(code, socket.id, playerToken, nickname);
      socket.join(room.code); socket.emit('identity', { code: room.code, playerToken: token }); emitAndSchedule(room);
    } catch (e) { fail(socket, e.message); }
  });
  socket.on('game:start', ({ code }) => {
    try { emitAndSchedule(startGame(code, playerTokenFor(socket, code))); } catch (e) { fail(socket, e.message); }
  });
  socket.on('game:action', ({ code, action }) => {
    try { emitAndSchedule(playerAction(code, playerTokenFor(socket, code), action)); } catch (e) { fail(socket, e.message); }
  });
  socket.on('chat:send', ({ code, text }) => {
    try { emitAndSchedule(addChat(code, playerTokenFor(socket, code), text)); } catch (e) { fail(socket, e.message); }
  });
  socket.on('room:refresh', ({ code }) => {
    const room = getRoom(code), token = playerTokenFor(socket, code); if (room) socket.emit('room:update', view(room, token));
  });
  socket.on('disconnect', () => { for (const room of disconnect(socket.id)) emitAndSchedule(room); });
});
const PORT = process.env.PORT || 3001;
server.listen(PORT, '0.0.0.0', () => console.log(`Poker server listening on http://0.0.0.0:${PORT}`));
