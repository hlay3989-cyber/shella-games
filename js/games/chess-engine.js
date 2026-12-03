// محرك الشطرنج (قواعد كاملة: تبييت، أخذ بالمرور، ترقية، كش مات، تعادل) + ذكاء للكمبيوتر بمستويات.
// اللوحة: مصفوفة ٦٤ خانة، الخانة ٠ = a8 (فوق الشمال) و٦٣ = h1. الحروف الكبيرة أبيض، الصغيرة أسود، "." فاضي.
export const START = 'rnbqkbnr' + 'pppppppp' + '.'.repeat(32) + 'PPPPPPPP' + 'RNBQKBNR';
const isW = (c) => c !== '.' && c === c.toUpperCase();
const colOf = (c) => (c === '.' ? null : isW(c) ? 'w' : 'b');
const opp = (t) => (t === 'w' ? 'b' : 'w');
const KN = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KG = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const BD = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const RD = [[-1, 0], [1, 0], [0, -1], [0, 1]];

export const newPos = () => ({ b: START.split(''), turn: 'w', cast: 'KQkq', ep: -1, half: 0, full: 1 });
export const posFromState = (st) => ({ b: st.board.split(''), turn: st.turn, cast: st.cast === '-' ? '' : st.cast, ep: st.ep == null ? -1 : st.ep, half: st.half || 0, full: st.full || 1 });
export const stateFields = (pos) => ({ board: pos.b.join(''), turn: pos.turn, cast: pos.cast || '-', ep: pos.ep, half: pos.half, full: pos.full });
export const posKey = (pos) => pos.b.join('') + pos.turn + (pos.cast || '-');
export const findKing = (b, t) => b.indexOf(t === 'w' ? 'K' : 'k');

export function attacked(b, sq, by) {
  const r = sq >> 3, c = sq & 7;
  const pr = by === 'w' ? r + 1 : r - 1, pawn = by === 'w' ? 'P' : 'p';
  if (pr >= 0 && pr < 8) { if (c > 0 && b[pr * 8 + c - 1] === pawn) return true; if (c < 7 && b[pr * 8 + c + 1] === pawn) return true; }
  const n = by === 'w' ? 'N' : 'n', k = by === 'w' ? 'K' : 'k', bi = by === 'w' ? 'B' : 'b', ro = by === 'w' ? 'R' : 'r', q = by === 'w' ? 'Q' : 'q';
  for (const [dr, dc] of KN) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && b[nr * 8 + nc] === n) return true; }
  for (const [dr, dc] of KG) { const nr = r + dr, nc = c + dc; if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && b[nr * 8 + nc] === k) return true; }
  for (const [dr, dc] of BD) { let nr = r + dr, nc = c + dc; while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) { const p = b[nr * 8 + nc]; if (p !== '.') { if (p === bi || p === q) return true; break; } nr += dr; nc += dc; } }
  for (const [dr, dc] of RD) { let nr = r + dr, nc = c + dc; while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) { const p = b[nr * 8 + nc]; if (p !== '.') { if (p === ro || p === q) return true; break; } nr += dr; nc += dc; } }
  return false;
}
export const inCheck = (pos) => attacked(pos.b, findKing(pos.b, pos.turn), opp(pos.turn));

