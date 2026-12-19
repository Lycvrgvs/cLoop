# cLoop 1.5.2

**cLoop** (short for *council loop*) is a project-local workflow for coding agents. You and the root agent agree on what success means. Two independent models, the **council**, then judge separately whether that success was reached. When they disagree, cLoop narrows the disagreement to the single disputed claim and tests what would settle it, rather than taking a vote.

A bounded change with exact proof takes the **DIRECT** route: no council calls. A decision that deserves a second perspective takes the **COUNCIL** route: the pair plans, can optionally explore alternatives, and reviews the result. The root builds, verifies and asks you to accept. A small engine (`.cloop/cloop.mjs`) records every step and checks the order of steps.

cLoop has two standalone **editions** for Codex and Claude Code, plus an experimental cross-lab edition. Each edition has two **profiles** (`town`, `high`) that set the council's models. **Builders** that hand build steps to cheaper models are optional. cLoop can also run inside [Bridgecode](#with-bridgecode) as an extension.

## How it works

<!-- flow:start (generated from flow.json by tools/flow-diagram.mjs; do not edit) -->
```mermaid
flowchart LR
  ROOT -->|DIRECT| BRIEF
  ROOT -->|COUNCIL| PLAN
  BRIEF --> LOOP
  BRIEF --> PLAN
  BRIEF --> STOPPED
  PLAN --> LOOP
  PLAN --> STOPPED
  LOOP --> PLAN
  LOOP --> ACCEPT
  LOOP --> STOPPED
  ACCEPT --> LOOP
  ACCEPT --> PLAN
  ACCEPT --> DONE
  ACCEPT --> STOPPED
```
<!-- flow:end -->

```text
ROUTE     DIRECT: bounded work with exact proof          → BRIEF → LOOP
          COUNCIL: a material judgment                   → PLAN  → LOOP
          a DIRECT task that turns out ambiguous escalates to PLAN
PLAN      plan pair → decide → rubric → (optional explore pair → decide) → build
          status reports buildReady: true only after a recorded plan decision,
          a frozen rubric and no open pair; builders wait for it
RUBRIC    single-property criteria: CORE or NON-CORE;
          DETERMINISTIC, HYBRID or JUDGMENT; at least one integrated criterion
LOOP      build the whole change, CORE first → run checks on the real candidate
          → review pair for the open HYBRID and JUDGMENT criteria → compare
DISAGREE  probe the disputed fact → narrow pair on that one criterion; no third vote
ACCEPT    verify → the root asks once → only your explicit agreement records accept
```

**The council pair.** Planning, exploring, reviewing and narrowing use the same operation. The engine writes one packet file per seat under `cloop/packets/`, holding the original task text (from `init --source` when the task came from a file) separately from the triggering message. The root sends each member only its own packet, unchanged. The engine checks the packet's digest when the answer is submitted. Members are fresh, read-only contexts. They never see each other's replies or the task records. Each returns one JSON answer. Plan and explore pairs close with `decide` (the root records the choice and its basis). Review and narrow pairs close with `compare`.

**Verdicts need evidence.** MET needs positive evidence. NOT_MET needs a reproducible case. A missing observation is UNVERIFIED. The root reproduces a claimed violation before changing work and never adds criteria just to satisfy a suggestion. One `run ID1,ID2 -- executable args...` can supply several criteria from the same revision.

**What the engine can and cannot attest.** The engine checks the order of steps, actor labels, packet digests and the files it hashes (the working tree except `.git`, `node_modules`, `.cloop/` and `cloop/`). It reports `buildReady`, but it cannot stop a host from dispatching a builder early, and it cannot prove that a worker read its packet. It runs only the commands the root chooses. The host and operator remain responsible for real actor independence, for the adequacy of the proof and for reviewing commands before they run.

Run `node .cloop/cloop.mjs --help` for the command schemas and `node .cloop/cloop.mjs status` for the active task.

