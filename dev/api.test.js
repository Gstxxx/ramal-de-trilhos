// Testes das funções de api/ com o KV em memória.  Rodar: node --test dev/
const test = require('node:test');
const assert = require('node:assert');
const { installKvMock } = require('./kv-mock');

const kv = installKvMock(null);
const ranking = require('../api/ranking');
const { dayBR } = require('../api/_lib');

function call(handler, { method = 'GET', query = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(o) { resolve({ status: this.statusCode, body: o }); return this; },
    };
    Promise.resolve(handler({ method, query, body }, res)).catch(reject);
  });
}
const post = (h, body, query) => call(h, { method: 'POST', body, query });
const ID = (k) => 'player-' + String(k).padStart(4, '0');

test.beforeEach(() => kv._data.clear());

test('ranking geral: um registro por jogador, guarda o maior e devolve list + rank', async () => {
  let r = await post(ranking, { id: ID(1), name: 'Ana', score: 500 });
  assert.equal(r.status, 200); assert.equal(r.body.rank, 1);
  await post(ranking, { id: ID(2), name: 'Bia', score: 900 });
  r = await post(ranking, { id: ID(1), name: 'Ana B', score: 300 });
  assert.equal(r.body.list.length, 2);
  assert.deepEqual(r.body.list.map((e) => [e.name, e.score]), [['Bia', 900], ['Ana B', 500]]);
  assert.equal(r.body.rank, 2);
  r = await call(ranking);
  assert.equal(r.body.length, 2);
});

test('ranking geral: top 20', async () => {
  for (let k = 1; k <= 25; k++) await post(ranking, { id: ID(k), name: 'P' + k, score: k * 10 });
  const r = await call(ranking);
  assert.equal(r.body.length, 20);
  assert.equal(r.body[0].score, 250);
  const low = await post(ranking, { id: ID(99), name: 'Baixo', score: 1 });
  assert.equal(low.body.rank, 0);
});

test('ranking: valida entradas', async () => {
  const bad = [
    { name: 'x', score: 10 },
    { id: 'curto', name: 'x', score: 10 },
    { id: ID(1), name: '   ', score: 10 },
    { id: ID(1), name: 'x', score: '10' },
    { id: ID(1), name: 'x', score: 1.5 },
    { id: ID(1), name: 'x', score: 1e9 },
    { id: ID(1), name: 'x', score: 0 },
  ];
  for (const b of bad) assert.equal((await post(ranking, b)).status, 400, JSON.stringify(b));
  const r = await post(ranking, { id: ID(1), name: ' <b>Zé</b>\u202e\u200b   da   Silva Sauro Rex ', score: 10 });
  assert.equal(r.status, 200);
  assert.equal(r.body.list[0].name, '<b>Zé</b> da Sil'); // só limpa e corta; o cliente escapa ao exibir
});

test('ranking do dia: uma tentativa por jogador, ordenado por pontos e tempo', async () => {
  const day = dayBR();
  let r = await post(ranking, { id: ID(1), name: 'Ana', score: 4000, secs: 90, won: true, day });
  assert.equal(r.status, 200); assert.equal(r.body.rank, 1);
  await post(ranking, { id: ID(2), name: 'Bia', score: 4000, secs: 70, won: true, day });
  r = await post(ranking, { id: ID(1), name: 'Ana', score: 9000, secs: 10, won: true, day });
  assert.equal(r.body.already, true);
  assert.deepEqual(r.body.list.map((e) => e.name), ['Bia', 'Ana']);
  assert.equal((await call(ranking, { query: { day } })).body.length, 2);
  assert.equal((await call(ranking)).body.length, 0, 'não mistura com o geral');
});

test('ranking do dia: só hoje ou ontem, números plausíveis', async () => {
  const ok = { id: ID(1), name: 'Ana', score: 10, secs: 10, won: true };
  assert.equal((await post(ranking, { ...ok, day: dayBR(-1) })).status, 200);
  assert.equal((await post(ranking, { ...ok, day: dayBR(-2) })).status, 400);
  assert.equal((await post(ranking, { ...ok, day: dayBR(1) })).status, 400);
  assert.equal((await post(ranking, { ...ok, day: 'ontem' })).status, 400);
  assert.equal((await post(ranking, { ...ok, day: dayBR(), score: 999999 })).status, 400);
  assert.equal((await post(ranking, { ...ok, day: dayBR(), secs: 9999 })).status, 400);
  assert.equal((await call(ranking, { query: { day: '2026-02-31' } })).status, 400);
});

test('método não suportado', async () => {
  assert.equal((await call(ranking, { method: 'DELETE' })).status, 405);
});