// حركات "شبه قانونية" (ممكن تسيب الملك في كش) — legalMoves بتفلتر
export function genMoves(pos, capsOnly = false) {
  const { b, turn: me, cast, ep } = pos, out = [];
  const add = (f, t, fl) => out.push(fl ? { f, t, fl } : { f, t });
  for (let s = 0; s < 64; s++) {
    const p = b[s]; if (p === '.' || colOf(p) !== me) continue;
    const lp = p.toLowerCase(), r = s >> 3, c = s & 7;
    if (lp === 'p') {
      const dir = me === 'w' ? -1 : 1, start = me === 'w' ? 6 : 1, last = me === 'w' ? 0 : 7, nr = r + dir;
      const addP = (t, fl) => { if (nr === last) (capsOnly ? ['q'] : ['q', 'r', 'b', 'n']).forEach((pc) => out.push({ f: s, t, p: pc })); else add(s, t, fl); };
      if (nr >= 0 && nr < 8) {
        if (b[nr * 8 + c] === '.') {
          if (!capsOnly || nr === last) addP(nr * 8 + c);
          if (!capsOnly && r === start && b[(r + 2 * dir) * 8 + c] === '.') add(s, (r + 2 * dir) * 8 + c, 'dbl');
        }
        for (const dc of [-1, 1]) {
          const nc = c + dc; if (nc < 0 || nc > 7) continue; const t = nr * 8 + nc;
          if (b[t] !== '.' && colOf(b[t]) !== me) addP(t);
          else if (t === ep && b[t] === '.') add(s, t, 'ep');
        }
      }
    } else if (lp === 'n' || lp === 'k') {
      for (const [dr, dc] of (lp === 'n' ? KN : KG)) {
        const nr = r + dr, nc = c + dc; if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue; const t = nr * 8 + nc;
        if (b[t] === '.' ? !capsOnly : colOf(b[t]) !== me) add(s, t);
      }
      if (lp === 'k' && !capsOnly) {
        const you = opp(me);
        if (me === 'w' && s === 60 && !attacked(b, 60, you)) {
          if (cast.includes('K') && b[61] === '.' && b[62] === '.' && b[63] === 'R' && !attacked(b, 61, you) && !attacked(b, 62, you)) add(60, 62, 'cast');
          if (cast.includes('Q') && b[59] === '.' && b[58] === '.' && b[57] === '.' && b[56] === 'R' && !attacked(b, 59, you) && !attacked(b, 58, you)) add(60, 58, 'cast');
        }
        if (me === 'b' && s === 4 && !attacked(b, 4, you)) {
          if (cast.includes('k') && b[5] === '.' && b[6] === '.' && b[7] === 'r' && !attacked(b, 5, you) && !attacked(b, 6, you)) add(4, 6, 'cast');
          if (cast.includes('q') && b[3] === '.' && b[2] === '.' && b[1] === '.' && b[0] === 'r' && !attacked(b, 3, you) && !attacked(b, 2, you)) add(4, 2, 'cast');
        }
      }
    } else {
      const dirs = lp === 'b' ? BD : lp === 'r' ? RD : BD.concat(RD);
      for (const [dr, dc] of dirs) {
        let nr = r + dr, nc = c + dc;
        while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const t = nr * 8 + nc;
          if (b[t] === '.') { if (!capsOnly) add(s, t); } else { if (colOf(b[t]) !== me) add(s, t); break; }
          nr += dr; nc += dc;
        }
      }
    }
  }
  return out;
}

export function makeMove(pos, m) {
  const b = pos.b.slice(), p = b[m.f], me = pos.turn; let cap = b[m.t];
  b[m.t] = p; b[m.f] = '.';
  if (m.fl === 'ep') { b[m.t + (me === 'w' ? 8 : -8)] = '.'; cap = 'p'; }
  if (m.p) b[m.t] = me === 'w' ? m.p.toUpperCase() : m.p;
  if (m.fl === 'cast') { if (m.t > m.f) { b[m.f + 1] = b[m.f + 3]; b[m.f + 3] = '.'; } else { b[m.f - 1] = b[m.f - 4]; b[m.f - 4] = '.'; } }
  let cast = pos.cast; const rm = (s) => { for (const ch of s) cast = cast.replace(ch, ''); };
  if (p === 'K') rm('KQ'); if (p === 'k') rm('kq');
  if (m.f === 63 || m.t === 63) rm('K'); if (m.f === 56 || m.t === 56) rm('Q'); if (m.f === 7 || m.t === 7) rm('k'); if (m.f === 0 || m.t === 0) rm('q');
  return { b, turn: opp(me), cast, ep: m.fl === 'dbl' ? (m.f + m.t) / 2 : -1, half: (p.toLowerCase() === 'p' || cap !== '.') ? 0 : pos.half + 1, full: pos.full + (me === 'b' ? 1 : 0) };
}

export function legalMoves(pos) {
  const out = [], you = opp(pos.turn);
  for (const m of genMoves(pos)) { const np = makeMove(pos, m); if (!attacked(np.b, findKing(np.b, pos.turn), you)) out.push(m); }
  return out;
}

// نتيجة الوضع: null لو اللعب مكمّل، أو { kind: 'mate'|'stalemate'|'draw50'|'rep'|'material' }
export function outcome(pos, hist) {
  const lm = legalMoves(pos);
  if (!lm.length) return { kind: inCheck(pos) ? 'mate' : 'stalemate' };
  if (pos.half >= 100) return { kind: 'draw50' };
  const k = posKey(pos); let n = 0; (hist || []).forEach((h) => { if (h === k) n++; }); if (n >= 3) return { kind: 'rep' };
  const rest = pos.b.filter((x) => x !== '.' && x.toLowerCase() !== 'k');
  if (!rest.length || (rest.length === 1 && 'nb'.includes(rest[0].toLowerCase()))) return { kind: 'material' };
  return null;
}

