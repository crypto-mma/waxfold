import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PreviewSessionStore, WaxfoldVault } from '../src/vault.mjs';

const MINI_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeLedger(seq, isoTime) {
  return {
    sequence: seq,
    hash: seq.toString(16).padStart(64, '0'),
    closedAt: isoTime,
    closedAtMs: Date.parse(isoTime),
  };
}

test('encrypts letter title, body, and photo with AES-256-GCM and never writes plaintext to disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waxfold-vault-'));
  try {
    const vault = new WaxfoldVault({ dataDir: tmpDir });
    const keyPath = path.join(tmpDir, '.waxfold.key');
    assert.ok(fs.existsSync(keyPath));
    const stat = fs.statSync(keyPath);
    assert.equal(stat.mode & 0o777, 0o600);

    const secretTitle = 'TOP_SECRET_TITLE_TOKEN_98765';
    const secretBody = 'PRIVATE_FUTURE_NOTE_CONTENT_XYZ_424242';
    const l0 = makeLedger(30247100, '2026-12-13T14:00:00.000Z');

    const created = vault.createLetter(
      {
        title: secretTitle,
        body: secretBody,
        photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: 'secret.png' },
        unlockCondition: { type: 'demo_30s' },
      },
      l0
    );

    assert.equal(created.state, 'sealed');
    assert.equal(created.content, null);
    assert.equal(created.unlockCondition.targetLedger, 30247106);
    assert.ok(Buffer.byteLength(created.memoTag, 'utf8') <= 28);
    assert.equal(created.memoTag, `WF:${created.contentSha256.slice(0, 20)}`);

    // Read raw encrypted file from disk and assert ZERO plaintext leaks
    const encFile = path.join(tmpDir, 'letters', `${created.id}.enc.json`);
    const rawDisk = fs.readFileSync(encFile, 'utf8');
    assert.equal(rawDisk.includes(secretTitle), false);
    assert.equal(rawDisk.includes(secretBody), false);
    assert.equal(rawDisk.includes(MINI_PNG_B64), false);

    // Reload vault from disk and verify unlock by real Mainnet ledger
    const reloaded = new WaxfoldVault({ dataDir: tmpDir });
    const stillLocked = reloaded.evaluateLedger(makeLedger(30247105, '2026-12-13T14:00:25.000Z'));
    assert.equal(stillLocked.length, 0);
    assert.equal(reloaded.getLetter(created.id).state, 'sealed');
    assert.equal(reloaded.getLetter(created.id).content, null);

    const unlockedIds = reloaded.evaluateLedger(makeLedger(30247106, '2026-12-13T14:00:30.000Z'));
    assert.deepEqual(unlockedIds, [created.id]);

    const opened = reloaded.getLetter(created.id);
    assert.equal(opened.state, 'unlocked');
    assert.equal(opened.unlockedLedger, 30247106);
    assert.equal(opened.content.title, secretTitle);
    assert.equal(opened.content.body, secretBody);
    assert.equal(opened.content.photo.dataBase64, MINI_PNG_B64);
    assert.equal(opened.content.hashVerified, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('force-opening permanently transitions letter to broken_seal and never reverts', () => {
  const vault = new WaxfoldVault({ ephemeral: true });
  const l0 = makeLedger(30247200, '2026-12-13T14:10:00.000Z');
  const created = vault.createLetter(
    {
      title: 'Patience Test',
      body: 'Do not peek before ledger 30247212.',
      unlockCondition: { type: 'demo_60s' },
    },
    l0
  );

  const lEarly = makeLedger(30247202, '2026-12-13T14:10:10.000Z');
  const broken = vault.forceOpen(created.id, lEarly);
  assert.equal(broken.state, 'broken_seal');
  assert.equal(broken.brokenLedger, 30247202);
  assert.equal(broken.contentSha256, created.contentSha256);
  assert.equal(broken.content.body, 'Do not peek before ledger 30247212.');
  assert.equal(broken.content.hashVerified, true);

  // Even when target ledger passes later, broken_seal NEVER becomes unlocked
  const unlockedIds = vault.evaluateLedger(makeLedger(30247250, '2026-12-13T14:15:00.000Z'));
  assert.equal(unlockedIds.length, 0);
  const afterTarget = vault.getLetter(created.id);
  assert.equal(afterTarget.state, 'broken_seal');
  assert.equal(afterTarget.unlockedLedger, null);

  // Explicit state reversion is forbidden
  assert.throws(
    () => vault.transitionStateAttempt(created.id, 'sealed'),
    (err) => err.statusCode === 409 && err.code === 'IMMUTABLE_BROKEN_SEAL'
  );
  assert.throws(
    () => vault.transitionStateAttempt(created.id, 'unlocked'),
    (err) => err.statusCode === 409 && err.code === 'IMMUTABLE_BROKEN_SEAL'
  );
});

test('unlocks date and lockup letters against Horizon ledger closed_at', () => {
  const vault = new WaxfoldVault({ ephemeral: true });
  const l0 = makeLedger(30247300, '2026-12-13T15:00:00.000Z');
  const created = vault.createLetter(
    {
      title: 'Lockup Day',
      body: 'Congratulations on holding through the lockup.',
      unlockCondition: {
        type: 'lockup',
        publicKey: 'G' + 'D'.repeat(55),
        unlockAt: '2026-12-13T15:05:00.000Z',
        claimableBalanceId: '00000000' + 'a'.repeat(64),
      },
    },
    l0
  );
  assert.equal(vault.evaluateLedger(makeLedger(30247310, '2026-12-13T15:04:55.000Z')).length, 0);
  const unlocked = vault.evaluateLedger(makeLedger(30247311, '2026-12-13T15:05:00.000Z'));
  assert.deepEqual(unlocked, [created.id]);
});

test('PreviewSessionStore isolates concurrent sessions and seeds example envelope', () => {
  const store = new PreviewSessionStore();
  const l0 = makeLedger(30247400, '2026-12-13T16:00:00.000Z');

  const s1 = store.getOrCreate(null, l0);
  const s2 = store.getOrCreate(null, l0);
  assert.notEqual(s1.sessionId, s2.sessionId);
  assert.equal(s1.vault.listLetters().length, 1);
  assert.equal(s2.vault.listLetters().length, 1);

  s1.vault.createLetter(
    { title: 'Judge 1 Only', body: 'Isolated letter.', unlockCondition: { type: 'demo_30s' } },
    l0
  );
  assert.equal(s1.vault.listLetters().length, 2);
  assert.equal(s2.vault.listLetters().length, 1);
});
