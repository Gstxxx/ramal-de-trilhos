const crypto = require('crypto');
const { kv } = require('./_store');
const { cleanName, isId, readBody, fail, checkOwner } = require('./_lib');
// O mesmo gerador do jogo: com a seed e o nível o servidor refaz o mapa e confere a solução enviada.
const { LV, buildPuzzle, WEEK, weekMult, weekKey, weekEnd } = require('../core.js');

// Semanal (R$ virtuais): dinheiro de mentira, sem compra nem saque. Cada jogador começa a semana com WEEK.START,
// aposta antes de cada mapa e recebe aposta × multiplicador se vencer. As regras numéricas ficam em core.js (WEEK).
//
// wk:wallet:<id>      = { id, wk, name, balance, n, wins, best, round, last }
//                       round = rodada aberta { roundId, seed, lvl, stake, t0 } (a aposta já saiu do saldo)
//                       last  = resumo da última rodada encerrada (o finish repetido devolve o mesmo resumo)
// wk:rank:<semana>    = [{ id, name, balance, n, at }] por saldo, todo mundo que jogou na semana (até RANK_KEEP)
// wk:seq:<id>:<sem>:<n> e wk:done:<roundId>: travas gravadas com { nx } para que dois pedidos ao mesmo tempo
//                       não abram duas rodadas nem paguem a mesma rodada duas vezes.
//
// GET  ?id=                     carteira da semana atual (saldo, rodada aberta, quebrou)
// GET  ?rank=week[&week=][&id=] ranking por saldo: top RANK_TOP + a posição de id + top 3 da semana passada
// POST {action:'start', id, token, name, stake, lvl}                 abre uma rodada
// POST {action:'finish', id, token, roundId, pm, errors, result}     encerra (result 'win' | 'lose')
const RANK_TOP = 50;
const RANK_KEEP = 1000;
const PREV_TOP = 3;
const WEEK_MS = 7 * 864e5;

const walletKey = (id) => 'wk:wallet:' + id;
const rankKey = (wk) => 'wk:rank:' + wk;
const isWeek = (s) => typeof s === 'string' && /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/.test(s);
const isRoundId = (s) => typeof s === 'string' && /^[a-f0-9]{24}$/.test(s);
const byBalance = (a, b) => b.balance - a.balance || a.at - b.at;
const limitMs = (lvl) => LV[lvl].t * 1000;

const fresh = (id, wk) => ({ id, wk, name: '', balance: WEEK.START, n: 0, wins: 0, best: 0, round: null, last: null });

// Rodada aberta que passou do tempo do nível + WEEK.GRACE: perdida (a aposta já tinha saído do saldo).
function expire(w, now) {
  const r = w.round;
  if (!r || now - r.t0 <= limitMs(r.lvl) + WEEK.GRACE * 1000) return false;
  w.last = { roundId: r.roundId, lvl: r.lvl, stake: r.stake, result: 'lose', reason: 'expirou', payout: 0,
    secs: Math.round((now - r.t0) / 1000), at: now };
  w.round = null;
  return true;
}

// Carteira valendo agora. Uma rodada que começou na semana passada e ainda está no tempo continua valendo para
// a semana em que começou; fora isso, carteira de outra semana recomeça em WEEK.START.
// changed = precisa gravar (houve expiração); a carteira nova só é gravada na primeira aposta.
async function loadWallet(id, now) {
  let w = await kv.get(walletKey(id));
  const wk = weekKey(now);
  let changed = false;
  if (w && w.round && expire(w, now)) changed = true;
  if (!w || (w.wk !== wk && !w.round)) {
    const old = w;
    w = fresh(id, wk);
    if (old) w.name = old.name || '';
  }
  return { w, changed };
}

async function saveWallet(w) { await kv.set(walletKey(w.id), w); }

