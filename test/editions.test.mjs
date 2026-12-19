// One repository, three editions: the root installer picks one, keeps the installed one, and refuses a silent switch.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";

import { DEFAULT_EDITION, EDITIONS, EDITION_ALIASES, installedEdition } from "../install.mjs";
import { cheapgptEditionOf, cheapgptMessage } from "../cheapgpt-guard.mjs";
import { buildVendor, CHEAPGPT_EDITIONS } from "../tools/sync-builders.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALL = path.join(ROOT, "install.mjs");
const project = () => { const d = mkdtempSync(path.join(os.tmpdir(), "cloop-ed-")); spawnSync("git", ["init", "-q"], { cwd: d }); return d; };
const cli = (dir, ...args) => spawnSync(process.execPath, [INSTALL, ...args, "--project", dir], { encoding: "utf8" });
const state = (dir) => JSON.parse(readFileSync(path.join(dir, ".cloop", "state.json"), "utf8"));
const FILE = { fusion: "CLAUDE.md", claude: "CLAUDE.md", codex: "AGENTS.md" };

test("every edition has its profiles, vendored builders and installer; exp is only an alias of fusion", () => {
  assert.deepEqual(Object.keys(EDITIONS), ["fusion", "claude", "codex"]);
  assert.deepEqual(EDITION_ALIASES, { exp: "fusion" });
  assert.equal(DEFAULT_EDITION, "fusion");
  assert.equal(existsSync(path.join(ROOT, "editions", "exp")), false);
  for (const [e, { installer }] of Object.entries(EDITIONS)) {
    const catalog = JSON.parse(readFileSync(path.join(ROOT, "editions", e, "profiles", "catalog.json"), "utf8"));
    assert.equal(catalog.edition, e);
    assert.equal(catalog.buildersSource.edition, e);
    const vendor = JSON.parse(readFileSync(path.join(ROOT, "editions", e, "vendor", "cheapgpt-builders.json"), "utf8"));
    assert.equal(vendor.edition, e);
    assert.deepEqual(vendor.source, catalog.buildersSource);
    assert.ok(existsSync(path.join(ROOT, "editions", installer, "install.mjs")));
    assert.ok(existsSync(path.join(ROOT, "editions", installer, "hooks", "cloop-turn.mjs")));
  }
});

