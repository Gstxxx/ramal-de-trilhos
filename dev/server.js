// Servidor local para testar sem a Vercel: serve os arquivos estáticos e as funções de api/
// com um KV em memória no lugar do @vercel/kv.  Uso: node dev/server.js [porta]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { installKvMock } = require('./kv-mock');

installKvMock(process.env.KV_FILE || null);

const ROOT = path.join(__dirname, '..');
const PORT = +process.argv[2] || +process.env.PORT || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function vercelRes(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  return res;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const m = url.pathname.match(/^\/api\/([a-z0-9-]+)\/?$/);
  if (m) {
    const file = path.join(ROOT, 'api', m[1] + '.js');
    if (!fs.existsSync(file)) { res.statusCode = 404; return res.end('not found'); }
    let raw = '';
    for await (const c of req) raw += c;
    req.query = Object.fromEntries(url.searchParams);
    try { req.body = raw && /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw) : raw; }
    catch (e) { res.statusCode = 400; return res.end('{"error":"Invalid JSON"}'); }
    try { await require(file)(req, vercelRes(res)); }
    catch (e) { console.error(e); if (!res.headersSent) { res.statusCode = 500; res.end('{"error":"internal"}'); } }
    console.log(req.method, url.pathname + url.search, res.statusCode);
    return;
  }
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^([\\/])+/, '');
  if (!p || p.endsWith(path.sep)) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || p.startsWith('dev') || p.startsWith('.') || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.statusCode = 404; return res.end('not found');
  }
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Ramal em http://localhost:${PORT} (KV em memória${process.env.KV_FILE ? ', salvo em ' + process.env.KV_FILE : ''})`));
