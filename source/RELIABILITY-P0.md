# P0 submission recovery candidate

## Reproduced failures
- When a new-chat POST succeeds but its response disappears, a page reload previously cleared the in-memory request ID. A retry dispatched as a new request.
- On service restart, a known dispatched turn that is still in progress recovered to unknown, but another queued turn could begin. A dispatch with an unacknowledged turn ID could also permit a later job.

## Fix
- A node-local browser journal records only version, opaque target, request ID, and SHA-256 content fingerprint before sending. Same content and target can reuse the same ID after reload; a different unresolved request is blocked. No automatic replays. Read-only receipt lookup is authenticated and returns minimal metadata. The user must reconcile or explicitly acknowledge unresolved state before clearing it. An ambiguous attachment upload cannot be blindly recreated.
- Recovered dispatched unknown turns gate the serialized queue. Only exact known upstream turn terminal status releases the gate. Missing turn ID remains fail-closed unless P1 can uniquely bind the exact original client marker (see RELIABILITY-P1.md); no duplicate automatic send and no unsafe force-clear. Status distinguishes currently running work from blocked work.
- The browser journal is a localStorage recovery aid, not an atomic multi-tab coordination protocol; simultaneous independent browser tabs/devices are not covered. If storage is inaccessible or corrupt, submitting is blocked. The documented behavior is a same-browser, same-node reload/retry guarantee, not universal exactly-once execution.

## Verification
`npm test` includes 21 baseline and 4 synthetic P0 tests. For actual browser fault injection, use Playwright (existing local dependency) and Edge: `node test-p0-browser.cjs`. The browser test serves a synthetic authenticated local station, aborts only the accepted POST response, reloads the page, tests a different prompt, then retries the exact original prompt; it asserts exactly one synthetic thread start and turn start. The remaining tests check storage failure, no-turn-ID fail-closed recovery, exact terminal reconciliation, and authenticated receipt privacy/deduplication.

WorkBuddy generated the generic journal implementation (adapted into `web/submission-journal.js`); successful CLI response verified on 2026-12-29 20:07 Beijing. Requests contained generic requirements only, not actual project sessions, tokens, or user information. Server/client integration and synthetic regression tests were implemented locally. No production deployment, cloud changes, or real Codex calls were performed.