async function rankList(wk) {
  const l = await kv.get(rankKey(wk));
  return Array.isArray(l) ? l.filter((e) => e && typeof e.balance === 'number') : [];
}
async function updateRank(w, now) {
  const all = await rankList(w.wk);
  const prev = all.find((e) => e.id === w.id), list = all.filter((e) => e.id !== w.id);
  list.push({ id: w.id, name: w.name, balance: w.balance, n: w.n, at: prev && prev.balance === w.balance ? prev.at : now });
  list.sort(byBalance);
  const kept = list.slice(0, RANK_KEEP);
  await kv.set(rankKey(w.wk), kept);
  return kept.findIndex((e) => e.id === w.id) + 1;
}
const rankOf = async (w) => (await rankList(w.wk)).findIndex((e) => e.id === w.id) + 1;

// O que o dono vê da carteira (a seed só serve para refazer o próprio mapa; não dá nada a quem não tem o token).
function view(w, now, extra) {
  const r = w.round;
  return {
    week: w.wk, current: w.wk === weekKey(now), ends: weekEnd(now), start: WEEK.START,
    balance: w.balance, broke: w.balance <= 0 && !r, n: w.n, wins: w.wins, best: w.best,
    round: r ? { roundId: r.roundId, seed: r.seed, lvl: r.lvl, stake: r.stake, elapsed: now - r.t0, limit: limitMs(r.lvl) } : null,
    last: w.last, ...extra,
  };
}

function cleanEntry(e) { return { id: e.id, name: e.name, balance: e.balance, n: e.n }; }

async function getRank(q, now) {
  const cur = weekKey(now);
  const wk = q.week === undefined ? cur : q.week;
  if (!isWeek(wk)) return { error: 'Semana inválida.' };
  const list = await rankList(wk);
  const out = { week: wk, current: wk === cur, ends: weekEnd(now), list: list.slice(0, RANK_TOP).map(cleanEntry), me: null, total: list.length };
  if (isId(q.id)) {
    const k = list.findIndex((e) => e.id === q.id);
    if (k >= 0) out.me = { rank: k + 1, ...cleanEntry(list[k]) };
  }
  if (wk === cur) {
    const pw = weekKey(now - WEEK_MS);
    out.prev = { week: pw, list: (await rankList(pw)).slice(0, PREV_TOP).map(cleanEntry) };
  }
  return out;
}

// stake: um dos WEEK.STAKES ou 'all' (o saldo inteiro)
function stakeFor(s, balance) {
  if (s === 'all') return balance;
  return Number.isInteger(s) && WEEK.STAKES.includes(s) ? s : null;
}

// pm do jogador: n*n peças (0..15); vale como vitória só se for igual à solução do mapa refeito pela seed
function solutionOk(pm, round) {
  const L = LV[round.lvl], n = L.n;
  if (!Array.isArray(pm) || pm.length !== n * n || !pm.every((v) => Number.isInteger(v) && v >= 0 && v <= 15)) return false;
  const P = buildPuzzle(n, round.seed, L.x, L);
  return pm.every((v, i) => v === P.sol[i]);
}

async function start(b, res, now) {
  const name = cleanName(b.name);
  if (!name) return fail(res, 400, 'Escolha um nome para entrar no ranking da semana.');
  if (!Number.isInteger(b.lvl) || !LV[b.lvl]) return fail(res, 400, 'Nível inválido.');
  if (b.stake !== 'all' && stakeFor(b.stake, Infinity) === null) return fail(res, 400, 'Aposta inválida.');
  if (!(await checkOwner(kv, b.id, b.token))) return fail(res, 403, 'Esse jogador pertence a outro aparelho.');
  const { w, changed } = await loadWallet(b.id, now);
  if (w.round) {
    if (changed) await saveWallet(w);
    return res.status(409).json({ error: 'Termine a rodada aberta antes de apostar de novo.', ...view(w, now) });
  }
  if (w.balance <= 0) {
    if (changed) await saveWallet(w);
    return res.status(403).json({ error: 'Quebrou! Seu saldo volta a R$ ' + WEEK.START + ' na segunda.', ...view(w, now) });
  }
  const stake = stakeFor(b.stake, w.balance);
  if (stake > w.balance) return res.status(400).json({ error: 'Aposta maior que o saldo.', ...view(w, now) });
  // trava: só um pedido abre a rodada número n+1 desta semana
  if (!(await kv.set('wk:seq:' + b.id + ':' + w.wk + ':' + (w.n + 1), now, { nx: true }))) {
    return fail(res, 409, 'Já tem uma rodada sendo aberta.');
  }
  const round = { roundId: crypto.randomBytes(12).toString('hex'), seed: crypto.randomInt(1, 1000000), lvl: b.lvl, stake, t0: now };
  w.name = name; w.balance -= stake; w.n += 1; w.round = round;
  await saveWallet(w);
  const rank = await updateRank(w, now);
  return res.json(view(w, now, { rank }));
}

