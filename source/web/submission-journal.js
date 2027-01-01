(function(root){
'use strict';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64_RE = /^[0-9a-f]{64}$/;
const FIELDS = ['version', 'requestId', 'target', 'fingerprint'];

const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
const isTarget = (v) => v === null || isUuid(v);

function isValidRecord(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (keys.length !== FIELDS.length || !FIELDS.every((k) => Object.prototype.hasOwnProperty.call(v, k))) return false;
  return v.version === 1 && isUuid(v.requestId) && isTarget(v.target) && typeof v.fingerprint === 'string' && HEX64_RE.test(v.fingerprint);
}

function createSubmissionJournal(storage, key, randomId) {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') throw new TypeError('Invalid storage');
  if (typeof key !== 'string' || !key) throw new TypeError('Invalid storage key');
  if (typeof randomId !== 'function') throw new TypeError('Invalid randomId');

  // Only a valid unresolved record is returned; corruption is never treated as empty.
  function read() {
    const raw = storage.getItem(key); // Blocked storage errors propagate.
    if (raw === null) return null;
    let parsed;
    try { parsed = JSON.parse(raw); } catch (e) { throw new Error('Corrupt journal: malformed JSON'); }
    if (!isValidRecord(parsed)) throw new Error('Corrupt journal: invalid shape');
    return { version: 1, requestId: parsed.requestId, target: parsed.target, fingerprint: parsed.fingerprint };
  }

  function claim(target, fingerprint) {
    if (!isTarget(target) || typeof fingerprint !== 'string' || !HEX64_RE.test(fingerprint)) throw new TypeError('Invalid claim');
    const current = read(); // Corrupt or blocked storage fails closed.
    if (current) {
      if (current.target === target && current.fingerprint === fingerprint) return current.requestId;
      throw new Error('Unresolved submission conflicts with this claim');
    }
    const requestId = randomId();
    if (!isUuid(requestId)) throw new Error('randomId did not return a UUID');
    const record = { version: 1, requestId, target, fingerprint };
    storage.setItem(key, JSON.stringify(record));
    const stored = read(); // Verify persistence; never return an unstored id.
    if (!stored || stored.requestId !== requestId || stored.target !== target || stored.fingerprint !== fingerprint) throw new Error('Journal write was not persisted');
    return requestId;
  }

  function settle(requestId) {
    if (!isUuid(requestId)) throw new TypeError('Invalid requestId');
    const current = read(); // Corrupt or blocked storage fails closed.
    if (!current || current.requestId !== requestId) return false; // Never remove a mismatch.
    storage.removeItem(key); // Storage errors propagate.
    if (read() !== null) throw new Error('Journal settlement was not persisted');
    return true;
  }

  // On supported browsers, one workbench at a time may upload/claim/send/settle
  // or explicitly release this node's pending record. Never queue a second send.
  let localBusy=false;
  async function exclusive(fn, locks=globalThis.navigator?.locks) {
    if (typeof fn !== 'function') throw new TypeError('Invalid journal operation');
    if (!locks?.request) { // Legacy browser: retain existing single-window behavior.
      if (localBusy) throw new Error('正在处理上次发送，请稍后手动重试');
      localBusy=true;
      try { return await fn(); } finally { localBusy=false; }
    }
    return locks.request(key, {mode:'exclusive',ifAvailable:true}, lock => {
      if (!lock) throw new Error('另一窗口正在发送或处理上次发送，请稍后手动重试');
      return fn();
    });
  }
  return { read, claim, settle, exclusive };
}
if(typeof module!=='undefined'&&module.exports)module.exports={createSubmissionJournal};else root.createSubmissionJournal=createSubmissionJournal;
})(globalThis);
