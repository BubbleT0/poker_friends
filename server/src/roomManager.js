import crypto from 'crypto';
import { createDeck, shuffle, evaluateSeven, compareHands } from './poker.js';

const rooms = new Map();
const socketToPlayer = new Map();
const PHASES = ['PRE_FLOP', 'FLOP', 'TURN', 'RIVER'];

function newId(prefix = 'p') {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function roomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function phaseLabel(phase) {
  return ({ PRE_FLOP: '翻牌前', FLOP: '翻牌', TURN: '转牌', RIVER: '河牌', SHOWDOWN: '摊牌', WAITING: '等待中' })[phase] || phase;
}

function publicRoom(room, viewerId = null) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    phase: room.phase,
    smallBlind: room.smallBlind,
    bigBlind: room.bigBlind,
    turnSeconds: room.turnSeconds,
    turnDeadline: room.turnDeadline,
    pot: room.pot,
    sidePots: room.sidePots || [],
    currentBet: room.currentBet,
    minRaise: room.minRaise,
    communityCards: room.communityCards,
    dealerSeat: room.dealerSeat,
    currentTurnId: room.currentTurnId,
    lastMessage: room.lastMessage,
    logs: room.logs.slice(-30),
    chat: room.chat.slice(-30),
    players: room.players.map(p => ({
      id: p.id,
      nickname: p.nickname,
      seat: p.seat,
      chips: p.chips,
      currentBet: p.currentBet,
      totalBetThisHand: p.totalBetThisHand,
      folded: p.folded,
      allIn: p.allIn,
      connected: p.connected,
      isHost: p.id === room.hostId,
      handCards: p.id === viewerId || room.phase === 'SHOWDOWN' || room.status === 'WAITING_NEXT' ? p.handCards : p.handCards.map(() => ({ code: '??', rank: '?', suit: '?' })),
      handName: p.handName || null
    }))
  };
}

function createPlayer(socketId, nickname, seat, chips) {
  const id = newId();
  return {
    id,
    socketId,
    nickname: nickname || `玩家${seat + 1}`,
    seat,
    chips,
    handCards: [],
    currentBet: 0,
    totalBetThisHand: 0,
    folded: false,
    allIn: false,
    connected: true,
    acted: false,
    handName: null,
    eval: null
  };
}

function bindSocket(room, player, socketId) {
  if (player.socketId && player.socketId !== socketId) socketToPlayer.delete(player.socketId);
  player.socketId = socketId;
  player.connected = true;
  socketToPlayer.set(socketId, { code: room.code, playerId: player.id });
}

function activePlayers(room) {
  return room.players.filter(p => !p.folded && !p.allIn && p.chips > 0 && p.handCards.length > 0);
}

function notFoldedPlayers(room) {
  return room.players.filter(p => !p.folded && p.handCards.length > 0);
}

function findNextPlayer(room, fromSeat) {
  if (activePlayers(room).length === 0) return null;
  for (let step = 1; step <= room.players.length; step++) {
    const seat = (fromSeat + step) % room.players.length;
    const p = room.players.find(x => x.seat === seat);
    if (p && !p.folded && !p.allIn && p.chips > 0 && p.handCards.length > 0) return p;
  }
  return null;
}

function setTurn(room, player) {
  room.currentTurnId = player?.id || null;
  room.turnDeadline = player ? Date.now() + room.turnSeconds * 1000 : null;
}

function resetRoundBets(room) {
  room.players.forEach(p => {
    p.currentBet = 0;
    p.acted = false;
  });
  room.currentBet = 0;
  room.minRaise = room.bigBlind;
}

function bet(room, player, amount) {
  const real = Math.max(0, Math.min(Number(amount || 0), player.chips));
  player.chips -= real;
  player.currentBet += real;
  player.totalBetThisHand += real;
  room.pot += real;
  if (player.chips === 0) player.allIn = true;
  return real;
}

function everyoneSettled(room) {
  const candidates = activePlayers(room);
  if (candidates.length === 0) return true;
  return candidates.every(p => p.acted && p.currentBet === room.currentBet);
}