async function finish(b, res, now) {
  if (!isRoundId(b.roundId)) return fail(res, 400, 'Rodada inválida.');
  if (b.result !== 'win' && b.result !== 'lose') return fail(res, 400, 'Resultado inválido.');
  if (!(await checkOwner(kv, b.id, b.token))) return fail(res, 403, 'Esse jogador pertence a outro aparelho.');
  const { w, changed } = await loadWallet(b.id, now);
  const r = w.round;
  if (!r || r.roundId !== b.roundId) {
    if (changed) { await saveWallet(w); await updateRank(w, now); }
    // repetido (ou expirou antes): devolve o resumo da rodada já encerrada
    if (w.last && w.last.roundId === b.roundId) return res.json(view(w, now, { rank: await rankOf(w), already: !changed }));
    return res.status(409).json({ error: 'Essa rodada não está mais aberta.', ...view(w, now) });
  }
  // trava: só um pedido encerra (e paga) esta rodada
  if (!(await kv.set('wk:done:' + r.roundId, now, { nx: true }))) return fail(res, 409, 'Essa rodada já está sendo encerrada.');

  const elapsed = now - r.t0, secs = elapsed / 1000;
  const errors = Math.max(0, Math.min(WEEK.ERR_MULT.length - 1, Math.floor(Number(b.errors)) || 0));
  let result = 'lose', reason = b.reason === 'tempo' || b.reason === 'vidas' || b.reason === 'saiu' ? b.reason : 'perdeu', payout = 0, mult = null;
  if (b.result === 'win') {
    if (elapsed > limitMs(r.lvl) + WEEK.SLACK * 1000) reason = 'tempo';
    else if (!solutionOk(b.pm, r)) reason = 'solucao';
    else {
      const m = weekMult(r.lvl, Math.min(secs, LV[r.lvl].t), errors);
      payout = Math.round(r.stake * m.m);
      mult = { lvl: m.lm, time: +m.tm.toFixed(4), err: m.em, total: +m.m.toFixed(4) };
      result = 'win'; reason = '';
    }
  }
  w.balance += payout;
  if (result === 'win') { w.wins += 1; w.best = Math.max(w.best, payout); }
  w.last = { roundId: r.roundId, lvl: r.lvl, stake: r.stake, result, reason, payout, errors: result === 'win' ? errors : undefined,
    mult, secs: Math.round(secs), at: now };
  w.round = null;
  await saveWallet(w);
  const rank = await updateRank(w, now);
  return res.json(view(w, now, { rank }));
}

module.exports = async function handler(req, res) {
  const q = req.query || {};
  const now = Date.now();
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    if (q.rank !== undefined) {
      if (q.rank !== 'week') return fail(res, 400, 'Ranking inválido.');
      const out = await getRank(q, now);
      return out.error ? fail(res, 400, out.error) : res.json(out);
    }
    if (!isId(q.id)) return fail(res, 400, 'Identificação inválida.');
    const { w, changed } = await loadWallet(q.id, now);
    if (changed) { await saveWallet(w); await updateRank(w, now); }
    return res.json(view(w, now, { rank: await rankOf(w) }));
  }

  if (req.method === 'POST') {
    const b = readBody(req);
    if (!isId(b.id)) return fail(res, 400, 'Identificação inválida.');
    if (b.action === 'start') return start(b, res, now);
    if (b.action === 'finish') return finish(b, res, now);
    return fail(res, 400, 'Ação inválida.');
  }

  res.setHeader('Allow', 'GET, POST');
  return fail(res, 405, 'Method not allowed');
};
