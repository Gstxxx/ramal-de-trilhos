// Testes das funções de api/ com o KV em memória.  Rodar: npm test
const test = require('node:test');
const assert = require('node:assert');
const { installKvMock } = require('./kv-mock');

const kv = installKvMock(null);
const ranking = require('../api/ranking');
const profile = require('../api/profile');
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
// cada id de teste tem um token fixo (o dono); passe token explícito para simular outro aparelho
const TOK = (id) => require('crypto').createHash('md5').update(String(id)).digest('hex');
const post = (h, body, query) => call(h, { method: 'POST', body: 'token' in body ? body : { ...body, token: TOK(body.id) }, query });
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

test('ranking: só o dono do id (token) envia', async () => {
  assert.equal((await post(ranking, { id: ID(1), name: 'Ana', score: 10 })).status, 200);
  assert.equal((await post(ranking, { id: ID(1), name: 'Impostor', score: 99999, token: 'f'.repeat(32) })).status, 403);
  assert.equal((await post(ranking, { id: ID(1), name: 'Sem token', score: 99999, token: undefined })).status, 403);
  assert.equal((await post(ranking, { id: ID(1), name: 'Dia', score: 1, secs: 9, won: true, day: dayBR(), token: 'e'.repeat(32) })).status, 403);
  assert.equal((await call(ranking)).body[0].score, 10);
});

const STATS = { games: 12, wins: 9, best: 54000, maxLvl: 3, streak: 2, streakMax: 7, ach: ['primeira', 'mestre', 'dia7', 'inventada'] };

test('perfil: grava, lê sem token e limpa os dados', async () => {
  let r = await post(profile, { id: ID(1), name: '  Ana  ', photo: 'https://exemplo.com/eu.png', loco: 'preta', skin: 'ouro', stats: STATS });
  assert.equal(r.status, 200);
  r = await call(profile, { query: { id: ID(1) } });
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Ana');
  assert.equal(r.body.photo, 'https://exemplo.com/eu.png');
  assert.deepEqual(r.body.stats.ach, ['primeira', 'mestre', 'dia7']);
  assert.equal(r.body.loco, 'preta'); assert.equal(r.body.skin, 'ouro');
  assert.ok(!JSON.stringify(r.body).includes(TOK(ID(1))), 'não vaza o token');
  assert.equal((await call(profile, { query: { id: ID(2) } })).status, 404);
  assert.equal((await call(profile, { query: { id: '../x' } })).status, 400);
});

test('perfil: locomotiva/trilho sem a conquista voltam ao padrão; números são aparados', async () => {
  const r = await post(profile, { id: ID(1), name: 'Bia', loco: 'dourada', skin: 'neon',
    stats: { games: 2, wins: 50, best: 10, maxLvl: 3, streak: 9, streakMax: 1, ach: [] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.loco, 'verde'); assert.equal(r.body.skin, 'classico');
  assert.deepEqual([r.body.stats.wins, r.body.stats.maxLvl, r.body.stats.streakMax], [2, 0, 9]);
});

test('perfil: só o dono edita', async () => {
  assert.equal((await post(profile, { id: ID(1), name: 'Ana', stats: STATS })).status, 200);
  const r = await post(profile, { id: ID(1), name: 'Hacker', stats: STATS, token: 'a'.repeat(32) });
  assert.equal(r.status, 403);
  assert.equal((await call(profile, { query: { id: ID(1) } })).body.name, 'Ana');
  // o mesmo token vale para o ranking
  assert.equal((await post(ranking, { id: ID(1), name: 'Ana', score: 5, token: 'a'.repeat(32) })).status, 403);
});

test('perfil: valida nome, foto e estatísticas', async () => {
  const base = { id: ID(1), name: 'Ana', stats: STATS };
  const badPhotos = ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'ftp://x.com/a.png', 'https://user:pw@x.com/a.png',
    'http://localhost/a.png', 'http://127.0.0.1/a.png', 'http://2130706433/a.png', 'http://192.168.0.1/a.png', 'http://10.1.2.3/a.png',
    'http://[::1]/a.png', 'http://roteador/a.png', 'https://x.com/a b.png', 'https://x.com/' + 'a'.repeat(300), 'nada', 42];
  for (const photo of badPhotos) assert.equal((await post(profile, { ...base, photo })).status, 400, String(photo));
  assert.equal((await post(profile, { ...base, name: ' ' })).status, 400);
  assert.equal((await post(profile, { ...base, stats: { ...STATS, wins: -1 } })).status, 400);
  assert.equal((await post(profile, { ...base, stats: { ...STATS, best: 1e12 } })).status, 400);
  assert.equal((await post(profile, { ...base, stats: { ...STATS, ach: 'tudo' } })).status, 400);
  assert.equal((await post(profile, { ...base, stats: null })).status, 400);
  assert.equal((await post(profile, { ...base, photo: '' })).status, 200);
  assert.equal((await post(profile, { ...base, photo: 'http://i.imgur.com/x.jpg' })).status, 200);
});
