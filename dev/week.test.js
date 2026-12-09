// Testes do modo Semanal (R$ virtuais) em api/week.js, com o KV em memória e um relógio falso.  Rodar: npm test
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const { installKvMock } = require('./kv-mock');

const kv = installKvMock(null);
const week = require('../api/week');
const { LV, WEEK, buildPuzzle, weekPayout, weekKey } = require('../core.js');

// relógio falso: quarta-feira 09/12/2026 12:00 em Brasília
const realNow = Date.now;
const T0 = Date.parse('2026-12-09T15:00:00Z');
let clock = T0;
Date.now = () => clock;
test.after(() => { Date.now = realNow; });
const tick = (secs) => { clock += secs * 1000; };

function call({ method = 'GET', query = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(o) { resolve({ status: this.statusCode, body: o }); return this; },
    };
    Promise.resolve(week({ method, query, body }, res)).catch(reject);
  });
}
const TOK = (id) => crypto.createHash('md5').update(String(id)).digest('hex');
const ID = (k) => 'player-' + String(k).padStart(4, '0');
const post = (body) => call({ method: 'POST', body: 'token' in body ? body : { ...body, token: TOK(body.id) } });
const start = (k, stake, lvl = 0, extra = {}) => post({ action: 'start', id: ID(k), name: 'P' + k, stake, lvl, ...extra });
const solOf = (r) => { const L = LV[r.lvl]; return Array.from(buildPuzzle(L.n, r.seed, L.x, L).sol); };
const finish = (k, round, result, extra = {}) => post({ action: 'finish', id: ID(k), roundId: round.roundId, result, ...extra });
const win = (k, round, errors = 0) => finish(k, round, 'win', { pm: solOf(round), errors });
const wallet = (k) => call({ query: { id: ID(k) } });
const rank = (query = {}) => call({ query: { rank: 'week', ...query } });

test.beforeEach(() => { kv._data.clear(); clock = T0; });

test('vitória com a solução certa paga aposta × nível × tempo × erros', async () => {
  let r = await start(1, 100, 2);
  assert.equal(r.status, 200);
  assert.equal(r.body.balance, 900);
  const round = r.body.round;
  assert.ok(round.seed >= 1 && round.seed <= 999999);
  assert.equal(round.lvl, 2); assert.equal(round.stake, 100);
  tick(60);
  r = await win(1, round, 1);
  assert.equal(r.status, 200);
  const pay = weekPayout(100, 2, 60, 1);
  assert.equal(pay, Math.round(100 * WEEK.LEVEL_MULT[2] * (WEEK.TIME_MIN + (WEEK.TIME_MAX - WEEK.TIME_MIN) * (1 - 60 / LV[2].t)) * WEEK.ERR_MULT[1]));
  assert.equal(r.body.last.result, 'win');
  assert.equal(r.body.last.payout, pay);
  assert.equal(r.body.balance, 900 + pay);
  assert.equal(r.body.round, null);
  assert.equal(r.body.rank, 1);
  assert.equal(r.body.last.mult.err, WEEK.ERR_MULT[1]);
  // erros chegam como o cliente manda, mas são presos em 0..2 inteiros
  r = await start(1, 50, 0); tick(10);
  r = await win(1, r.body.round, 99);
  assert.equal(r.body.last.payout, weekPayout(50, 0, 10, 2));
});

test('solução errada, derrota e pm malformado perdem a aposta', async () => {
  let r = await start(1, 250, 1);
  const pm = solOf(r.body.round); const k = pm.findIndex((v) => v); pm[k] = 0;
  r = await finish(1, r.body.round, 'win', { pm, errors: 0 });
  assert.equal(r.status, 200);
  assert.equal(r.body.last.result, 'lose'); assert.equal(r.body.last.reason, 'solucao');
  assert.equal(r.body.balance, 750);
  r = await start(1, 50, 0);
  r = await finish(1, r.body.round, 'win', { pm: 'tudo certo', errors: 0 });
  assert.equal(r.body.last.result, 'lose'); assert.equal(r.body.balance, 700);
  r = await start(1, 50, 0);
  r = await finish(1, r.body.round, 'lose', { reason: 'vidas' });
  assert.equal(r.body.last.reason, 'vidas'); assert.equal(r.body.balance, 650);
});

