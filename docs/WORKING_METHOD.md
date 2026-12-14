# MloHub Working Method (rules A–N)

Every task on MloHub follows these rules. A–G are the base method; H–N were added after Phase 4, each one from a failed CI round.

## A–G: base method

A. **Plan first.** Before writing code, send a plan: files to change, tables and functions touched, new migrations, risks, and what you will NOT do. Wait for approval.

B. **Schema first.** Before writing any SQL, print the real current columns of every table you will touch (information_schema on staging, read-only) and paste them in the plan. Use only columns that exist. For every function you recreate, print its latest definition with `scripts/latest-function.mjs <name>` and show the diff.

C. **Database tests, not only app tests.** Every new or changed RPC gets SQL tests run against the local test database in CI: (1) anon is refused, (2) a member of another restaurant is refused, (3) role limits (chef/manager/owner/admin), (4) the happy path, (5) calling it twice gives the same result (idempotency), (6) money totals balance in the ledger.

D. **Clean replay.** The CI job `db-replay` applies every migration from zero on a fresh database and runs the SQL tests. A prompt is not done if it fails. Never add a "fix" migration for a migration that is not yet merged: correct it in the branch instead.

E. **No mechanical shortcuts.** No generated keys (`ui.lit.*`), no text glued from pieces, no disabled lint rules, no new exemptions in `docs/tech-debt.md` without saying why.

F. **Report format at the end:** (1) what changed, (2) commands run with their real output (typecheck, lint, tests with counts, db-replay), (3) staging URL and screenshots, (4) KNOWN GAPS: anything skipped, simplified, faked or not tested. An honest gap is fine; an undisclosed one is not.

G. **Safety rules stay:** never touch production (`rrebkpeumvqffuwtqvje`); never weaken RLS; never edit applied migrations; money in integer TZS on the server only; no secrets in `EXPO_PUBLIC_`; `t()` in both languages; files under 400 lines; `npm run deploy:staging` after each prompt (never `--prod`, never `deploy:prod`); merge into main only after approval.

## H–N: additions from Phase 4

H. **Test fixtures:** copy the setup block (users, profiles role/roles, restaurants, members, branches, AAL2 claims, platform settings rows) from the newest green test file; never write new setup inserts from memory. Payout limits live in `platform_operational_settings`; tax/engine/payout mode in `platform_financial_settings`.

I. **Enum values:** keep the enum list comment at the top of every SQL test and check every quoted status literal (in tests AND migrations) against it before pushing.

J. **Named arguments:** call every multi-argument RPC with named arguments (`p_x => ...`), in tests and in new SQL.

K. **Stable error codes:** errors start with a stable code (`409 DEST_ON_HOLD: ...`); tests and the app match the code, never the wording.

L. **One JSON contract:** any JSON passed between the app and SQL (CSV rows, filters, payloads) has one written contract and a unit test that the app's keys equal the SQL keys.

M. **Independent test groups:** each test group creates its own data; no group depends on another group's result.

N. **Clear setup failures:** setup failures raise `'FIXTURE SETUP FAILED: ...'` so they are never confused with real failures. One push per round; read the full PASS/FAIL list before changing anything.

## The review loop

1. Plan (rule A) → the owner sends it for review → approval or changes.
2. Build on a branch named after the prompt (e.g. `p5-0-...`), push, CI `db-replay` must be green.
3. Rule F report → review → merge into main (fast-forward), tag, `npm run deploy:staging` from main.
4. Do not paste CI logs into the chat; give the run number.
