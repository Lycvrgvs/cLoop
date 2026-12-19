# Changelog

Other tools may detect and cleanly remove a cLoop install by its footprint: the managed block markers in the policy file, the fields of `.cloop/state.json` (including `codexPermission`, whether cLoop added the `Bash(codex exec:*)` permission), the hook tags, the engine folder's file set, and the header of the legacy root `cloop.mjs`. Each release lists what it changes in that footprint.

## 1.5.2

Report a cLoop workflow failure after a task closes: `issue draft`, `preview`, `consent` or `decline`, and `submit`. A report is sent only to a sink the owner configures in `.cloop/report-sink.json`. The `exp` edition is renamed `fusion`, matching cheapGPT. Builders come from cheapGPT 1.11.1.

- **Edition rename.** `editions/exp/` becomes `editions/fusion/`, and the catalogs and vendored builder rows say `fusion`. `--edition exp` is still accepted: it installs `fusion` and prints a notice. A new project without `--edition` still gets this edition, now as `fusion`. `update` moves an existing `exp` install to `fusion` in place. Profile, builders, hook mode, settings entries, the `codex exec` permission record and `cloop/` records are kept.
- **Active tasks.** The engine still refuses a task saved by another version, including a 1.5.1 task, even for `status`. Finish, stop or report the task before updating. (The 1.5.1 notes said 1.5.0 tasks continue. They did not: the same exact-version check was already there.)
- Footprint:
  - `.cloop/state.json` gains `edition` (`fusion`, `claude` or `codex`). An `exp` install updated in place also gains `migratedFrom: {edition: "exp", packageVersion, at}`, written once. States without `edition` are still read from `instructionFile`, `codexPermission` and the council. `packageVersion` becomes `1.5.2`.
  - Managed block markers, hook tags, hook scripts and the engine folder's file set are unchanged. The managed block text and its hashes follow the root card's new REPORTING section and the cheapGPT 1.11.1 Builders line.
  - `uninstall` keeps the owner's own files in `.cloop/`, such as `report-sink.json`. The engine writes report records under `cloop/issue/`.
  - Repository path for consumers that pin it: `editions/exp/` becomes `editions/fusion/`.

## 1.5.1

Correct the COUNCIL sequencing. A finished plan or explore pair now asks for `decide`, not `compare`; review and narrow pairs still close with `compare`. `status` reports `buildReady` on COUNCIL tasks: true only after a recorded plan decision, a frozen rubric and no open pair. The root card states the host order (plan pair, decide, rubric, optional explore pair and decide, then build) and holds builders until `buildReady` is true. The engine reports readiness; it cannot stop a host dispatch.

- Builders stay on cheapGPT 1.11.0.
- Footprint: managed block markers, hook tags, hook scripts, `.cloop/state.json` fields and the engine folder's file set are unchanged. `packageVersion` becomes `1.5.1`; the managed block text and its hashes follow the root card. Tasks saved by 1.5.0 continue.

## 1.5.0

Give a clear task a direct path. When a decision deserves a second perspective, two independent council members define success and judge the result separately. If they disagree, isolate the disputed claim and test what would settle it.

- DIRECT skips council calls for bounded work with exact proof. COUNCIL supports planning, targeted exploration and independent review.
- Original task text travels in separate seat packets. One run can supply several criteria with evidence from the same revision.
- Codex gains the Terra profile. Optional builder assignments come from cheapGPT 1.11.0.
- Installation footprint keeps the managed policy, hooks and .cloop/ directory. The card set and task record format change. Finish open tasks with the old version and move cloop/ outside the project before updating.

## 1.2.4

Every edition on one branch: `main` carries `exp` (until now the `main` branch), `claude` and `codex`; `install --edition <name>` picks one, a new project gets `exp`, and `update` keeps the edition a project has (read from its install state: `instructionFile`, `codexPermission`, and for a Claude Code install without the permission record, its council). The `claude` and `codex` branches are frozen at 1.2.3. Builders re-synced from cheapGPT 1.10.4, whose editions now have the same names as cLoop's. The engine reports 1.2.4; tasks saved by 1.2.3 keep owing every prevent.

