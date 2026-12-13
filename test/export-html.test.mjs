import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { renderOfflineExportHtml } from '../src/export-html.mjs';
import { WaxfoldVault } from '../src/vault.mjs';

function makeLedger(seq, isoTime) {
  return {
    sequence: seq,
    hash: seq.toString(16).padStart(64, '0'),
    closedAt: isoTime,
    closedAtMs: Date.parse(isoTime),
  };
}

test('single-file offline HTML export has zero external URLs and self-verifies SHA-256', () => {
  const vault = new WaxfoldVault({ ephemeral: true });
  const l0 = makeLedger(30247500, '2026-12-13T17:00:00.000Z');
  const created = vault.createLetter(
    {
      title: 'Offline Archive Letter',
      body: 'Zero network requests needed to verify this letter.',
      unlockCondition: { type: 'demo_30s' },
    },
    l0
  );

  // 1. Sealed receipt export must NOT leak plaintext
  const sealedExport = vault.getLetterForExport(created.id);
  const sealedHtml = renderOfflineExportHtml(sealedExport);
  assert.equal(sealedHtml.includes('Zero network requests needed'), false);
  assert.equal(/https?:\/\//i.test(sealedHtml), false);

  // 2. Unlocked export includes body + matching SHA-256 + 0 external URLs + tamper button
  vault.evaluateLedger(makeLedger(30247506, '2026-12-13T17:00:30.000Z'));
  const unlockedExport = vault.getLetterForExport(created.id);
  const unlockedHtml = renderOfflineExportHtml(unlockedExport);

  assert.equal(/https?:\/\//i.test(unlockedHtml), false);
  assert.ok(unlockedHtml.includes('Offline Archive Letter'));
  assert.ok(unlockedHtml.includes('Zero network requests needed to verify this letter.'));
  assert.ok(unlockedHtml.includes('crypto.subtle.digest'));
  assert.ok(/simulate 1-byte tamper/i.test(unlockedHtml));
  assert.ok(unlockedHtml.includes('data:font/woff2;base64,'));

  // Extract embedded canonical Base64 payload and verify raw UTF-8 bytes digest matches contentSha256
  const match = /<script id="waxfold-canonical-payload" type="text\/plain">([A-Za-z0-9+/=\s]+)<\/script>/.exec(
    unlockedHtml
  );
  assert.ok(match);
  const embeddedBytes = Buffer.from(match[1].trim(), 'base64');
  const digest = crypto.createHash('sha256').update(embeddedBytes).digest('hex');
  assert.equal(digest, created.contentSha256);

  // 1-byte tamper must mismatch
  const tamperedBytes = Buffer.from(embeddedBytes);
  tamperedBytes[tamperedBytes.length - 1] ^= 0x01;
  const tamperedDigest = crypto.createHash('sha256').update(tamperedBytes).digest('hex');
  assert.notEqual(tamperedDigest, created.contentSha256);
});
