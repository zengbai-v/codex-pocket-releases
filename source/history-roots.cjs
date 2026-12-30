'use strict';
const fs = require('node:fs');
const path = require('node:path');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOURCE_KINDS = new Set(['appServer', 'cli', 'vscode']);
const MAX_PAGES = 100;
const IS_WIN = process.platform === 'win32';
const rootKey = (p) => (IS_WIN ? p.toLowerCase() : p);
function isEligibleThread(t) {
  if (!t || typeof t !== 'object') return false;
  if (typeof t.id !== 'string' || !UUID_RE.test(t.id)) return false;
  if (t.ephemeral) return false;
  if (t.parentThreadId || t.attachedToThreadId || t.agentRole) return false;
  if (t.threadSource != null && t.threadSource !== 'user') return false;
  return SOURCE_KINDS.has(t.source);
}
function defaultIsDirectory(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}
async function discoverHistoryRoots(rpc, ownRoot, isDirectory = defaultIsDirectory) {
  const known = new Map();
  const seenCursors = new Set();
  const ownKey = typeof ownRoot === 'string' ? rootKey(path.resolve(ownRoot)) : undefined;
  let cursor;
  let pages = 0;
  for (;;) {
    if (++pages > MAX_PAGES) throw new Error('thread/list pagination exceeded limit');
    const params = {
      currentAccountOnly: true,
      limit: 40,
      sortKey: 'updated_at',
      sourceKinds: ['appServer', 'cli', 'vscode'],
      archived: false,
      ...(cursor ? { cursor } : {}),
    };
    const res = await rpc.request('thread/list', params, 10000);
    if (!res || typeof res !== 'object' || !Array.isArray(res.data)) {
      throw new Error('thread/list returned unexpected data');
    }
    for (const t of res.data) {
      if (!isEligibleThread(t)) continue;
      const dir = typeof t.cwd==="string"&&path.isAbsolute(t.cwd)?path.resolve(t.cwd):null;
      if (typeof dir !== 'string' || !path.isAbsolute(dir)) continue;
      const key = rootKey(dir);
      if (key === ownKey || known.has(key) || dir===path.parse(dir).root || key===rootKey(require("node:os").homedir())) continue;
      if (!isDirectory(dir)) continue;
      known.set(key, dir);
    }
    const next = res.nextCursor;
    if (next == null || next === '') break;
    if (typeof next !== 'string') throw new Error('thread/list returned invalid cursor');
    if (seenCursors.has(next)) throw new Error('thread/list returned repeated cursor');
    seenCursors.add(next);
    cursor = next;
  }
  return [...known.values()].sort();
}
module.exports = { discoverHistoryRoots, isEligibleThread };