function computeSidePots(room) {
  const levels = [...new Set(room.players.map(p => p.totalBetThisHand).filter(v => v > 0))].sort((a, b) => a - b);
  const pots = [];
  let prev = 0;
  for (const level of levels) {
    const contributors = room.players.filter(p => p.totalBetThisHand >= level);
    const amount = (level - prev) * contributors.length;
    const eligible = contributors.filter(p => !p.folded && p.handCards.length > 0);
    if (amount > 0) pots.push({ amount, level, eligibleIds: eligible.map(p => p.id) });
    prev = level;
  }
  return pots;
}

function ensureEvaluations(room) {
  const contenders = notFoldedPlayers(room);
  contenders.forEach(p => {
    if (!p.eval) {
      const ev = evaluateSeven([...p.handCards, ...room.communityCards]);
      p.eval = ev;
      p.handName = ev.name;
    }
  });
}

function settlePots(room, reason) {
  room.phase = 'SHOWDOWN';
  room.status = 'WAITING_NEXT';
  setTurn(room, null);

  while (room.communityCards.length < 5 && room.deck.length) room.communityCards.push(room.deck.pop());
  const needEval = notFoldedPlayers(room).length > 1;
  if (needEval) ensureEvaluations(room);

  const pots = computeSidePots(room);
  const summary = [];
  for (const pot of pots) {
    const eligible = pot.eligibleIds.map(id => room.players.find(p => p.id === id)).filter(Boolean);
    if (eligible.length === 0) continue;
    let winners = eligible;
    let handName = reason;
    if (eligible.length > 1) {
      let best = eligible[0].eval;
      for (const p of eligible.slice(1)) if (compareHands(p.eval, best) > 0) best = p.eval;
      winners = eligible.filter(p => compareHands(p.eval, best) === 0);
      handName = best.name;
    }
    const share = Math.floor(pot.amount / winners.length);
    let remainder = pot.amount - share * winners.length;
    winners.sort((a, b) => a.seat - b.seat).forEach(w => {
      w.chips += share + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder -= 1;
    });
    summary.push(`${winners.map(w => w.nickname).join('、')} 赢 ${pot.amount}（${handName}）`);
  }

  room.sidePots = pots.map((p, i) => ({ index: i + 1, amount: p.amount, eligibleIds: p.eligibleIds }));
  room.pot = 0;
  room.currentBet = 0;
  room.lastMessage = summary.join('；') || '本局结束';
  room.logs.push(room.lastMessage);
}

function allRemainingAllInOrNoAction(room) {
  return notFoldedPlayers(room).length > 1 && activePlayers(room).length === 0;
}

function advancePhase(room) {
  if (notFoldedPlayers(room).length === 1) {
    settlePots(room, '其他玩家弃牌');
    return;
  }
  if (allRemainingAllInOrNoAction(room)) {
    settlePots(room, '全下摊牌');
    return;
  }

  const idx = PHASES.indexOf(room.phase);
  if (idx === -1) return;

  if (room.phase === 'PRE_FLOP') room.communityCards.push(room.deck.pop(), room.deck.pop(), room.deck.pop());
  if (room.phase === 'FLOP') room.communityCards.push(room.deck.pop());
  if (room.phase === 'TURN') room.communityCards.push(room.deck.pop());
  if (room.phase === 'RIVER') {
    settlePots(room, '摊牌');
    return;
  }

  room.phase = PHASES[idx + 1];
  resetRoundBets(room);
  room.logs.push(`进入 ${phaseLabel(room.phase)}`);

  if (allRemainingAllInOrNoAction(room)) {
    settlePots(room, '全下摊牌');
    return;
  }

  const next = findNextPlayer(room, room.dealerSeat);
  setTurn(room, next);
  if (!next) settlePots(room, '摊牌');
}

function afterAction(room, player) {
  if (notFoldedPlayers(room).length === 1) {
    settlePots(room, '其他玩家弃牌');
    return;
  }
  if (allRemainingAllInOrNoAction(room)) {
    settlePots(room, '全下摊牌');
    return;
  }
  if (everyoneSettled(room)) {
    advancePhase(room);
    return;
  }
  const next = findNextPlayer(room, player.seat);
  setTurn(room, next);
}

