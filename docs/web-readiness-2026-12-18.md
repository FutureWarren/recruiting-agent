# Orbit Web readiness review · 18 December 2026

**Draft for review. Hold release.** Production reported `da32143f34891dff052be55947905d20de64b2ba` on `chatgpt/web-active-task-controls`. All 140 web file hashes in the clean baseline build matched. The extension is built separately. The production store version observed was 0.10.1. The marketing default branch has a different history.

## Product and safety contracts

| Area | Before | Candidate and regression target |
| --- | --- | --- |
| Entry and setup | Desktop-first handoff and repeated setup | Web entry alongside the installer. Start with a goal, preview the review step, skip or resume per account. Keep tools and desktop links accessible. |
| Outreach | Separate setup and task surfaces | Desktop Orbit ring, plain-language composer, examples and saved goals. Preserve configurable search terms, preparation choice and planner behavior. Keep results beside the current checkpoint. |
| Applications | Manual fields before résumé | Suggest missing fields from a readable PDF or DOCX. Extract locally, preserve edits, confirm account changes and explicitly opt in to sharing. The existing résumé upload still saves the file to the account. Never infer immigration answers. |
| Chrome | A remote session could look local | Verify this profile and compatible version, recover after installation, distinguish reauthorization from reconnection and explain all-device revocation. |
| Activity and recovery | Ambiguous progress after a partial result | Distinguish waiting, paused, stopped, failed, searched, draft approval and provider receipt. Preserve intent across ambiguous outcomes. Check history before retrying. |
| Contacts and credits | Stale reads and uncertain follow-up state | Discard stale contact reads, surface unavailable history, reset consent on edits and refresh server balances after background outcomes. |

The Web client and extension panel use existing endpoints. No change to discovery, qualification, prompts, execution, permission scope, Draft or Action policy, pricing, billing, schema, OAuth configuration, deployment workflows or desktop source. Keep the existing connector pinned during review.

## Evidence by scope

- Run Node 22, npm ci, npm run build, npm run test:unit (91), npm run test:chrome-install (3), npm run build:web and npm run test:web (82). Run npm run test:production and npm run test:commercial for public pages. All passed locally on code revision `6c41aca`. npm audit reported zero findings. The initial web suite had 45 passes and 24 failures. Route and fixture updates mean the two totals are not comparable counts of product defects.
- One isolated npm run test:unified check used a compatible legacy protocol fixture. Contract tests use controlled responses. Require separate live evidence before release.
- Chromium 153 with unpacked 0.10.1 and a loopback backend, worker, relay and PostgreSQL verified installation after page load, single pairing, account mismatch, revocation, restart, offline retries, two independent tasks, pause, resume, disconnect, stop, history and zero charges. Two attempts to reserve against a zero balance returned 402 at the API. A practice application filled six fields and remained ready for review. A board outage preserved the retry identifier. PDF on Web yielded nine suggestions. Extension DOCX yielded eleven. One embedded-font PDF yielded zero in the native reader.
- Acceptance used locally served candidate UI assets and the real staging API. Google sign-in, Chrome pairing, LinkedIn search, pause, refresh, resume, history and saving one contact survived review. A normal search returned ten unverified links. The school-specific flow returned zero verified matches for the same terms. Investigate education evidence and loading before proposing a pipeline change. No email or job submission was attempted. No claim of a first-ever Google registration.
- 68 automated accessibility scans across four viewport/theme combinations and 42 keyboard checks passed. The scanned task detail was stopped. Manual assistive technology review remains open.
- In five fresh local preview contexts per version, median script and stylesheet requests fell from 49 to 5. Decoded size went from 762,008 to 743,065 bytes. No document readers fetched before selection. Measure production separately.

## Release gates

1. Resolve or disposition the four reproducible failures on the untouched worker baseline (61/65 in serial and parallel). Check SDK tool ordering, two Action receipt tests blocked at quantity review for “a personal message”, and a PostgreSQL invitation fixture losing its search path after a duplicate insert. Backend regression subset passed 547/547. No change to quantity policy without explicit approval.
2. Verify a fresh provider signup and a returning login through browser restart. The extension kept its grant but the site required authentication again. Verify a real store upgrade and multi-profile tab ownership. Check the native PDF fallback and the zero verified alumni result.
3. With approved test identities and destinations, verify Gmail OAuth expiry, draft-only behavior, separate approved Action, sending, follow-ups, employer review and confirmation, Tracker evidence and nonzero credit reservation, settlement and release against the ledger. Acceptance settings differ from production. No Outlook provider was present in the observed configuration.
4. Freeze an immutable candidate and verify direct routes, version skew, slow networks, accessibility and the release manifest in a production-like environment. Do not promote when any effect or charge is unexplained.

## Release and rollback

After explicit release approval only, retain the baseline web artifact and manifest, validate the existing store extension first, stage the candidate and compare session, task, receipt and credit error rates with baseline. Start with internal accounts, then expand only after reconciliation. Treat extension distribution as a separate approval and verify compatibility in both directions. Do not bundle database, provider or execution changes.

For authentication loops, misattributed sessions, duplicate effects, lost receipts or credit drift, halt expansion, restore the prior immutable web artifact, verify manifest hashes and existing-extension pairing, then reconcile in-flight task IDs with provider receipts and the ledger. Never replay uncertain actions automatically. If a separately approved extension release needs reversal, stop rollout and ship the prior compatible panel under a valid higher version after review. Web rollback cannot undo a submitted application, sent message or credit entry.