test("install --edition picks one; update without it keeps the installed edition; the default is fusion", () => {
  for (const e of [null, "fusion", "claude", "codex"]) {
    const dir = project();
    try {
      const r = cli(dir, "install", "--profile", "town", ...(e ? ["--edition", e] : []));
      assert.equal(r.status, 0, r.stderr);
      const want = e || "fusion";
      assert.equal(installedEdition(dir), want);
      assert.equal(state(dir).edition, want);
      assert.equal(state(dir).migratedFrom, undefined);
      assert.equal(state(dir).instructionFile, FILE[want]);
      assert.equal(Boolean(state(dir).codexPermission), want === "fusion");
      const before = state(dir);
      const u = cli(dir, "update");
      assert.equal(u.status, 0, u.stderr);
      const after = state(dir);
      for (const k of ["installedAt", "updatedAt"]) { delete before[k]; delete after[k]; }
      assert.deepEqual(after, before, `${want}: update keeps the edition and its state`);
      assert.equal(cli(dir, "doctor").status, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("--edition exp still works: it installs fusion, says so, and is accepted on a fusion project", () => {
  const dir = project();
  try {
    const r = cli(dir, "install", "--profile", "town", "--edition", "exp");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /--edition exp is the former name of the fusion edition; using fusion/);
    assert.equal(state(dir).edition, "fusion");
    assert.equal(state(dir).migratedFrom, undefined);
    assert.equal(installedEdition(dir), "fusion");
    const u = cli(dir, "update", "--edition", "exp");
    assert.equal(u.status, 0, u.stderr);
    assert.equal(cli(dir, "update", "--edition", "fusion").status, 0);
    const refused = cli(dir, "update", "--edition", "claude");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /this project has the fusion edition installed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A 1.5.1 install has no edition field. Rebuild one from a current install the way 1.5.1 wrote it, with the owner's
// own settings and an active task record, then update in place.
function as151(dir) {
  const st = state(dir);
  delete st.edition;
  st.packageVersion = "1.5.1";
  writeFileSync(path.join(dir, ".cloop", "state.json"), JSON.stringify(st, null, 2) + "\n");
  const settingsFile = path.join(dir, ".claude", "settings.json");
  const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
  settings.permissions ??= {};
  (settings.permissions.allow ??= []).push("Bash(npm test:*)");
  settings.model = "owner-choice";
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + "\n");
  mkdirSync(path.join(dir, "cloop"), { recursive: true });
  const record = JSON.stringify({ task: "t-151", version: "1.5.1", state: "LOOP", goal: "kept" }) + "\n";
  writeFileSync(path.join(dir, "cloop", "state.json"), record);
  writeFileSync(path.join(dir, ".cloop", "report-sink.json"), "{\"command\":[\"node\",\"sink.mjs\"]}\n");
  return { record, settingsFile };
}

test("a 1.5.1 exp install updates in place to fusion, keeping profile, builders, settings and records", () => {
  const dir = project();
  try {
    assert.equal(cli(dir, "install", "--profile", "high", "--builders", "cheap", "--edition", "exp").status, 0);
    const { record, settingsFile } = as151(dir);
    assert.equal(installedEdition(dir), "fusion", "an exp state without an edition field reads as fusion");
    const u = cli(dir, "update");
    assert.equal(u.status, 0, u.stderr);
    assert.match(u.stdout, /Edition renamed: exp -> fusion/);
    const st = state(dir);
    assert.equal(st.edition, "fusion");
    assert.equal(st.packageVersion, "1.5.2");
    assert.equal(st.migratedFrom.edition, "exp");
    assert.equal(st.migratedFrom.packageVersion, "1.5.1");
    assert.equal(st.profile, "high");
    assert.equal(st.builders, "cheap");
    assert.equal(st.codexPermission, true);
    const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    assert.equal(settings.model, "owner-choice");
    for (const p of ["Bash(npm test:*)", "Bash(codex exec:*)"]) assert.ok(settings.permissions.allow.includes(p), p);
    assert.equal(readFileSync(path.join(dir, "cloop", "state.json"), "utf8"), record);
    assert.ok(existsSync(path.join(dir, ".cloop", "report-sink.json")));
    assert.equal(cli(dir, "doctor").status, 0);
    const again = cli(dir, "update");
    assert.equal(again.status, 0, again.stderr);
    assert.doesNotMatch(again.stdout, /Edition renamed/);
    assert.deepEqual(state(dir).migratedFrom, st.migratedFrom, "the move is recorded once");
    const engine = spawnSync(process.execPath, [path.join(dir, ".cloop", "cloop.mjs"), "status"], { cwd: dir, encoding: "utf8" });
    assert.notEqual(engine.status, 0, "the 1.5.2 engine refuses a task saved by 1.5.1");
    assert.match(engine.stderr + engine.stdout, /Archive legacy cloop\/ outside the project/);
    assert.equal(cli(dir, "uninstall").status, 0);
    assert.ok(JSON.parse(readFileSync(settingsFile, "utf8")).permissions.allow.includes("Bash(npm test:*)"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a 1.5.1 claude install updates to claude with no migration recorded", () => {
  const dir = project();
  try {
    assert.equal(cli(dir, "install", "--profile", "town", "--edition", "claude").status, 0);
    as151(dir);
    assert.equal(installedEdition(dir), "claude");
    const u = cli(dir, "update");
    assert.equal(u.status, 0, u.stderr);
    assert.doesNotMatch(u.stdout, /Edition renamed/);
    assert.equal(state(dir).edition, "claude");
    assert.equal(state(dir).migratedFrom, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a switch of edition is refused with the two commands that make it; an unknown edition is refused", () => {
  const dir = project();
  try {
    assert.equal(cli(dir, "install", "--profile", "town", "--edition", "claude").status, 0);
    const r = cli(dir, "update", "--edition", "codex");
    assert.equal(r.status, 1);
    assert.match(r.stderr, /this project has the claude edition installed; to change it, run uninstall first, then install --edition codex/);
    assert.equal(state(dir).instructionFile, "CLAUDE.md");
    const bad = cli(dir, "install", "--profile", "town", "--edition", "main");
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /unknown edition 'main'; the editions are fusion, claude, codex \(exp is accepted as the former name of fusion\)/);
    assert.equal(cli(dir, "uninstall").status, 0);
    assert.equal(cli(dir, "install", "--profile", "town", "--edition", "codex").status, 0);
    assert.equal(installedEdition(dir), "codex");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fusion is recognised when the codex exec permission predated cLoop (so it was not recorded)", () => {
  const dir = project();
  try {
    mkdirSync(path.join(dir, ".claude"));
    writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({ permissions: { allow: ["Bash(codex exec:*)"] } }));
    assert.equal(cli(dir, "install", "--profile", "high").status, 0);
    assert.equal(state(dir).codexPermission, false);
    const st = state(dir);
    delete st.edition; // as 1.5.1 wrote it: only the council tells fusion from claude
    writeFileSync(path.join(dir, ".cloop", "state.json"), JSON.stringify(st));
    assert.equal(installedEdition(dir), "fusion");
    assert.equal(cli(dir, "update").status, 0);
    assert.equal(state(dir).edition, "fusion");
    assert.match(readFileSync(path.join(dir, "CLAUDE.md"), "utf8"), /gpt-6\.1-sol max/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("help names the editions and the exp alias", () => {
  const r = spawnSync(process.execPath, [INSTALL, "--help"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /fusion edition/);
  assert.match(r.stdout, /^ {2}fusion {3}Claude Code root and Member A/m);
  assert.match(r.stdout, /^ {2}exp {6}former name of fusion/m);
  const codex = spawnSync(process.execPath, [INSTALL, "--help", "--edition", "codex"], { encoding: "utf8" });
  assert.match(codex.stdout, /^ {2}terra /m, "the Codex help lists every catalog profile");
});

test("cheapGPT's editions carry the same names: the guard reads them and sync-builders accepts only them", () => {
  assert.equal(cheapgptEditionOf({ instructionFile: "AGENTS.md" }), "codex");
  assert.equal(cheapgptEditionOf({ instructionFile: "CLAUDE.md", codexPermission: true }), "fusion");
  assert.equal(cheapgptEditionOf({ instructionFile: "CLAUDE.md", codexPermission: false }), "claude");
  assert.equal(cheapgptEditionOf({ edition: "fusion", migratedFrom: "exp", instructionFile: "CLAUDE.md" }), "fusion");
  assert.equal(cheapgptEditionOf({ edition: "exp", instructionFile: "CLAUDE.md" }), "fusion");
  const fusionInstall = cheapgptMessage({ found: [".cheapgpt/state.json"], state: { edition: "fusion", profile: "cheap" } }, "fusion");
  assert.match(fusionInstall, /from its fusion edition/);
  assert.match(fusionInstall, /rerun this command with --builders cheap/);
  assert.match(cheapgptMessage({ found: ["x"], state: { edition: "claude", profile: "cheap" } }, "fusion"), /this fusion edition takes them from cheapGPT fusion/);
  assert.match(cheapgptMessage({ found: ["x"], state: { edition: "claude", profile: "cheap" } }, "exp"), /this fusion edition takes them from cheapGPT fusion/);
  const roles = (edition) => ({ package: "cheapGPT", schemaVersion: 1, version: "1.10.4", edition, profiles: Object.fromEntries(["cheap", "cheap-100"].map((p) => [p, [{ builder: "dynamic", model: "m", effort: "high" }, { builder: "mechanical", model: "n", effort: "max" }]])) });
  const sha = "22efe47a9d05eb6c1a99892257bc04d4b43899c3";
  const v = buildVendor(roles("codex"), "codex", sha);
  assert.deepEqual(v.source, { package: "cheapGPT", version: "1.10.4", edition: "codex", commit: sha });
  const old = spawnSync(process.execPath, ["--input-type=module", "-e", `import { buildVendor } from ${JSON.stringify(pathToFileURL(path.join(ROOT, "tools", "sync-builders.mjs")).href)}; buildVendor(${JSON.stringify(roles("main"))}, "codex", "${sha}");`], { encoding: "utf8" });
  assert.equal(old.status, 1);
  assert.match(old.stderr, /cLoop codex takes builders from cheapGPT codex, but this roles file is from main/);
});

test("sync-builders maps cLoop fusion to cheapGPT fusion (exp before 1.11.1) and reads whichever the checkout has", () => {
  const roles = (edition, version) => ({ package: "cheapGPT", schemaVersion: 1, version, edition, profiles: Object.fromEntries(["cheap", "cheap-100"].map((p) => [p, [{ builder: "dynamic", model: "m", effort: "high" }, { builder: "mechanical", model: "n", effort: "max" }]])) });
  const sha = "9398f01a9d05eb6c1a99892257bc04d4b43899c3";
  const fusion = buildVendor(roles("fusion", "1.11.1"), "fusion", sha);
  assert.equal(fusion.edition, "fusion");
  assert.deepEqual(fusion.source, { package: "cheapGPT", version: "1.11.1", edition: "fusion", commit: sha });
  assert.equal(buildVendor(roles("exp", "1.11.0"), "fusion", sha).source.edition, "exp");
  const wrong = spawnSync(process.execPath, ["--input-type=module", "-e", `import { buildVendor } from ${JSON.stringify(pathToFileURL(path.join(ROOT, "tools", "sync-builders.mjs")).href)}; buildVendor(${JSON.stringify(roles("claude", "1.11.1"))}, "fusion", "${sha}");`], { encoding: "utf8" });
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /cLoop fusion takes builders from cheapGPT fusion \(formerly exp\), but this roles file is from claude/);
  assert.deepEqual(CHEAPGPT_EDITIONS, { fusion: ["fusion", "exp"], claude: ["claude"], codex: ["codex"] });
});

test("the generated profiles and catalogs match the root card, the model catalogs and the vendored builders", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools", "release.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const edition of ["fusion", "claude", "codex"]) {
    const town = readFileSync(path.join(ROOT, "editions", edition, "profiles", "town.md"), "utf8");
    assert.match(town, /## REPORTING[\s\S]*issue draft[\s\S]*\.cloop\/report-sink\.json[\s\S]*END_REPORTING/);
  }
});