test('uma rodada aberta por vez; finish repetido não paga duas vezes', async () => {
  const r1 = await start(1, 100);
  const r2 = await start(1, 100);
  assert.equal(r2.status, 409);
  assert.equal(r2.body.round.roundId, r1.body.round.roundId);
  assert.equal((await wallet(1)).body.balance, 900);
  tick(5);
  const a = await win(1, r1.body.round);
  const b = await win(1, r1.body.round);
  assert.equal(b.status, 200); assert.equal(b.body.already, true);
  assert.equal(b.body.balance, a.body.balance);
  assert.equal((await finish(1, { roundId: 'a'.repeat(24) }, 'win', { pm: [] })).status, 409);
});

test('aposta maior que o saldo é recusada; "Tudo" aposta o saldo e quebrar trava até a semana que vem', async () => {
  let r = await start(1, 500); await finish(1, r.body.round, 'lose');
  r = await start(1, 250); await finish(1, r.body.round, 'lose');
  r = await start(1, 500);
  assert.equal(r.status, 400); assert.equal(r.body.balance, 250);
  r = await start(1, 'all', 3);
  assert.equal(r.status, 200); assert.equal(r.body.round.stake, 250); assert.equal(r.body.balance, 0);
  r = await finish(1, r.body.round, 'lose', { reason: 'tempo' });
  assert.equal(r.body.broke, true);
  r = await start(1, 'all');
  assert.equal(r.status, 403); assert.equal(r.body.broke, true);
  assert.equal((await wallet(1)).body.broke, true);
});

test('rodada vencida: depois do tempo do nível perde; depois da tolerância expira sozinha', async () => {
  let r = await start(1, 100, 0);
  tick(LV[0].t + WEEK.SLACK + 1);
  r = await win(1, r.body.round);
  assert.equal(r.body.last.result, 'lose'); assert.equal(r.body.last.reason, 'tempo');
  assert.equal(r.body.balance, 900);

  r = await start(1, 100, 0);
  const round = r.body.round;
  tick(LV[0].t + WEEK.GRACE + 1);
  r = await wallet(1);
  assert.equal(r.body.round, null);
  assert.equal(r.body.last.reason, 'expirou');
  assert.equal(r.body.balance, 800);
  r = await win(1, round); // chegou tarde: devolve o resumo da derrota
  assert.equal(r.body.last.result, 'lose'); assert.equal(r.body.balance, 800);
  assert.equal((await start(1, 100)).status, 200, 'libera uma rodada nova');
});

test('virada da semana: saldo volta a 1000 e o ranking começa vazio; rodada aberta na virada conta para a semana em que começou', async () => {
  let r = await start(1, 500); await finish(1, r.body.round, 'lose');
  const w1 = weekKey(clock);
  assert.equal((await wallet(1)).body.balance, 500);
  // domingo 13/12 23:58 em Brasília
  clock = Date.parse('2026-12-14T02:58:00Z');
  r = await start(1, 100, 0);
  assert.equal(r.body.week, w1); assert.equal(r.body.balance, 400);
  tick(180); // segunda 00:01
  assert.notEqual(weekKey(clock), w1);
  assert.equal((await wallet(1)).body.round.roundId, r.body.round.roundId, 'ainda pode terminar');
  r = await win(1, r.body.round);
  assert.equal(r.body.week, w1);
  const paid = 400 + r.body.last.payout;
  assert.equal(r.body.balance, paid);
  r = await wallet(1);
  assert.equal(r.body.week, weekKey(clock)); assert.equal(r.body.balance, WEEK.START); assert.equal(r.body.round, null);
  r = await rank();
  assert.equal(r.body.week, weekKey(clock)); assert.equal(r.body.list.length, 0);
  assert.equal(r.body.prev.week, w1);
  assert.deepEqual(r.body.prev.list.map((e) => [e.id, e.balance]), [[ID(1), paid]]);
  r = await rank({ week: w1 });
  assert.equal(r.body.list[0].balance, paid);
  assert.equal((await start(1, 100)).body.balance, 900);
});

