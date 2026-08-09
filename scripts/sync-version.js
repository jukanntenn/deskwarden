// Synchronizes the root package.json version to:
//   - src-tauri/Cargo.toml
//   - src-tauri/tauri.conf.json
// Run via `pnpm version:sync` after `pnpm version patch|minor|major`.
// (spec 12 §3.5: three-way sync, fixing the DropVoice-era F22 gap where
// tauri.conf.json was missed.)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const packageJsonPath = path.join(root, 'package.json');
const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
const tauriConfPath = path.join(root, 'src-tauri', 'tauri.conf.json');

const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const version = packageJson.version;

if (!version) {
  console.error('No version found in package.json');
  process.exit(1);
}

// 1. Cargo.toml: replace the first `version = "..."` (the package version).
let cargoContent = fs.readFileSync(cargoPath, 'utf8');
const cargoVersionPattern = /^version = ".*"$/m;
if (!cargoVersionPattern.test(cargoContent)) {
  console.error('Could not find version field in Cargo.toml');
  process.exit(1);
}
cargoContent = cargoContent.replace(cargoVersionPattern, `version = "${version}"`);
fs.writeFileSync(cargoPath, cargoContent, 'utf8');

// 2. tauri.conf.json: replace the top-level `version` field.
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
tauriConf.version = version;
fs.writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 2) + '\n', 'utf8');

console.log(`Synced version ${version} to Cargo.toml + tauri.conf.json`);