function applyAction(room, p, action, source = 'player') {
  if (!p || p.folded || p.allIn || p.handCards.length === 0) throw new Error('当前玩家不能操作');

  const type = action.type;
  if (type === 'FOLD') {
    p.folded = true;
    p.acted = true;
    room.logs.push(`${p.nickname}${source === 'timeout' ? ' 超时' : ''}弃牌`);
  } else if (type === 'CHECK') {
    if (p.currentBet !== room.currentBet) throw new Error('当前不能过牌，需要跟注或弃牌');
    p.acted = true;
    room.logs.push(`${p.nickname}${source === 'timeout' ? ' 超时自动' : ''}过牌`);
  } else if (type === 'CALL') {
    const need = room.currentBet - p.currentBet;
    if (need <= 0) throw new Error('无需跟注，可以过牌');
    const paid = bet(room, p, need);
    p.acted = true;
    room.logs.push(`${p.nickname} 跟注 ${paid}`);
  } else if (type === 'RAISE') {
    const target = Number(action.amount || 0);
    if (target <= room.currentBet) throw new Error('加注额必须大于当前下注');
    if (target - room.currentBet < room.minRaise) throw new Error(`最小加注幅度为 ${room.minRaise}`);
    const need = target - p.currentBet;
    if (need <= 0) throw new Error('加注金额无效');
    const oldBet = room.currentBet;
    bet(room, p, need);
    room.currentBet = Math.max(room.currentBet, p.currentBet);
    room.minRaise = room.currentBet - oldBet;
    room.players.forEach(x => { if (!x.folded && !x.allIn && x.id !== p.id) x.acted = false; });
    p.acted = true;
    room.logs.push(`${p.nickname} 加注到 ${p.currentBet}`);
  } else if (type === 'ALL_IN') {
    const oldBet = room.currentBet;
    bet(room, p, p.chips);
    if (p.currentBet > room.currentBet) {
      const raiseSize = p.currentBet - oldBet;
      room.currentBet = p.currentBet;
      if (raiseSize >= room.minRaise) {
        room.minRaise = raiseSize;
        room.players.forEach(x => { if (!x.folded && !x.allIn && x.id !== p.id) x.acted = false; });
      }
    }
    p.acted = true;
    room.logs.push(`${p.nickname} 全下到 ${p.currentBet}`);
  } else {
    throw new Error('未知操作');
  }

  afterAction(room, p);
  return room;
}

export function createRoom(socketId, nickname, opts = {}) {
  const code = roomCode();
  const initialChips = Math.max(100, Number(opts.initialChips || 1000));
  const smallBlind = Math.max(1, Number(opts.smallBlind || 5));
  const bigBlind = Math.max(smallBlind * 2, Number(opts.bigBlind || 10));
  const turnSeconds = Math.min(120, Math.max(10, Number(opts.turnSeconds || 30)));
  const host = createPlayer(socketId, nickname, 0, initialChips);
  const room = {
    code,
    hostId: host.id,
    status: 'WAITING',
    phase: 'WAITING',
    initialChips,
    smallBlind,
    bigBlind,
    turnSeconds,
    turnDeadline: null,
    pot: 0,
    sidePots: [],
    currentBet: 0,
    minRaise: bigBlind,
    communityCards: [],
    deck: [],
    dealerSeat: 0,
    currentTurnId: null,
    lastMessage: '房间已创建',
    logs: ['房间已创建'],
    chat: [],
    players: [host]
  };
  socketToPlayer.set(socketId, { code, playerId: host.id });
  rooms.set(code, room);
  return { room, playerId: host.id };
}

export function joinRoom(code, socketId, nickname) {
  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) throw new Error('房间不存在');
  if (room.players.length >= 9) throw new Error('房间已满');
  if (!['WAITING', 'WAITING_NEXT'].includes(room.status)) throw new Error('牌局进行中，请使用原身份重连，不能新加入');
  const seat = room.players.length;
  const p = createPlayer(socketId, nickname, seat, room.initialChips);
  socketToPlayer.set(socketId, { code: room.code, playerId: p.id });
  room.players.push(p);
  room.logs.push(`${p.nickname} 加入房间`);
  return { room, playerId: p.id };
}