test('ranking por saldo, top 50 + minha posição, sem token', async () => {
  for (let k = 1; k <= 55; k++) {
    const r = await start(k, 50, 0);
    if (k % 2) await finish(k, r.body.round, 'lose');
    else { tick(1); await win(k, r.body.round, k % 3 === 0 ? 2 : 0); }
  }
  let r = await rank({ id: ID(55) });
  assert.equal(r.status, 200);
  assert.equal(r.body.list.length, 50); assert.equal(r.body.total, 55);
  const bal = r.body.list.map((e) => e.balance);
  assert.deepEqual(bal, [...bal].sort((a, b) => b - a));
  assert.ok(bal[0] > WEEK.START);
  assert.equal(r.body.me.id, ID(55)); assert.equal(r.body.me.balance, 950);
  assert.ok(r.body.me.rank > 26);
  assert.ok(!JSON.stringify(r.body).includes(TOK(ID(1))), 'não vaza token');
  assert.ok(!('round' in r.body.list[0]), 'não expõe rodada no ranking');
  assert.equal((await rank({ week: '2026-W99' })).status, 400);
  assert.equal((await call({ query: { rank: 'all' } })).status, 400);
});

test('só o dono do id (token) aposta e encerra', async () => {
  const r = await start(1, 100);
  assert.equal((await start(1, 100, 0, { token: 'f'.repeat(32) })).status, 403);
  assert.equal((await start(2, 100, 0, { token: TOK(ID(1)) })).status, 200, 'o token do id 2 vira o dono na primeira vez');
  assert.equal((await start(2, 100, 0, { token: TOK(ID(1)) })).status, 409);
  const other = await finish(1, r.body.round, 'win', { pm: solOf(r.body.round), token: 'e'.repeat(32) });
  assert.equal(other.status, 403);
  assert.equal((await finish(1, r.body.round, 'win', { pm: solOf(r.body.round), token: undefined })).status, 403);
  assert.equal((await wallet(1)).body.round.roundId, r.body.round.roundId);
});

test('valida entradas', async () => {
  const bad = [
    { action: 'start', id: ID(1), name: 'Ana', stake: 75, lvl: 0 },
    { action: 'start', id: ID(1), name: 'Ana', stake: '100', lvl: 0 },
    { action: 'start', id: ID(1), name: 'Ana', stake: 100, lvl: 5 },
    { action: 'start', id: ID(1), name: 'Ana', stake: 100, lvl: 1.5 },
    { action: 'start', id: ID(1), name: '  ', stake: 100, lvl: 0 },
    { action: 'start', id: 'curto', name: 'Ana', stake: 100, lvl: 0 },
    { action: 'pagar', id: ID(1) },
    { action: 'finish', id: ID(1), roundId: '../x', result: 'win' },
    { action: 'finish', id: ID(1), roundId: 'a'.repeat(24), result: 'empate' },
  ];
  for (const b of bad) assert.equal((await post(b)).status, 400, JSON.stringify(b));
  assert.equal((await call({ query: { id: '../x' } })).status, 400);
  assert.equal((await call({ method: 'DELETE' })).status, 405);
  const w = await wallet(9);
  assert.deepEqual([w.status, w.body.balance, w.body.round, w.body.broke], [200, WEEK.START, null, false]);
  assert.equal(kv._data.size, 0, 'olhar a carteira não grava nada');
});