## Editions

Pick the edition that matches the harness you will run the root in. All three are in this repository and use the same engine, flow and cards. Only the profile's roles lines, the installer and how members are launched differ.

| Edition | Root runs in | Council members launched as | Instruction file | Needs |
| --- | --- | --- | --- | --- |
| `codex` | Codex | native Codex subagents (`spawn_agent`, fresh context) | `AGENTS.md` | Codex |
| `claude` | Claude Code | native `Agent` subagents (not forks) with explicit model and effort | `CLAUDE.md` | Claude Code |
| `fusion` | Claude Code | Member A: native `Agent`; Member B and the explorer: `codex exec -s read-only` | `CLAUDE.md` | Claude Code, plus `codex` on `PATH` and logged in |

`fusion` is the only edition whose council spans two labs. In `codex` and `claude` both members come from the same lab, so each review must name the closest misleading success with extra care.

**`fusion` was called `exp` before 1.5.2.** It is the same edition under a new name, matching cheapGPT's `fusion` edition. `--edition exp` still works: it installs `fusion` and says so. An existing `exp` install is a `fusion` install: `update` moves it in place and keeps the profile, builders, hook mode, your `.claude/settings.json` entries and the `cloop/` records. It records the move once in `.cloop/state.json` (`migratedFrom`). Active tasks still follow the version rule under [Update](#update).

**Always pass `--edition` on install.** If you leave it out, a new project gets `fusion`. That historical default needs Codex installed and logged in, even on a Claude Code machine. `update`, `doctor` and `uninstall` detect the installed edition themselves. `update --edition <another>` is refused. To switch editions, run `uninstall`, then `install --edition <name>`.

## Profiles

Install exactly one profile per project. The **root** column shows the recommended model. The session you actually run is always the root. Members judge every pair. The explorer handles optional exploration.

| Edition | Profile | Root (recommended) | Member A | Member B | Explorer | Account |
| --- | --- | --- | --- | --- | --- | --- |
| `codex` | `town` | gpt-6.1-sol medium | gpt-6.1-terra max | gpt-6.1-sol medium | gpt-6.1-terra medium | ChatGPT Plus |
| `codex` | `high` | gpt-6.1-sol high | gpt-6.1-sol max | gpt-6-astra xhigh | gpt-6.1-sol medium | ChatGPT Pro |
| `claude` | `town` | Opus 5.5 medium | Sonnet 5.5 xhigh | Opus 5.5 medium | Sonnet 5.5 medium | Claude Max |
| `claude` | `high` | Opus 5.5 high | Opus 5.5 xhigh | Fable 5.1 xhigh | Opus 5.5 medium | Claude Max (higher tier) |
| `fusion` | `town` | Opus 5.5 medium | Opus 5.5 medium (Agent) | gpt-6.1-terra max (`codex exec`) | gpt-6.1-terra medium | Claude Max + ChatGPT Plus |
| `fusion` | `high` | Opus 5.5 high | Opus 5.5 xhigh (Agent) | gpt-6.1-sol max (`codex exec`) | gpt-6.1-sol medium | Claude Max + ChatGPT Pro |

`town` (Town Council) handles everyday to hard tasks on smaller accounts. `high` (High Council) is for the hardest tasks. The installed policy tells the root never to silently substitute a model or effort level. Aliases: `town-council`, `high-council`.

## Optional builders (`--builders`)

By default the root builds. With `--builders cheap` or `--builders cheap-100`, cheaper builder models take the build steps. A **dynamic** builder handles work whose exact result cannot be stated in advance. A **mechanical** builder applies an exact rule. The council never changes, so builders and judges stay separate. Builders wait until `status` shows `buildReady: true`. Choose builders independently of the profile.

