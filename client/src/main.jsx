import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { socket } from './lib/socket';
import './style.css';

function saved() { return { roomCode: localStorage.getItem('roomCode') || '', playerToken: localStorage.getItem('playerToken') || '', nickname: localStorage.getItem('nickname') || '' }; }
function save({ roomCode, playerToken, nickname }) { if (roomCode) localStorage.setItem('roomCode', roomCode); if (playerToken) localStorage.setItem('playerToken', playerToken); if (nickname) localStorage.setItem('nickname', nickname); }
function Card({ card, small }) { const hidden = !card || card.rank === '?'; const red = card?.suit === '♥' || card?.suit === '♦'; return <div className={`card ${small ? 'small' : ''} ${hidden ? 'hidden' : ''} ${red ? 'red' : ''}`}>{hidden ? '🂠' : <><b>{card.rank}</b><span>{card.suit}</span></>}</div>; }

function Lobby({ onLocalCode }) {
  const s = saved();
  const [nickname, setNickname] = useState(s.nickname);
  const [code, setCode] = useState(s.roomCode);
  const [initialChips, setInitialChips] = useState(1000);
  const [smallBlind, setSmallBlind] = useState(5);
  const [bigBlind, setBigBlind] = useState(10);
  const [seconds, setSeconds] = useState(30);
  function rememberName() { localStorage.setItem('nickname', nickname || '朋友'); }
  function create() { rememberName(); socket.emit('room:create', { nickname, initialChips: Number(initialChips), smallBlind: Number(smallBlind), bigBlind: Number(bigBlind), actionTimeoutMs: Number(seconds) * 1000, playerToken: localStorage.getItem('playerToken') || undefined }); }
  function join() { rememberName(); const c = code.trim().toUpperCase(); onLocalCode(c); save({ roomCode: c, nickname }); socket.emit('room:join', { code: c, nickname, playerToken: localStorage.getItem('playerToken') || undefined }); }
  function reconnect() { rememberName(); const c = code.trim().toUpperCase(); onLocalCode(c); save({ roomCode: c, nickname }); socket.emit('room:reconnect', { code: c, nickname, playerToken: localStorage.getItem('playerToken') || undefined }); }
  return <div className="lobby">
    <div className="hero"><div className="badge">Friends Poker · H5</div><h1>线上德州朋友局</h1><p>部署到公网后，朋友不在同一个 Wi-Fi 也能用手机浏览器打开。仅使用虚拟筹码。</p></div>
    <div className="panel"><label>昵称</label><input value={nickname} onChange={e => setNickname(e.target.value)} placeholder="例如：小韩" />
      <div className="grid2"><div><label>初始筹码</label><input type="number" value={initialChips} onChange={e => setInitialChips(e.target.value)} /></div><div><label>操作倒计时/秒</label><input type="number" value={seconds} onChange={e => setSeconds(e.target.value)} /></div></div>
      <div className="grid2"><div><label>小盲</label><input type="number" value={smallBlind} onChange={e => setSmallBlind(e.target.value)} /></div><div><label>大盲</label><input type="number" value={bigBlind} onChange={e => setBigBlind(e.target.value)} /></div></div>
      <button className="primary" onClick={create}>创建房间</button></div>
    <div className="panel"><label>房间码</label><input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="例如 A8K23" /><button onClick={join}>加入房间</button><button onClick={reconnect}>按原座位重连</button><p className="hint">刷新页面或断网后，会用本机保存的 playerToken 回到原座位。</p></div>
  </div>;
}

