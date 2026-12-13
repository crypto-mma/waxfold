import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runHygieneLint } from './lint-hygiene.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseSimpleSubmissionPaths(yamlText) {
  const paths = [];
  const lines = yamlText.split(/\r?\n/);
  for (const line of lines) {
    const m = /^\s*path\s*:\s*(.+)$/.exec(line);
    if (m) paths.push(m[1].trim().replace(/^["']|["']$/g, ''));
  }
  return paths;
}

function main() {
  const isLocal = process.argv.includes('--local');
  const errors = [];

  // 1. Run lint-hygiene
  const hygieneViolations = runHygieneLint(ROOT);
  if (hygieneViolations.length > 0) {
    for (const v of hygieneViolations) errors.push(`hygiene: ${v}`);
  }

  // 2. Validate submission.yaml and required artifacts
  const subPath = path.join(ROOT, 'submission.yaml');
  if (!fs.existsSync(subPath)) {
    errors.push('submission.yaml is missing');
  } else {
    const subText = fs.readFileSync(subPath, 'utf8');
    if (!/^app_name:\s*Waxfold\s*$/m.test(subText)) {
      errors.push('submission.yaml: app_name must be Waxfold');
    }
    if (!/^port:\s*18450\s*$/m.test(subText)) {
      errors.push('submission.yaml: port must be 18450');
    }
    if (!isLocal && subText.includes('PENDING_JURY')) {
      errors.push('submission.yaml: external links still marked PENDING_JURY (use --local before publish)');
    }
    const reqPaths = parseSimpleSubmissionPaths(subText);
    for (const relPath of reqPaths) {
      const absPath = path.join(ROOT, relPath);
      if (!fs.existsSync(absPath)) {
        errors.push(`required artifact missing: ${relPath}`);
      }
    }
  }

  // 3. Validate bench/results.json consistency
  const benchPath = path.join(ROOT, 'bench', 'results.json');
  if (!fs.existsSync(benchPath)) {
    errors.push('bench/results.json is missing (run npm run bench)');
  } else {
    try {
      const bench = JSON.parse(fs.readFileSync(benchPath, 'utf8'));
      if (bench.schema !== 'waxfold-bench-v1') {
        errors.push('bench/results.json: unexpected schema');
      }
      if (!bench.liveHorizon || bench.liveHorizon.sampleLedgers < 200) {
        errors.push('bench/results.json: liveHorizon.sampleLedgers must be >= 200');
      }
      if (!bench.simulatedSuite || bench.simulatedSuite.scenariosTotal !== 100) {
        errors.push('bench/results.json: simulatedSuite.scenariosTotal must be 100');
      }
      if (bench.simulatedSuite?.scenariosFailed !== 0) {
        errors.push('bench/results.json: simulatedSuite has failed scenarios');
      }
      if (bench.simulatedSuite?.guarantees?.plaintextDiskLeaks !== 0) {
        errors.push('bench/results.json: plaintext disk leaks must be 0');
      }
      if (bench.simulatedSuite?.guarantees?.secretSeedsAccepted !== 0) {
        errors.push('bench/results.json: secretSeedsAccepted must be 0');
      }

      // Check README references real measured bench numbers (no hypothesis placeholder)
      const readmePath = path.join(ROOT, 'README.md');
      if (fs.existsSync(readmePath)) {
        const readme = fs.readFileSync(readmePath, 'utf8');
        if (/\(hypothesis\)|\(가설\)/i.test(readme)) {
          errors.push('README.md: contains unreplaced hypothesis label');
        }
        const startSeq = String(bench.liveHorizon?.ledgerRange?.startSequence || '');
        if (startSeq && !readme.includes(startSeq)) {
          errors.push(`README.md: does not cite measured live ledger range start (${startSeq}) from bench/results.json`);
        }
      }
    } catch (err) {
      errors.push(`bench/results.json parse error: ${err.message}`);
    }
  }

  // 4. Verify SoloHost package files exist and expose expected fields
  const configYamlPath = path.join(ROOT, 'solohost', 'config_options.yml');
  const composeYamlPath = path.join(ROOT, 'solohost', 'docker-compose.yml');
  if (fs.existsSync(configYamlPath) && fs.existsSync(composeYamlPath)) {
    const cfg = fs.readFileSync(configYamlPath, 'utf8');
    const compose = fs.readFileSync(composeYamlPath, 'utf8');
    for (const key of ['PORT', 'POLL_INTERVAL_SECONDS', 'DEFAULT_PUBLIC_KEY', 'PREVIEW_MODE', 'PUBLIC_PREVIEW_READONLY']) {
      if (!cfg.includes(`name: ${key}`)) {
        errors.push(`solohost/config_options.yml: missing field ${key}`);
      }
      if (!compose.includes(`\${${key}`)) {
        errors.push(`solohost/docker-compose.yml: env var ${key} not wired from config_options.yml`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[submit-check] FAILED (${errors.length} issue(s)):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`[submit-check] PASS (${isLocal ? 'local pre-publish mode' : 'publish mode'})`);
}

main();
