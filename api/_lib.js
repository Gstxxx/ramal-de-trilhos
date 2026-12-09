// Utilitários compartilhados das funções de api/ (arquivos com _ não viram rota na Vercel).

const NAME_MAX = 16;

// Remove controles e caracteres invisíveis/bidi, junta espaços e corta em NAME_MAX letras.
function cleanName(s) {
  if (typeof s !== 'string') return '';
  const t = s.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ').trim();
  return Array.from(t).slice(0, NAME_MAX).join('');
}

const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(s);
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'))
  && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Dia no fuso de Brasília (UTC-3), deslocado em `off` dias.
function dayBR(off = 0) {
  return new Date(Date.now() - 3 * 3600e3 + off * 864e5).toISOString().slice(0, 10);
}

function readBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}

function fail(res, code, error) {
  return res.status(code).json({ error });
}

// Identidade: o id é público (aparece no ranking); o token fica só no aparelho do jogador.
// O primeiro envio de um id grava o hash do token em owner:<id>; os seguintes precisam bater.
const crypto = require('crypto');
const isToken = (s) => typeof s === 'string' && /^[a-f0-9]{32,64}$/.test(s);
const hashToken = (t) => crypto.createHash('sha256').update('ramal:' + t).digest('hex');
async function checkOwner(kv, id, token) {
  if (!isToken(token)) return false;
  const key = 'owner:' + id, h = hashToken(token);
  let stored = await kv.get(key);
  if (!stored) { await kv.set(key, h, { nx: true }); stored = await kv.get(key); }
  return typeof stored === 'string' && stored.length === h.length
    && crypto.timingSafeEqual(Buffer.from(stored), Buffer.from(h));
}

// Link de foto: só http(s), sem usuário/senha e sem apontar para a rede local de quem vê o perfil.
const PHOTO_MAX = 300;
function privateHost(h) {
  h = h.toLowerCase();
  if (h.startsWith('[') || !h.includes('.')) return true;
  if (h === 'localhost' || /\.(localhost|local|internal|lan|home|arpa)$/.test(h)) return true;
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const a = +m[1], b = +m[2];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}
// Devolve o link normalizado, '' para foto vazia ou null se for inválido.
function cleanPhoto(s) {
  if (s === undefined || s === null || s === '') return '';
  if (typeof s !== 'string' || s.length > PHOTO_MAX || /\s/.test(s.trim())) return null;
  let u;
  try { u = new URL(s.trim()); } catch (e) { return null; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || privateHost(u.hostname)) return null;
  return u.href.length <= PHOTO_MAX ? u.href : null;
}

// Conquistas conhecidas e o que cada locomotiva / trilho exige (espelha ACH do index.html).
const ACH_IDS = ['primeira', 'diario', 'extra', 'desafio', 'mestre', 'semerro10', 'mestre2', 'dia7', 'v50'];
const LOCO_NEEDS = { verde: null, vermelha: 'primeira', azul: 'diario', preta: 'mestre', dourada: 'mestre2' };
const SKIN_NEEDS = { classico: null, madeira: 'extra', ferrugem: 'desafio', neon: 'semerro10', ouro: 'dia7' };

module.exports = { NAME_MAX, cleanName, isId, isDay, isInt, dayBR, readBody, fail, isToken, checkOwner,
  PHOTO_MAX, cleanPhoto, ACH_IDS, LOCO_NEEDS, SKIN_NEEDS };
