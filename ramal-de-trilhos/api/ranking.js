const { kv } = require('@vercel/kv');

const KEY = 'ranking';
const MAX = 20;

module.exports = async function handler(req, res) {
  if (req.method === 'GET') {
    const list = (await kv.get(KEY)) || [];
    return res.json(list);
  }

  if (req.method === 'POST') {
    const { id, name, score } = req.body || {};
    if (!name || typeof score !== 'number') {
      return res.status(400).json({ error: 'name and score required' });
    }
    const list = (await kv.get(KEY)) || [];
    const entry = { id: id || crypto.randomUUID(), name, score, at: Date.now() };
    list.push(entry);
    list.sort((a, b) => b.score - a.score);
    const trimmed = list.slice(0, MAX);
    await kv.set(KEY, trimmed);
    return res.json(entry);
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
