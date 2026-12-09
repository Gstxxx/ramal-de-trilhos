// Armazenamento das funções de api/ com a interface do @vercel/kv (get / set com { nx }).
// Em produção grava JSON privado no Vercel Blob (BLOB_READ_WRITE_TOKEN, já ligado ao projeto).
// Sem esse token (testes e dev/server.js) cai no @vercel/kv, que o dev/kv-mock.js troca por um KV em memória.

function blobKv() {
  const { get, put } = require('@vercel/blob');
  // 'ranking' continua em ranking.json, o arquivo que o ranking antigo já usava.
  const file = (k) => (k === 'ranking' ? 'ranking' : 'kv/' + k.replace(/:/g, '/')) + '.json';
  const opts = { access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 0 };
  return {
    async get(k) {
      const r = await get(file(k), { access: 'private', useCache: false });
      if (!r || !r.stream) return null;
      try { return JSON.parse(await new Response(r.stream).text()); } catch (e) { return null; }
    },
    async set(k, v, o = {}) {
      try {
        await put(file(k), JSON.stringify(v), { ...opts, allowOverwrite: !o.nx });
        return 'OK';
      } catch (e) {
        if (o.nx) return null; // já existia
        throw e;
      }
    },
  };
}

module.exports = process.env.BLOB_READ_WRITE_TOKEN ? { kv: blobKv() } : require('@vercel/kv');