export function resumeRoom(code, socketId, playerId) {
  const room = rooms.get(String(code || '').toUpperCase());
  if (!room) throw new Error('房间不存在');
  const p = room.players.find(x => x.id === playerId);
  if (!p) throw new Error('找不到你的原玩家身份，请重新加入或联系房主下一局再加');
  bindSocket(room, p, socketId);
  room.logs.push(`${p.nickname} 已重连`);
  return { room, playerId: p.id };
}

export function startGame(code, playerId) {
  const room = rooms.get(code);
  if (!room) throw new Error('房间不存在');
  if (room.hostId !== playerId) throw new Error('只有房主可以开始');
  room.players = room.players.filter(p => p.chips > 0 || p.id === room.hostId);
  if (room.players.length < 2) throw new Error('至少需要 2 名玩家');

  room.status = 'PLAYING';
  room.phase = 'PRE_FLOP';
  room.deck = shuffle(createDeck());
  room.communityCards = [];
  room.pot = 0;
  room.sidePots = [];
  room.currentBet = room.bigBlind;
  room.minRaise = room.bigBlind;
  room.lastMessage = '新一局开始';
  room.logs.push('新一局开始');

  room.players.forEach((p, i) => {
    p.seat = i;
    p.handCards = [room.deck.pop(), room.deck.pop()];
    p.currentBet = 0;
    p.totalBetThisHand = 0;
    p.folded = false;
    p.allIn = false;
    p.acted = false;
    p.handName = null;
    p.eval = null;
  });

  room.dealerSeat = room.players.length <= 1 ? 0 : (room.dealerSeat + 1) % room.players.length;
  const sbSeat = room.players.length === 2 ? room.dealerSeat : (room.dealerSeat + 1) % room.players.length;
  const bbSeat = (sbSeat + 1) % room.players.length;
  const sb = room.players.find(p => p.seat === sbSeat);
  const bb = room.players.find(p => p.seat === bbSeat);
  bet(room, sb, room.smallBlind);
  bet(room, bb, room.bigBlind);
  sb.acted = true;
  bb.acted = true;
  const first = findNextPlayer(room, bbSeat);
  setTurn(room, first);
  if (!first) settlePots(room, '全下摊牌');
  return room;
}

export function playerAction(code, playerId, action) {
  const room = rooms.get(code);
  if (!room) throw new Error('房间不存在');
  if (room.status !== 'PLAYING') throw new Error('当前没有进行中的牌局');
  if (room.currentTurnId !== playerId) throw new Error('还没轮到你操作');
  const p = room.players.find(x => x.id === playerId);
  return applyAction(room, p, action);
}

export function timeoutAction(code) {
  const room = rooms.get(code);
  if (!room || room.status !== 'PLAYING' || !room.currentTurnId) return room;
  if (!room.turnDeadline || Date.now() < room.turnDeadline) return room;
  const p = room.players.find(x => x.id === room.currentTurnId);
  if (!p) return room;
  const need = Math.max(0, room.currentBet - p.currentBet);
  const action = need === 0 ? { type: 'CHECK' } : { type: 'FOLD' };
  return applyAction(room, p, action, 'timeout');
}

export function addChat(code, playerId, text) {
  const room = rooms.get(code);
  if (!room) throw new Error('房间不存在');
  const p = room.players.find(x => x.id === playerId);
  room.chat.push({ nickname: p?.nickname || '游客', text: String(text || '').slice(0, 120), ts: Date.now() });
  return room;
}

export function disconnect(socketId) {
  const info = socketToPlayer.get(socketId);
  if (!info) return null;
  const room = rooms.get(info.code);
  if (!room) return null;
  const p = room.players.find(x => x.id === info.playerId);
  if (p && p.socketId === socketId) {
    p.connected = false;
    room.logs.push(`${p.nickname} 断开连接，可刷新页面重连`);
  }
  socketToPlayer.delete(socketId);
  return room;
}

export function getPlayerIdBySocket(socketId) {
  return socketToPlayer.get(socketId)?.playerId || null;
}

export function getRoom(code) { return rooms.get(String(code || '').toUpperCase()); }
export function allRooms() { return [...rooms.values()]; }
export function view(room, viewerId) { return publicRoom(room, viewerId); }
