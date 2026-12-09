// KV em memória com a mesma interface usada de @vercel/kv (get/set/del).
// installKvMock() faz qualquer require('@vercel/kv') devolver este mock.
const fs = require('fs');
const Module = require('module');

function createKv(file) {
  let data = new Map();
  if (file && fs.existsSync(file)) data = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))));
  const persist = () => { if (file) fs.writeFileSync(file, JSON.stringify(Object.fromEntries(data))); };
  return {
    _data: data,
    async get(k) { return data.has(k) ? JSON.parse(data.get(k)) : null; },
    async set(k, v, opts) {
      if (opts && opts.nx && data.has(k)) return null;
      data.set(k, JSON.stringify(v)); persist(); return 'OK';
    },
    async del(k) { const had = data.delete(k); persist(); return had ? 1 : 0; },
  };
}

function installKvMock(file) {
  const kv = createKv(file);
  const orig = Module._load;
  Module._load = function (request, ...rest) {
    if (request === '@vercel/kv') return { kv };
    return orig.call(this, request, ...rest);
  };
  return kv;
}

module.exports = { createKv, installKvMock };
