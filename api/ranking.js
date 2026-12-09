const { kv } = require('@vercel/kv');
const { cleanName, isId, isDay, isInt, dayBR, readBody, fail, checkOwner } = require('./_lib');

// Ranking geral: 'ranking' guarda o top 20 por pontuação, uma entrada por jogador.
// Ranking do mapa do dia: 'ranking:day:AAAA-MM-DD' guarda o top 50 daquele dia, uma tentativa por jogador.
const KEY = 'ranking';
const MAX = 20;
const DAY_MAX = 50;
const DAY_TTL = 60 * 60 * 24 * 45; // segundos
const SCORE_MAX = 10000000; // pontuação de uma corrida inteira
const DAY_SCORE_MAX = 100000; // um mapa só, no nível mais alto
const DAY_SECS_MAX = 480;

const dayKey = (day) => 'ranking:day:' + day;
const byScore = (a, b) => b.score - a.score || a.at - b.at;
const byDay = (a, b) => b.score - a.score || (b.won ? 1 : 0) - (a.won ? 1 : 0) || a.secs - b.secs || a.at - b.at;
const rankOf = (list, id) => list.findIndex((e) => e.id === id) + 1;

module.exports = async function handler(req, res) {
  const q = req.query || {};

  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    if (q.day !== undefined) {
      if (!isDay(q.day)) return fail(res, 400, 'Dia inválido.');
      return res.json((await kv.get(dayKey(q.day))) || []);
    }
    return res.json((await kv.get(KEY)) || []);
  }

  if (req.method === 'POST') {
    const b = readBody(req);
    const name = cleanName(b.name);
    if (!isId(b.id)) return fail(res, 400, 'Identificação inválida.');
    if (!name) return fail(res, 400, 'Escolha um nome.');

    if (b.day !== undefined) {
      if (!isDay(b.day) || (b.day !== dayBR() && b.day !== dayBR(-1))) return fail(res, 400, 'Esse mapa do dia já fechou.');
      if (!isInt(b.score, 0, DAY_SCORE_MAX)) return fail(res, 400, 'Pontuação inválida.');
      if (!isInt(b.secs, 0, DAY_SECS_MAX)) return fail(res, 400, 'Tempo inválido.');
      if (!(await checkOwner(kv, b.id, b.token))) return fail(res, 403, 'Esse nome pertence a outro aparelho.');
      const key = dayKey(b.day);
      const list = (await kv.get(key)) || [];
      if (list.some((e) => e.id === b.id)) return res.json({ list, rank: rankOf(list, b.id), already: true });
      list.push({ id: b.id, name, score: b.score, secs: b.secs, won: !!b.won, at: Date.now() });
      list.sort(byDay);
      const top = list.slice(0, DAY_MAX);
      await kv.set(key, top, { ex: DAY_TTL });
      return res.json({ list: top, rank: rankOf(top, b.id) });
    }

    if (!isInt(b.score, 1, SCORE_MAX)) return fail(res, 400, 'Pontuação inválida.');
    if (!(await checkOwner(kv, b.id, b.token))) return fail(res, 403, 'Esse nome pertence a outro aparelho.');
    const list = ((await kv.get(KEY)) || []).filter((e) => e && typeof e.score === 'number');
    const mine = list.filter((e) => e.id === b.id);
    const prev = mine.reduce((m, e) => Math.max(m, e.score), 0);
    const rest = list.filter((e) => e.id !== b.id);
    rest.push({ id: b.id, name, score: Math.max(prev, b.score), at: prev >= b.score ? mine.find((e) => e.score === prev).at : Date.now() });
    rest.sort(byScore);
    const top = rest.slice(0, MAX);
    await kv.set(KEY, top);
    return res.json({ list: top, rank: rankOf(top, b.id) });
  }

  res.setHeader('Allow', 'GET, POST');
  return fail(res, 405, 'Method not allowed');
};
