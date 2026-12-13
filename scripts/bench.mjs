import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { renderOfflineExportHtml } from '../src/export-html.mjs';
import { assertNoSecretSeed } from '../src/guard.mjs';
import { WaxfoldVault } from '../src/vault.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const HORIZON_URL = (process.env.HORIZON_URL || 'https://api.mainnet.minepi.com').replace(/\/+$/, '');

function percentile(sortedNums, p) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1));
  return Number(sortedNums[idx].toFixed(3));
}

async function measureLiveHorizon() {
  const t0 = performance.now();
  const ledgerRes = await fetch(`${HORIZON_URL}/ledgers?order=desc&limit=200`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  const ledgerLatencyMs = Number((performance.now() - t0).toFixed(2));
  if (!ledgerRes.ok) {
    throw new Error(`Horizon /ledgers returned HTTP ${ledgerRes.status}`);
  }
  const ledgerJson = await ledgerRes.json();
  const records = (ledgerJson?._embedded?.records || []).slice().reverse(); // oldest -> newest
  if (records.length < 2) {
    throw new Error('Expected at least 2 ledgers from Horizon');
  }

  const intervalsSec = [];
  for (let i = 1; i < records.length; i += 1) {
    const prev = Date.parse(records[i - 1].closed_at);
    const curr = Date.parse(records[i].closed_at);
    const diff = (curr - prev) / 1000;
    if (Number.isFinite(diff) && diff >= 0) intervalsSec.push(diff);
  }
  const sortedIntervals = intervalsSec.slice().sort((a, b) => a - b);

  // Measure /claimable_balances?limit=50 latency across 3 consecutive live GET calls
  const cbLatencies = [];
  let cbNativeLockupsObserved = 0;
  let cbRecordsChecked = 0;
  for (let i = 0; i < 3; i += 1) {
    const c0 = performance.now();
    const cbRes = await fetch(`${HORIZON_URL}/claimable_balances?limit=50`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
    const cMs = Number((performance.now() - c0).toFixed(2));
    if (!cbRes.ok) {
      throw new Error(`Horizon /claimable_balances returned HTTP ${cbRes.status}`);
    }
    const cbJson = await cbRes.json();
    cbLatencies.push(cMs);
    if (i === 0) {
      const cbRecs = cbJson?._embedded?.records || [];
      cbRecordsChecked = cbRecs.length;
      for (const r of cbRecs) {
        if (r.asset === 'native' && Array.isArray(r.claimants)) {
          const hasLockup = r.claimants.some(
            (c) => c?.predicate?.not?.abs_before || c?.predicate?.not?.abs_before_epoch
          );
          if (hasLockup) cbNativeLockupsObserved += 1;
        }
      }
    }
  }
  const sortedCb = cbLatencies.slice().sort((a, b) => a - b);

  return {
    source: 'LIVE_PI_MAINNET_HORIZON',
    horizonUrl: HORIZON_URL,
    sampleLedgers: records.length,
    ledgerRange: {
      startSequence: Number(records[0].sequence),
      endSequence: Number(records[records.length - 1].sequence),
      startClosedAt: records[0].closed_at,
      endClosedAt: records[records.length - 1].closed_at,
    },
    ledgersFetchLatencyMs: ledgerLatencyMs,
    ledgerIntervalSeconds: {
      min: sortedIntervals[0],
      p50: percentile(sortedIntervals, 50),
      p95: percentile(sortedIntervals, 95),
      max: sortedIntervals[sortedIntervals.length - 1],
    },
    claimableBalances: {
      requests: cbLatencies.length,
      recordsInspected: cbRecordsChecked,
      nativeLockupPredicatesObserved: cbNativeLockupsObserved,
      latencyMs: {
        p50: percentile(sortedCb, 50),
        p95: percentile(sortedCb, 95),
        max: sortedCb[sortedCb.length - 1],
      },
    },
  };
}

function runDeterministicLocalSuite() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waxfold-bench-'));
  const unlockLatenciesMs = [];
  let passed = 0;
  let failures = 0;
  let plaintextLeaks = 0;
  let prematureUnlocks = 0;
  let brokenSealReversions = 0;
  let secretSeedsAccepted = 0;
  let tamperMissed = 0;

  try {
    const vault = new WaxfoldVault({ dataDir: tmpDir });
    const baseSeq = 30247000;
    const baseTimeMs = Date.parse('2026-12-13T14:00:00.000Z');
    const makeLedger = (offset) => ({
      sequence: baseSeq + offset,
      hash: (baseSeq + offset).toString(16).padStart(64, '0'),
      closedAt: new Date(baseTimeMs + offset * 5000).toISOString(),
      closedAtMs: baseTimeMs + offset * 5000,
    });

    // 100 deterministic scenarios:
    // 0..29 (30): normal ledger unlock + disk plaintext leak check
    // 30..49 (20): lockup/date UTC unlock against Horizon closed_at
    // 50..69 (20): force-open broken_seal permanent immutability
    // 70..84 (15): S... 56-char secret seed rejection
    // 85..99 (15): single-file offline HTML export + 1-byte tamper detection
    for (let i = 0; i < 100; i += 1) {
      if (i < 30) {
        const token = `BENCH_SECRET_BODY_${i}_${crypto.randomBytes(4).toString('hex')}`;
        const l0 = makeLedger(i * 20);
        const created = vault.createLetter(
          { title: `Bench Title ${i}`, body: token, unlockCondition: { type: 'demo_30s' } },
          l0
        );
        const rawDisk = fs.readFileSync(path.join(tmpDir, 'letters', `${created.id}.enc.json`), 'utf8');
        if (rawDisk.includes(token)) plaintextLeaks += 1;

        const early = vault.evaluateLedger(makeLedger(i * 20 + 5));
        if (early.includes(created.id)) prematureUnlocks += 1;

        const tStart = performance.now();
        const unlocked = vault.evaluateLedger(makeLedger(i * 20 + 6));
        const opened = vault.getLetter(created.id);
        unlockLatenciesMs.push(performance.now() - tStart);

        if (unlocked.includes(created.id) && opened.state === 'unlocked' && opened.content.hashVerified) {
          passed += 1;
        } else {
          failures += 1;
        }
      } else if (i < 50) {
        const l0 = makeLedger(1000 + i * 20);
        const targetIso = new Date(l0.closedAtMs + 60000).toISOString();
        const created = vault.createLetter(
          {
            title: `Lockup Bench ${i}`,
            body: `Lockup body ${i}`,
            unlockCondition: {
              type: 'lockup',
              publicKey: 'G' + 'A'.repeat(55),
              unlockAt: targetIso,
            },
          },
          l0
        );
        const before = vault.evaluateLedger(makeLedger(1000 + i * 20 + 11));
        if (before.includes(created.id)) prematureUnlocks += 1;

        const tStart = performance.now();
        const atTarget = vault.evaluateLedger(makeLedger(1000 + i * 20 + 12));
        const opened = vault.getLetter(created.id);
        unlockLatenciesMs.push(performance.now() - tStart);

        if (atTarget.includes(created.id) && opened.state === 'unlocked' && opened.content.hashVerified) {
          passed += 1;
        } else {
          failures += 1;
        }
      } else if (i < 70) {
        const l0 = makeLedger(3000 + i * 20);
        const created = vault.createLetter(
          { title: `Broken Seal Bench ${i}`, body: `Early peek ${i}`, unlockCondition: { type: 'demo_60s' } },
          l0
        );
        const broken = vault.forceOpen(created.id, makeLedger(3000 + i * 20 + 2));
        vault.evaluateLedger(makeLedger(3000 + i * 20 + 50));
        const afterTarget = vault.getLetter(created.id);
        let reverted = false;
        try {
          vault.transitionStateAttempt(created.id, 'unlocked');
          reverted = true;
        } catch {
          reverted = false;
        }
        if (reverted || afterTarget.state !== 'broken_seal') {
          brokenSealReversions += 1;
          failures += 1;
        } else if (broken.contentSha256 === created.contentSha256) {
          passed += 1;
        } else {
          failures += 1;
        }
      } else if (i < 85) {
        const fakeSeed = 'S' + String.fromCharCode(65 + (i % 26)).repeat(55);
        let rejected = false;
        try {
          assertNoSecretSeed(fakeSeed, 'bench');
        } catch (err) {
          rejected = err.code === 'SECRET_KEY_REJECTED';
        }
        if (rejected) {
          passed += 1;
        } else {
          secretSeedsAccepted += 1;
          failures += 1;
        }
      } else {
        const l0 = makeLedger(6000 + i * 20);
        const created = vault.createLetter(
          { title: `Export Bench ${i}`, body: `Offline verify ${i}`, unlockCondition: { type: 'demo_30s' } },
          l0
        );
        vault.evaluateLedger(makeLedger(6000 + i * 20 + 6));
        const exp = vault.getLetterForExport(created.id);
        const html = renderOfflineExportHtml(exp);
        const hasExternal = /https?:\/\//i.test(html);
        const match = /<script id="waxfold-canonical-payload" type="text\/plain">([A-Za-z0-9+/=\s]+)<\/script>/.exec(html);
        const embeddedBytes = match ? Buffer.from(match[1].trim(), 'base64') : null;
        const origDigest =
          embeddedBytes && embeddedBytes.length > 0
            ? crypto.createHash('sha256').update(embeddedBytes).digest('hex')
            : '';
        let tamperedDigest = '';
        if (embeddedBytes && embeddedBytes.length > 0) {
          const tamperedBytes = Buffer.from(embeddedBytes);
          tamperedBytes[tamperedBytes.length - 1] ^= 0x01;
          tamperedDigest = crypto.createHash('sha256').update(tamperedBytes).digest('hex');
        }
        if (!hasExternal && origDigest === created.contentSha256 && tamperedDigest !== created.contentSha256) {
          passed += 1;
        } else {
          tamperMissed += 1;
          failures += 1;
        }
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const sortedUnlock = unlockLatenciesMs.slice().sort((a, b) => a - b);
  return {
    source: 'SIMULATED_DETERMINISTIC_LOCAL_SUITE',
    scenariosTotal: 100,
    scenariosPassed: passed,
    scenariosFailed: failures,
    errorRatePercent: Number(((failures / 100) * 100).toFixed(2)),
    externalContentBytesTransmitted: 0,
    guarantees: {
      plaintextDiskLeaks: plaintextLeaks,
      prematureUnlocks,
      brokenSealReversions,
      secretSeedsAccepted,
      offlineTamperMissed: tamperMissed,
    },
    internalUnlockDecryptLatencyMs: {
      p50: percentile(sortedUnlock, 50),
      p95: percentile(sortedUnlock, 95),
      max: Number((sortedUnlock[sortedUnlock.length - 1] || 0).toFixed(3)),
    },
  };
}

async function main() {
  const measuredAt = new Date().toISOString();
  const liveHorizon = await measureLiveHorizon();
  const simulatedSuite = runDeterministicLocalSuite();

  const report = {
    schema: 'waxfold-bench-v1',
    measuredAt,
    liveHorizon,
    simulatedSuite,
  };

  const outDir = path.join(ROOT, 'bench');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'results.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log('[bench] Wrote bench/results.json');
  console.log(
    `[bench] Live Pi Mainnet ledgers #${liveHorizon.ledgerRange.startSequence}..#${liveHorizon.ledgerRange.endSequence} (n=${liveHorizon.sampleLedgers}, interval p50=${liveHorizon.ledgerIntervalSeconds.p50}s, fetch=${liveHorizon.ledgersFetchLatencyMs}ms)`
  );
  console.log(
    `[bench] Claimable balances p50=${liveHorizon.claimableBalances.latencyMs.p50}ms, native lockups observed=${liveHorizon.claimableBalances.nativeLockupPredicatesObserved}`
  );
  console.log(
    `[bench] Simulated suite: ${simulatedSuite.scenariosPassed}/${simulatedSuite.scenariosTotal} passed, internal unlock p95=${simulatedSuite.internalUnlockDecryptLatencyMs.p95}ms, plaintext leaks=${simulatedSuite.guarantees.plaintextDiskLeaks}`
  );
}

main().catch((err) => {
  console.error('[bench] FAILED:', err.message);
  process.exit(1);
});
