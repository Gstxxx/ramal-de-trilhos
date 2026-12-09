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

module.exports = { NAME_MAX, cleanName, isId, isDay, isInt, dayBR, readBody, fail };