// ---------- الذكاء ----------
const VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }, MATE = 100000;
function evalWhite(b) {
  let s = 0;
  for (let i = 0; i < 64; i++) {
    const p = b[i]; if (p === '.') continue;
    const lp = p.toLowerCase(), w = isW(p), r = i >> 3, c = i & 7, cen = 7 - Math.abs(2 * c - 7) / 1 * 0.5 - Math.abs(2 * r - 7) * 0.5; // ٠..٧ تقريباً
    let pos = 0;
    if (lp === 'p') { const adv = w ? 6 - r : r - 1; pos = adv * 7 + (c >= 2 && c <= 5 ? cen * 1.5 : 0); }
    else if (lp === 'n' || lp === 'b') pos = cen * 5;
    else if (lp === 'q') pos = cen * 1.2;
    else if (lp === 'k') pos = (w ? r === 7 : r === 0) ? 14 - cen * 2 : -cen * 4;
    s += w ? VAL[lp] + pos : -(VAL[lp] + pos);
  }
  return s;
}
const order = (moves, b) => moves.map((m) => ({ m, s: (b[m.t] !== '.' ? 10 * VAL[b[m.t].toLowerCase()] - VAL[b[m.f].toLowerCase()] : 0) + (m.p ? 800 : 0) })).sort((x, y) => y.s - x.s).map((x) => x.m);

function quiesce(pos, alpha, beta, ctx, qd) {
  const stand = evalWhite(pos.b) * (pos.turn === 'w' ? 1 : -1);
  if (stand >= beta) return beta; if (stand > alpha) alpha = stand; if (qd >= 4) return stand;
  const you = opp(pos.turn);
  for (const m of order(genMoves(pos, true), pos.b)) {
    const np = makeMove(pos, m); if (attacked(np.b, findKing(np.b, pos.turn), you)) continue;
    const sc = -quiesce(np, -beta, -alpha, ctx, qd + 1);
    if (sc >= beta) return beta; if (sc > alpha) alpha = sc;
  }
  return alpha;
}
function search(pos, depth, alpha, beta, ply, ctx) {
  if ((ctx.nodes++ & 1023) === 0 && Date.now() > ctx.deadline) ctx.abort = true;
  if (ctx.abort) return 0;
  if (depth <= 0) return quiesce(pos, alpha, beta, ctx, 0);
  const you = opp(pos.turn); let legal = 0, best = -Infinity;
  for (const m of order(genMoves(pos), pos.b)) {
    const np = makeMove(pos, m); if (attacked(np.b, findKing(np.b, pos.turn), you)) continue;
    legal++;
    const sc = -search(np, depth - 1, -beta, -alpha, ply + 1, ctx); if (ctx.abort) return 0;
    if (sc > best) best = sc; if (sc > alpha) alpha = sc; if (alpha >= beta) break;
  }
  if (!legal) return inCheck(pos) ? -MATE + ply : 0;
  return best;
}
// level: 'easy' | 'medium' | 'hard' | 'genius'
export function pickBotMove(pos, level) {
  const moves = legalMoves(pos); if (!moves.length) return null;
  if (level === 'easy' && Math.random() < 0.25) return moves[Math.floor(Math.random() * moves.length)];
  const cfg = { easy: [1, 300, 70], medium: [2, 800, 12], hard: [3, 1800, 6], genius: [4, 3200, 3] }[level] || [2, 800, 12];
  const [maxD, ms, noise] = cfg, ctx = { nodes: 0, abort: false, deadline: Date.now() + ms };
  let scored = order(moves, pos.b).map((m) => ({ m, s: 0 })), done = null;
  for (let d = 1; d <= maxD; d++) {
    const cur = []; let alpha = -Infinity;
    for (const x of scored) {
      const np = makeMove(pos, x.m);
      const sc = -search(np, d - 1, -Infinity, -(alpha - noise), 1, ctx); // الحركات القريبة من الأفضل (في حدود noise) بتتحسب بدقة
      if (ctx.abort) break; cur.push({ m: x.m, s: sc }); if (sc > alpha) alpha = sc;
    }
    if (ctx.abort) break;
    cur.sort((a, b) => b.s - a.s); done = cur; scored = cur;
  }
  const pool = done || scored.map((x) => ({ m: x.m, s: 0 }));
  const top = pool[0].s;
  const near = pool.filter((x, i) => i === 0 || x.s > top - noise);
  return near[Math.floor(Math.random() * near.length)].m;
}
