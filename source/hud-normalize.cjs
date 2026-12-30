'use strict';

const JOB_FIELDS = ['running', 'queued', 'waiting_approval', 'waiting_quota'];
const MAX_COUNT = 100000;

const isSafePositiveMs = (value) => Number.isSafeInteger(value) && value > 0;
const asRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
const asCount = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT
  ? (value === 0 ? 0 : value)
  : null;

function normalizeSnapshot(input) {
  const root = asRecord(input) || {};
  const jobsInput = asRecord(root.jobs) || {};
  const jobs = {};
  for (const field of JOB_FIELDS) {
    jobs[field] = asCount(jobsInput[field]);
  }

  function normalizeQuota(q) {
  const quotaInput = asRecord(q);
  let quota = null;
  if (
    quotaInput &&
    Number.isFinite(quotaInput.remaining) &&
    quotaInput.remaining >= 0 &&
    quotaInput.remaining <= 100 &&
    isSafePositiveMs(quotaInput.resetsAt) &&
    isSafePositiveMs(quotaInput.sampledAt)
  ) {
    quota = {
      remaining: quotaInput.remaining === 0 ? 0 : quotaInput.remaining,
      resetsAt: quotaInput.resetsAt,
      sampledAt: quotaInput.sampledAt,
    };
  }

  return quota;
  }
  const result = {
    schema: 1,
    sampledAt: isSafePositiveMs(root.sampledAt) ? root.sampledAt : null,
    jobs,
    quota: normalizeQuota(root.quota),
  };
  if(root.weeklyQuota!==undefined)result.weeklyQuota=normalizeQuota(root.weeklyQuota);
  const c=asRecord(root.codex);
  if(c&&isSafePositiveMs(c.sampledAt)&&typeof c.complete==='boolean'&&['running','approval','input','unknown'].every(k=>asCount(c[k])!==null))result.codex={running:c.running,approval:c.approval,input:c.input,unknown:c.unknown,complete:c.complete,sampledAt:c.sampledAt};
  return result;
}

module.exports = { normalizeSnapshot };
