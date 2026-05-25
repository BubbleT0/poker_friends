const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const RANK_VALUE = Object.fromEntries(RANKS.map((r, i) => [r, i + 2]));

export function createDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) deck.push({ rank, suit, code: `${rank}${suit}` });
  }
  return deck;
}

export function shuffle(deck) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function combinations(arr, k) {
  const res = [];
  function dfs(start, path) {
    if (path.length === k) {
      res.push([...path]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      path.push(arr[i]);
      dfs(i + 1, path);
      path.pop();
    }
  }
  dfs(0, []);
  return res;
}

function compareScore(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] || 0;
    const bv = b[i] || 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

function evaluateFive(cards) {
  const values = cards.map(c => RANK_VALUE[c.rank]).sort((a, b) => b - a);
  const suits = cards.map(c => c.suit);
  const flush = suits.every(s => s === suits[0]);
  const unique = [...new Set(values)].sort((a, b) => b - a);

  let straightHigh = null;
  if (unique.length === 5 && unique[0] - unique[4] === 4) straightHigh = unique[0];
  if (JSON.stringify(unique) === JSON.stringify([14, 5, 4, 3, 2])) straightHigh = 5;

  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (straightHigh && flush) return { rank: 8, name: '同花顺', score: [8, straightHigh] };
  if (groups[0][1] === 4) {
    const kicker = groups.find(g => g[1] === 1)[0];
    return { rank: 7, name: '四条', score: [7, groups[0][0], kicker] };
  }
  if (groups[0][1] === 3 && groups[1][1] === 2) return { rank: 6, name: '葫芦', score: [6, groups[0][0], groups[1][0]] };
  if (flush) return { rank: 5, name: '同花', score: [5, ...values] };
  if (straightHigh) return { rank: 4, name: '顺子', score: [4, straightHigh] };
  if (groups[0][1] === 3) {
    const kickers = groups.filter(g => g[1] === 1).map(g => g[0]).sort((a, b) => b - a);
    return { rank: 3, name: '三条', score: [3, groups[0][0], ...kickers] };
  }
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const pairs = groups.filter(g => g[1] === 2).map(g => g[0]).sort((a, b) => b - a);
    const kicker = groups.find(g => g[1] === 1)[0];
    return { rank: 2, name: '两对', score: [2, ...pairs, kicker] };
  }
  if (groups[0][1] === 2) {
    const kickers = groups.filter(g => g[1] === 1).map(g => g[0]).sort((a, b) => b - a);
    return { rank: 1, name: '一对', score: [1, groups[0][0], ...kickers] };
  }
  return { rank: 0, name: '高牌', score: [0, ...values] };
}

export function evaluateSeven(cards) {
  let best = null;
  for (const five of combinations(cards, 5)) {
    const ev = evaluateFive(five);
    if (!best || compareScore(ev.score, best.score) > 0) best = ev;
  }
  return best;
}

export function compareHands(a, b) {
  return compareScore(a.score, b.score);
}