function Countdown({ room }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  if (!room.turnDeadline || room.status !== 'PLAYING') return null;
  const serverOffset = (room.serverNow || now) - now;
  const left = Math.max(0, Math.ceil((room.turnDeadline - (now + serverOffset)) / 1000));
  const pct = Math.max(0, Math.min(100, (left * 1000 / room.actionTimeoutMs) * 100));
  return <div className="countdown"><span>操作倒计时：{left}s</span><div className="bar"><i style={{ width: `${pct}%` }} /></div></div>;
}
function PlayerRow({ p, isTurn, me }) { return <div className={`player ${isTurn ? 'turn' : ''} ${p.folded ? 'folded' : ''}`}><div className="avatar">{p.nickname?.slice(0, 1) || '?'}</div><div className="pinfo"><div className="pname">{p.nickname}{p.isHost ? ' 👑' : ''}{me ? '（我）' : ''}</div><div className="pmeta">筹码 {p.chips} · 本轮 {p.currentBet} · 总下注 {p.totalBetThisHand}</div>{p.handName && <div className="handname">{p.handName}</div>}</div><div className="pcards">{p.handCards?.map((c, i) => <Card key={i} card={c} small />)}</div><div className="status">{p.folded ? 'Fold' : p.allIn ? 'All-in' : !p.connected ? '离线' : isTurn ? '行动中' : ''}</div></div>; }
function ActionBar({ room, myId }) {
  const me = room.players.find(p => p.id === myId), isMyTurn = room.currentTurnId === myId;
  const [raiseTo, setRaiseTo] = useState(room.currentBet + room.minRaise);
  useEffect(() => setRaiseTo(room.currentBet + room.minRaise), [room.currentBet, room.minRaise]);
  if (!me || room.status !== 'PLAYING') return null;
  const need = Math.max(0, room.currentBet - me.currentBet);
  const act = (type, amount) => socket.emit('game:action', { code: room.code, action: { type, amount } });
  return <div className={`actions ${isMyTurn ? 'active' : ''}`}><div className="turnHint">{isMyTurn ? `轮到你了，需要跟注 ${need}` : '等待其他玩家操作'}</div><div className="buttons"><button disabled={!isMyTurn} onClick={() => act('FOLD')}>弃牌</button><button disabled={!isMyTurn || need !== 0} onClick={() => act('CHECK')}>过牌</button><button disabled={!isMyTurn || need === 0} onClick={() => act('CALL')}>跟注 {need}</button><button disabled={!isMyTurn} onClick={() => act('ALL_IN')}>全下</button></div><div className="raiseBox"><input type="number" value={raiseTo} onChange={e => setRaiseTo(Number(e.target.value))} /><button disabled={!isMyTurn} onClick={() => act('RAISE', raiseTo)}>加注到</button></div></div>;
}
function Chat({ room }) { const [text, setText] = useState(''); const send = () => { if (!text.trim()) return; socket.emit('chat:send', { code: room.code, text }); setText(''); }; return <div className="chat"><div className="chatList">{room.chat?.map((m, i) => <div key={i}><b>{m.nickname}：</b>{m.text}</div>)}</div><div className="chatInput"><input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && send()} placeholder="聊天" /><button onClick={send}>发送</button></div></div>; }

function Table({ room, myId }) {
  const me = room.players.find(p => p.id === myId);
  const sorted = useMemo(() => [...room.players].sort((a, b) => a.seat - b.seat), [room.players]);
  const start = () => socket.emit('game:start', { code: room.code });
  const copyCode = () => navigator.clipboard?.writeText(room.code);
  const shareLink = () => navigator.clipboard?.writeText(window.location.origin);
  return <div className="tablePage"><header className="topbar"><div><b>房间 {room.code}</b><span onClick={copyCode} className="copy">复制房间码</span><span onClick={shareLink} className="copy">复制链接</span></div><div className="phase">{room.phase}</div></header>
    <section className="board"><div className="pot">底池 <b>{room.pot}</b> · 当前下注 <b>{room.currentBet}</b></div><div className="community">{[0,1,2,3,4].map(i => <Card key={i} card={room.communityCards?.[i]} />)}</div><Countdown room={room} /><div className="message">{room.lastMessage || '等待开始'}</div>{room.hostId === myId && room.status !== 'PLAYING' && <button className="primary start" onClick={start}>开始 / 下一局</button>}</section>
    {room.pots?.length > 0 && <section className="pots"><h3>底池结算</h3>{room.pots.map((p, i) => <div key={i}>{i === 0 ? '主池' : `边池 ${i}`}：{p.amount} → {p.winners?.join('、')}（{p.reason}）</div>)}</section>}
    <section className="myHand"><div>我的手牌</div><div>{me?.handCards?.map((c, i) => <Card key={i} card={c} />)}</div></section><ActionBar room={room} myId={myId} />
    <section className="players">{sorted.map(p => <PlayerRow key={p.id} p={p} me={p.id === myId} isTurn={p.id === room.currentTurnId} />)}</section>
    <section className="logs"><h3>牌局记录</h3>{room.logs?.slice(-10).map((l, i) => <div key={i}>{l}</div>)}</section><Chat room={room} /></div>;
}
function App() {
  const [room, setRoom] = useState(null), [playerToken, setPlayerToken] = useState(localStorage.getItem('playerToken') || ''), [toast, setToast] = useState('');
  useEffect(() => {
    const onConnect = () => { const s = saved(); if (s.roomCode && s.playerToken) socket.emit('room:reconnect', s); };
    socket.on('connect', onConnect);
    socket.on('identity', ({ code, playerToken }) => { save({ roomCode: code, playerToken }); setPlayerToken(playerToken); });
    socket.on('room:update', r => { setRoom(r); localStorage.setItem('roomCode', r.code); });
    socket.on('room:created', ({ code, playerToken }) => { save({ roomCode: code, playerToken }); setPlayerToken(playerToken); });
    socket.on('room:joined', ({ code, playerToken }) => { save({ roomCode: code, playerToken }); setPlayerToken(playerToken); });
    socket.on('toast', t => { setToast(t.message); setTimeout(() => setToast(''), 2500); });
    if (socket.connected) onConnect();
    return () => socket.removeAllListeners();
  }, []);
  return <>{toast && <div className="toast">{toast}</div>}{room ? <Table room={room} myId={playerToken} /> : <Lobby onLocalCode={() => {}} />}<footer>仅供朋友娱乐 · 虚拟筹码 · 不支持真钱交易</footer></>;
}
createRoot(document.getElementById('root')).render(<App />);
