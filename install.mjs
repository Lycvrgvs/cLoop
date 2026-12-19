#!/usr/bin/env node
// cLoop installer: one repository, three editions. `--edition <name>` picks one. Without it, a project that
// already has cLoop keeps its installed edition, and a new project gets fusion (what this command always installed).
//   node install.mjs install --project . --profile town [--builders cheap|cheap-100] [--edition fusion|claude|codex]
// Each edition's profiles are in editions/<edition>/profiles/; its installer and hook in editions/<installer>/.
// Fusion was called exp before 1.5.2: --edition exp still works and means fusion, an exp project is a fusion one, and
// update moves an exp install to fusion in place.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const EDITIONS = {
  fusion: { installer: "claude", harness: "Claude Code root and Member A; Member B and builders through the Codex CLI" },
  claude: { installer: "claude", harness: "Claude Code: root and every role in Claude Code" },
  codex: { installer: "codex", harness: "Codex: root and every role in Codex" },
};
export const EDITION_ALIASES = { exp: "fusion" }; // former names, accepted on the command line and in old install state
export const DEFAULT_EDITION = "fusion";

export const canonicalEdition = (name) => EDITION_ALIASES[name] || name;

const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };

// The edition a project has: state.edition from 1.5.2. An older state has no such field, so it is read from the
// install itself: Codex writes AGENTS.md. Of the two Claude Code editions only fusion (exp) records the permission for
// `codex exec`; when that permission predated cLoop it is not recorded, so the installed council (fusion's includes a
// Codex model) tells them apart.
export function installedEdition(projectRoot) {
  const file = path.join(projectRoot, ".cloop", "state.json");
  if (!existsSync(file)) return null;
  const state = readJson(file);
  if (!state) return null;
  if (state.edition && EDITIONS[canonicalEdition(state.edition)]) return canonicalEdition(state.edition);
  if (state.instructionFile === "AGENTS.md") return "codex";
  if (state.codexPermission) return "fusion";
  const fusion = readJson(path.join(HERE, "editions", "fusion", "profiles", "catalog.json"));
  return fusion?.profiles?.[state.profile]?.council === state.council ? "fusion" : "claude";
}

// Splits --edition out of argv and settles the edition: the one asked for, else the installed one, else the default.
export function chooseEdition(argv) {
  const rest = [];
  const notices = [];
  let asked = null, project = process.cwd();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--edition") { asked = argv[i + 1] ?? ""; i += 1; continue; }
    if (token.startsWith("--edition=")) { asked = token.slice(10); continue; }
    if (token === "--project" && argv[i + 1]) project = path.resolve(argv[i + 1]);
    else if (token.startsWith("--project=")) project = path.resolve(token.slice(10));
    rest.push(token);
  }
  if (asked !== null && EDITION_ALIASES[asked]) {
    notices.push(`--edition ${asked} is the former name of the ${EDITION_ALIASES[asked]} edition; using ${EDITION_ALIASES[asked]}`);
    asked = EDITION_ALIASES[asked];
  }
  if (asked !== null && !EDITIONS[asked]) throw new Error(`unknown edition '${asked}'; the editions are ${Object.keys(EDITIONS).join(", ")} (exp is accepted as the former name of fusion)`);
  const installed = installedEdition(project);
  if (asked && installed && asked !== installed) {
    throw new Error(`this project has the ${installed} edition installed; to change it, run uninstall first, then install --edition ${asked}`);
  }
  return { edition: asked || installed || DEFAULT_EDITION, argv: rest, notices };
}

export function editionsHelp() {
  return `Editions (--edition; without it an installed project keeps its edition and a new one gets ${DEFAULT_EDITION}):
${Object.entries(EDITIONS).map(([id, e]) => `  ${id.padEnd(8)} ${e.harness}`).join("\n")}
  exp      former name of fusion (before 1.5.2); still accepted and installed as fusion;
           update moves an exp install to fusion in place

`;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try { return import.meta.url === pathToFileURL(path.resolve(entry)).href; } catch { return false; }
}

if (isDirectRun()) {
  let picked;
  try { picked = chooseEdition(process.argv); } catch (err) {
    process.stderr.write(`cloop: ${err.message}\n`);
    process.exit(1);
  }
  const { edition, argv, notices } = picked;
  for (const notice of notices) process.stderr.write(`cloop: ${notice}\n`);
  const installer = await import(pathToFileURL(path.join(HERE, "editions", EDITIONS[edition].installer, "install.mjs")).href);
  await installer.cli(argv, { sourceRoot: path.join(HERE, "editions", edition), edition, editionsHelp: editionsHelp() });
}