Footprint, per edition, checked by installing every edition, profile, builders value and hook mode from the old branch and from `main`:
- Managed block markers: unchanged (`<!-- cloop:managed:start -->`, `<!-- cloop:managed:end -->`). With `--builders cheap|cheap-100`, the block's one Builders line names cheapGPT 1.10.4 and its new edition name (`exp`, `claude`, `codex`; was `exp`, `claude-edition`, `main`).
- `.cloop/state.json` fields: unchanged, no field added (`packageVersion` becomes `1.2.4`; with builders, `buildersSource` names cheapGPT 1.10.4, and the block and profile hashes follow the Builders line).
- Hook tags: unchanged (`cloop:`, `cloop-turn.mjs`); the hook scripts are byte-identical.
- Legacy root `cloop.mjs` header: unchanged (`// cLoop tool: the flow, the escalation ladder`); update still removes it.
- Engine folder file set (`.cloop/`): unchanged (`cloop.mjs`, `flow.json`, `cards/` with the same 20 `.md` files; only `cloop.mjs` changes).
- The `Bash(codex exec:*)` permission record: unchanged (`exp` only).
- Repository paths for consumers that pin them: the vendored builder rows move from `vendor/cheapgpt-builders.json` to `editions/<edition>/vendor/cheapgpt-builders.json`, the profiles from `profiles/` to `editions/<edition>/profiles/`.

## 1.2.3

The prevent (step back, then one-block) is enforced by the engine in every working state, from one `prevent` rule in `flow.json`; the duel's loop-breakers each have their own prevent recorded against their call; the re-define's new definition is a one-block before the user's yes; tasks saved by 1.2.2 continue.

Footprint:
- Managed block markers: unchanged (`<!-- cloop:managed:start -->`, `<!-- cloop:managed:end -->`).
- `.cloop/state.json` fields: unchanged (`packageVersion` becomes `1.2.3`).
- Hook tags: unchanged (`cloop:`, `cloop-turn.mjs`).
- Legacy root `cloop.mjs` header: unchanged (`// cLoop tool: the flow, the escalation ladder`); update still removes it.
- Engine folder file set (`.cloop/`): unchanged (`cloop.mjs`, `flow.json`, `cards/` with the same 20 `.md` files; their text changes).
- The `Bash(codex exec:*)` permission record: unchanged.

## 1.2.2

One climb (one-shot → next-shot → release gate), a prevent (step back + one-block) before every step, the council on every criterion at every step, a re-define that asks the user twice, a git store that keeps the checkout's HEAD and cannot push, and migration of tasks started on 1.2.0.

Footprint:
- Managed block markers: unchanged (`<!-- cloop:managed:start -->`, `<!-- cloop:managed:end -->`).
- `.cloop/state.json` fields: unchanged (`packageVersion` becomes `1.2.2`).
- Hook tags: unchanged (`cloop:`, `cloop-turn.mjs`).
- Legacy root `cloop.mjs` header: unchanged (`// cLoop tool: the flow, the escalation ladder`); update still removes it.
- Engine folder file set (`.cloop/`): **changed** in `cards/`.
  - Old (1.2.0): `cloop.mjs`, `flow.json`, `cards/` = accept, adopt, ask, define, done, duel, dueler, dynamic, explore, explorer, gate, judge, loop, mechanical, member, merge, oneshot, step-back, stopped (19 `.md` files).
  - New (1.2.2): `cloop.mjs`, `flow.json`, `cards/` = accept, adopt, ask, define, done, duel, dueler, dynamic, explore, explorer, gate, judge, mechanical, member, merge, next-shot, one-block, oneshot, step-back, stopped (20 `.md` files). `loop.md` is removed; `next-shot.md` and `one-block.md` are added. `update` replaces the whole `cards/` folder.

## 1.2.0

Instructions moved into `cards/*.md` and the flow into `flow.json`; the engine, its flow and its cards install under `.cloop/`. The 1.1.0 root `cloop.mjs` is removed by `update`.