| `--builders` | `codex` and `fusion`: dynamic / mechanical | `claude`: dynamic / mechanical |
| --- | --- | --- |
| `none` (default) | the root builds | the root builds |
| `cheap` | gpt-6.1-terra medium / gpt-6-luna max | Sonnet 5.5 medium / Haiku 5.5 xhigh |
| `cheap-100` | gpt-6.1-terra max / gpt-6-luna max | Sonnet 5.5 xhigh / Haiku 5.5 xhigh |

The rows are vendored from cheapGPT 1.11.1 (`editions/<edition>/vendor/cheapgpt-builders.json`). Each cLoop edition uses the cheapGPT edition of the same name. Nothing is fetched at install. `update` keeps the recorded value until you pass another one. `--builders none` returns to root-built steps.

Standalone cLoop and standalone cheapGPT are never installed in the same project. If cheapGPT is present, `install` and `update` stop before writing anything. Uninstall cheapGPT with its own installer first, then install cLoop with the matching `--builders` value. To run a council and cheap builders together under one install, use Bridgecode.

## With Bridgecode

[Bridgecode](https://github.com/LycurgusxLycurgus/bridgecode-cli) can carry cLoop as an extension (`--extension cloop:town` or `cloop:high`), optionally together with `cheapgpt:cheap|cheap-100`. Use either Bridgecode or standalone cLoop in a project, not both.

- Bridgecode installs from its own repository and its own README. It does not use this installer, and the cLoop engine described here is not installed.
- Inside Bridgecode the cLoop profile assigns the planner, reviewer, loop-breaker and explorer roles to the same model pairs listed above. Building stays with the root unless cheapGPT is also installed. Bridgecode's own flow, engine and commands apply.
- If a project already has standalone cLoop (`.cloop/`, its `state.json` or a `cloop:managed` block), Bridgecode's `install` writes nothing and prints a removal plan. With your consent, `install --replace-standalones` removes exactly the files cLoop installed and leaves the `cloop/` task records in place. Finish open cLoop tasks first.

## For agents: install

Read this README completely and inspect the target project before acting. Install, update or uninstall only when the user asks. Use one package checkout (one version) for the dry-run, the operation and `doctor`.

1. **Confirm the scope.** cLoop is project-local. Never install it into a home directory or as a global skill. `--global` is refused. Never use the target project as the package checkout.
2. **Check for conflicts.** If the project has standalone cheapGPT, or a Bridgecode install, stop and ask the user which package to keep (see above). If it has a `cloop/` folder from cLoop 1.2.x or earlier, its task records are incompatible with 1.5. Finish those tasks with the old version, and move `cloop/` outside the project before installing.
3. **Choose with the user.** Pick the edition from the harness you run in (Codex: `codex`, Claude Code: `claude`; offer `fusion` only when the user has a Codex login and wants a cross-lab council). Then pick one profile (`town` or `high`) and a builders value (`none` unless they ask). Recommend from the tables above. Ask when the harness or account is unclear.
4. **Get the package.** Use Node.js 22 or newer and Git. Clone the release tag outside the project:

   ```sh
   git clone --branch v1.5.2 --depth 1 https://github.com/Lycvrgvs/cLoop.git <checkout>
   ```

   Or download [cloop-1.5.2.zip](https://github.com/Lycvrgvs/cLoop/releases/download/v1.5.2/cloop-1.5.2.zip) and extract it into an empty directory outside the project. Use the absolute path of that directory as `<checkout>`.
5. **Dry-run, install, check.** From the target project:

   ```sh
   node <checkout>/install.mjs install --project . --edition codex --profile town --dry-run
   node <checkout>/install.mjs install --project . --edition codex --profile town
   node <checkout>/install.mjs doctor --project .
   ```

   Substitute the chosen edition and profile, and add `--builders cheap|cheap-100` to both install commands when chosen. Never paste profile text into `AGENTS.md` or `CLAUDE.md` yourself, and never install a second profile.
6. **Hand over activation** (below). Then read the complete installed instruction file and follow it within your host's instruction hierarchy.

## Activation

`doctor` checks only the installation on disk. It cannot see whether the host loaded the hooks. Activation is confirmed only by a live turn.

- **Codex (`codex`):** trust the project, review the cLoop hooks with `/hooks`, and set the root model (`town`: gpt-6.1-sol medium; `high`: gpt-6.1-sol high).
- **Claude Code (`claude`, `fusion`):** accept the workspace trust dialog, review the hooks with `/hooks`, and set the root model with `/model` (`town`: Opus 5.5 medium; `high`: Opus 5.5 high). For `fusion`, check that `codex` runs and is logged in.

Then reopen the same conversation in the project (or start a session from the project) and send a message. Run `node .cloop/cloop.mjs receipt` and confirm that it shows that message and its time. If it shows nothing, the hooks are not running. Fix the trust or hook review before starting work. With `--no-hooks`, the root records each user turn itself from the exact prompt.

## Update

```sh
git -C <checkout> fetch --tags && git -C <checkout> checkout v<new version>
node <checkout>/install.mjs update --project . --dry-run
node <checkout>/install.mjs update --project .
node <checkout>/install.mjs doctor --project .
```

**Finish active tasks with the engine that started them before updating.** The engine accepts only a task saved by its own version. After an update, a task saved by any other version is refused, even for `status`, `report` and `issue`, with "Archive legacy cloop/ outside the project before starting a new task". This holds for every version step, including 1.5.1 to 1.5.2. `update` does not check for an open task and does not change `cloop/`. So close or stop the task first, and run any `issue` report for it before updating. Then move that `cloop/` folder outside the project, or keep the older checkout to read it. `update` keeps the edition, the hook mode and the builders value. `--profile` and `--builders` change them. After an update, check activation again with a live turn.

## Reporting a problem

After a task is accepted or stopped, you can ask the root to report a problem you met. Only a transferable cLoop workflow failure is reported: a defect in the engine, cards, profile, packets or hooks that would recur in another project. The product defect a task found and fixed is not. This works the same in every edition.

```sh
node .cloop/cloop.mjs issue draft                                  # citable record events and the finding schema, or "nothing substantiated to report"
node .cloop/cloop.mjs issue draft @cloop/issue/finding.json        # the root's judgment; transferable false ends reporting
node .cloop/cloop.mjs issue preview                                # the exact report and its sha256
node .cloop/cloop.mjs issue consent "your exact reply"             # or: issue decline "your exact reply"
node .cloop/cloop.mjs issue submit                                 # only after consent, only to a configured sink
```

- **Finding.** `issue draft` numbers the record events a report may cite: refusals, failed runs and probes, council verdicts that found a violation or split, corrections, escalations, invalidated pairs, stops and your turns during the work. With none, the engine says there is nothing substantiated to report. The root then states its own judgment in a finding: whether the failure transfers to other projects and why. The engine checks structure and citations, not wording. `"transferable": false` records a product-only resolution: no draft, and `issue preview` refuses. A method finding needs a title, goal, reproduction steps with expected and observed results, the supported cause apart from what stays uncertain, the remedy that worked and its proof, the general condition, a regression check that tells the defect from its fix, and your discoveries apart from agent actions. The engine renders it as a standalone report with the cited events appended.
- **Installation named.** The report names the cLoop version, edition, profile and builders. It names the public profile only while the installed policy block still matches the hash the installer recorded. A block changed afterwards, such as a local trial override, is reported as a local policy, never as the public profile.
- **Preview.** The preview accepts only that rendered draft, unchanged. It refuses absolute and local paths, emails, credentials and secret assignments. It stores the exact bytes under `cloop/issue/<sha256>.md` and shows you the report and its sha256. The root asks you once.
- **Consent.** Consent or decline must quote your reply on a new turn after the preview. Consent covers that sha256 only. A changed report needs a new draft, preview and answer.
- **Submit.** `submit` sends those bytes once, on standard input, to the sink configured in `.cloop/report-sink.json`: `{"command": [argv], "preview": [optional argv], "consent": "optional path"}`. If `command` holds `--consent <file>`, the consent record is also written there. Paths must stay inside the project. If the sink refuses, the root redacts the finding, drafts, previews and asks again. **Without that file nothing leaves the project:** you get the approved report to file yourself. cLoop never configures or contacts a tracker on its own.

## Commands and options

```sh
node <checkout>/install.mjs install   --project . --edition codex|claude|fusion --profile town|high [--builders none|cheap|cheap-100]
node <checkout>/install.mjs update    --project . [--profile …] [--builders …]
node <checkout>/install.mjs doctor    --project .
node <checkout>/install.mjs uninstall --project .
```

| Option | Effect |
| --- | --- |
| `--dry-run` | Validate and report without writing |
| `--force` | Overwrite a cLoop block that was edited by hand (review it first) |
| `--json` | Machine-readable output |
| `--no-hooks` / `--hooks` | Skip or install (default) the turn and compaction hooks |
| `--agents-md-limit 96k\|default` | `codex` only: whether cLoop sets Codex's `AGENTS.md` read limit |

Edition specifics:

- **`codex`** merges a marked `[features.multi_agent_v2]` block into `.codex/config.toml` (native multi-agent, 30-minute default wait). Unless you pass `--agents-md-limit default`, it also sets `project_doc_max_bytes = 98304` in its own marked block, so the policy fits next to a long `AGENTS.md`. Keys you already own are never overwritten. The installer refuses to guess around dotted or duplicate tables.
- **`fusion`** (formerly `exp`) adds `Bash(codex exec:*)` to `.claude/settings.json` unless you already had it, and `uninstall` removes it only if cLoop added it. No `AGENTS.md` in the project or any parent directory may hold a cLoop or cheapGPT block, because `codex exec` sessions would load it as their own policy. `doctor` reports it if one does.

## What it writes

```text
AGENTS.md (codex) / CLAUDE.md (claude, fusion)   bounded block between <!-- cloop:managed:start --> and :end -->
.cloop/cloop.mjs, .cloop/flow.json, .cloop/cards/   the engine, its flow and its five cards
.cloop/state.json                             edition, profile, builders, hashes, hook mode and ownership records
codex:          .codex/config.toml (marked blocks), .codex/hooks.json, .codex/hooks/cloop-turn.mjs
claude, fusion: .claude/settings.json (cLoop hook entries; fusion: the codex exec permission),
                .claude/hooks/cloop-turn.mjs
```

Everything outside the markers stays yours, and `uninstall` removes only what cLoop installed. Your own files in `.cloop/`, such as `report-sink.json`, stay. The prompt hook records each turn for `receipt` and returns a reminder. On compaction, the Codex hook re-injects the managed block. Claude Code re-reads `CLAUDE.md` itself, so its hook adds only a short reminder.

While a task runs, the engine keeps its records in `cloop/` (`state.json`, `events.jsonl`, `packets/`, evidence files). These records are local: keep them out of commits, and keep prompts and run evidence private.

## Development

```sh
node tools/release.mjs --check
node tools/flow-diagram.mjs --check   # this README's diagram matches flow.json
node cloop.mjs check
node --test
```

Profiles are generated. To change them, edit `cards/root.md` or an edition's model catalog, then run `node tools/release.mjs`. To refresh the builder rows, run `node tools/sync-builders.mjs --cheapgpt <checkout>` against a cheapGPT checkout at a pinned commit, then `node tools/release.mjs`. Every edition takes its builders from the cheapGPT edition of the same name; `fusion` also reads an older cheapGPT checkout, where that edition was still called `exp` (before cheapGPT 1.11.1). After changing `flow.json`, run `node tools/flow-diagram.mjs` to rewrite the diagram. The changelog lists each release's install footprint, for tools that detect or remove cLoop.
