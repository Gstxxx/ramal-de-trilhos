const { kv } = require('@vercel/kv');
const { cleanName, isId, isInt, readBody, fail, checkOwner, cleanPhoto, ACH_IDS, LOCO_NEEDS, SKIN_NEEDS } = require('./_lib');

// Perfil público: profile:<id> = { id, name, photo, loco, skin, stats, at }.
// GET ?id=  devolve o perfil (sem nada secreto).  POST grava, e só o dono do token do id consegue.
const key = (id) => 'profile:' + id;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Números plausíveis; o que não fecha é cortado em vez de recusado, para não travar quem joga.
function cleanStats(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const int = (v, hi) => (isInt(v, 0, hi) ? v : null);
  const out = {
    games: int(s.games, 1e7), wins: int(s.wins, 1e6), best: int(s.best, 1e7),
    maxLvl: int(s.maxLvl, 3), streak: int(s.streak, 10000), streakMax: int(s.streakMax, 10000),
  };
  if (Object.values(out).some((v) => v === null)) return null;
  if (!Array.isArray(s.ach) || s.ach.length > 32) return null;
  out.ach = ACH_IDS.filter((a) => s.ach.includes(a));
  out.wins = Math.min(out.wins, out.games);
  out.maxLvl = Math.min(out.maxLvl, Math.floor(out.wins / 3)); // sobe de nível a cada 3 vitórias
  out.streakMax = Math.max(out.streakMax, out.streak);
  return out;
}

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    res.setHeader('Cache-Control', 'no-store');
    const id = (req.query || {}).id;
    if (!isId(id)) return fail(res, 400, 'Identificação inválida.');
    const p = await kv.get(key(id));
    return p ? res.json(p) : fail(res, 404, 'Perfil não encontrado.');
  }

  if (req.method === 'POST') {
    const b = readBody(req);
    if (!isId(b.id)) return fail(res, 400, 'Identificação inválida.');
    const name = cleanName(b.name);
    if (!name) return fail(res, 400, 'Escolha um nome.');
    const photo = cleanPhoto(b.photo);
    if (photo === null) return fail(res, 400, 'O link da foto precisa ser um endereço http(s) de imagem.');
    const stats = cleanStats(b.stats);
    if (!stats) return fail(res, 400, 'Estatísticas inválidas.');
    if (!(await checkOwner(kv, b.id, b.token))) return fail(res, 403, 'Esse perfil pertence a outro aparelho.');
    const loco = has(LOCO_NEEDS, b.loco) && (!LOCO_NEEDS[b.loco] || stats.ach.includes(LOCO_NEEDS[b.loco])) ? b.loco : 'verde';
    const skin = has(SKIN_NEEDS, b.skin) && (!SKIN_NEEDS[b.skin] || stats.ach.includes(SKIN_NEEDS[b.skin])) ? b.skin : 'classico';
    const p = { id: b.id, name, photo, loco, skin, stats, at: Date.now() };
    await kv.set(key(b.id), p);
    return res.json(p);
  }

  res.setHeader('Allow', 'GET, POST');
  return fail(res, 405, 'Method not allowed');
};
