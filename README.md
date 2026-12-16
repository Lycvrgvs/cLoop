# cLoop · Council Loop

Version 1.5.1. Define success together, judge separately, and settle disagreements through evidence. A clear local change can take DIRECT. A consequential choice goes to two independent readers. The root builds, verifies and asks for acceptance.

## Install in a clean target

Download [cLoop 1.5.1](https://github.com/Lycvrgvs/cLoop/releases/download/v1.5.1/cloop-1.5.1.zip) and extract it outside your project. Use Node 22 or newer. Run these commands from your project, replacing /path/to/package with the extracted folder.

    node /path/to/package/install.mjs install --edition codex --profile terra --project .
    node /path/to/package/install.mjs doctor --project .

In Codex, reopen the same conversation, review the project and its hooks, then send a message. Run `node .cloop/cloop.mjs receipt` and match the new message and time. A successful doctor checks installation only. Inspect the installed AGENTS.md before work. If a new host session is necessary, resume from the same project and verify another turn.

The Codex-only terra profile uses gpt-6.1-terra medium for both seats with distinct perspectives. Your active session determines the root model. Use --profile town or high for the existing model configurations. Editions codex, claude and exp retain their installers. Specify the edition explicitly. The historical default is exp. Optional --builders cheap or cheap-100 reads the vendored cheapGPT 1.11.0 builder assignments. Keep builders separate from judges.

## Flow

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

The same pair operation serves planning, optional exploration and review. Two fresh readers receive the same source independently. A difference over interpretation returns only the unresolved criterion to both seats. When evidence is missing the result stays open. No third vote. The engine checks actor labels and observed files. The host and operator must verify actual actor independence and the adequacy of proof.

Use `node .cloop/cloop.mjs --help` for payloads. For file-backed requests append `--source "path to task.md"` to init. Packets preserve the file contents separately from the initiating message. One check can cover several IDs with `run ID1,ID2 -- executable args...`. Print the evidence reviewers need. Successful council requests write one file per seat under cloop/packets/. Send the assigned file unchanged. The engine checks its digest at submission. This cannot attest to the worker reading it. Read the installed root card, follow status and inspect report after both answers. Keep prompts and run evidence private. The engine hashes working files except .git, node_modules and the root .cloop/ and cloop/ folders. It cannot see changes outside that scope. It runs only commands the root selects. Inspect them before execution.

## Lifecycle

Use the same installer with update, doctor or uninstall and --project . Preview with --dry-run. Finish prior work before upgrading. Preserve legacy cloop/ outside the target. The historical engine state is incompatible. The managed install lives in .cloop/. Keep local records out of commits. Never use the project folder as the installer checkout.

## Development

    node tools/release.mjs --check
    node tools/flow-diagram.mjs --check
    node cloop.mjs check
    node --test

Edit cards/root.md and edition model catalogs, then run node tools/release.mjs to regenerate policies. Use node tools/sync-builders.mjs --cheapgpt <checkout> to refresh builder metadata.
