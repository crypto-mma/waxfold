import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderOfflineExportHtml } from '../src/export-html.mjs';
import { extractClaimableLockups } from '../src/horizon.mjs';
import { createWaxfoldApp } from '../src/server.mjs';
import { WaxfoldVault } from '../src/vault.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const VALID_G_KEY = 'G' + 'D'.repeat(55);
const SYNTHETIC_S_SEED = 'S' + 'M'.repeat(55);
const VALID_CB_ID = '00000000' + 'c'.repeat(64);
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

function makeMockFetch(sequenceRef, lockupRecords = []) {
  return async (url) => {
    if (url.includes('/ledgers')) {
      const seq = sequenceRef.current;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          _embedded: {
            records: [
              {
                sequence: seq,
                hash: seq.toString(16).padStart(64, '0'),
                closed_at: sequenceRef.closedAt || '2026-12-13T18:00:00.000Z',
                successful_transaction_count: 4,
              },
            ],
          },
        }),
      };
    }
    if (url.includes('/claimable_balances')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          _embedded: { records: lockupRecords },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

function walkFilesText(dir) {
  let combined = '';
  if (!fs.existsSync(dir)) return combined;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      combined += walkFilesText(full);
    } else if (entry.isFile()) {
      combined += fs.readFileSync(full, 'utf8');
    }
  }
  return combined;
}

// Regression 1: Offline HTML export with &, <, >, and XSS </script> payload
test('regression 1: offline HTML export Base64 payload verifies exact SHA-256 on &, <, > and prevents </script> breakout', () => {
  const vault = new WaxfoldVault({ ephemeral: true });
  const l0 = makeLedger(30250000, '2026-12-13T18:00:00.000Z');
  const lUnlock = makeLedger(30250006, '2026-12-13T18:00:30.000Z');

  const cases = [
    {
      title: 'Mom & Dad <test>',
      body: 'Dear Mom & Dad, buy coffee & cake. <test>',
    },
    {
      title: '</script><svg onload=alert(1)>',
      body: '</script><img src=x onerror=alert(1)>',
    },
  ];

  for (const sample of cases) {
    const created = vault.createLetter(
      {
        title: sample.title,
        body: sample.body,
        unlockCondition: { type: 'demo_30s' },
      },
      l0
    );
    vault.evaluateLedger(lUnlock);
    const exp = vault.getLetterForExport(created.id);
    const html = renderOfflineExportHtml(exp);

    const match = /<script id="waxfold-canonical-payload" type="text\/plain">([A-Za-z0-9+/=\s]+)<\/script>/.exec(html);
    assert.ok(match, 'Expected Base64 text/plain payload script tag');
    const b64Text = match[1].trim();
    assert.equal(b64Text.includes('</script>'), false);
    assert.equal(b64Text.includes('<img'), false);
    assert.equal(/^[A-Za-z0-9+/=]+$/.test(b64Text), true);

    const rawBytes = Buffer.from(b64Text, 'base64');
    const computed = crypto.createHash('sha256').update(rawBytes).digest('hex');
    assert.equal(computed, created.contentSha256);

    const parsed = JSON.parse(rawBytes.toString('utf8'));
    assert.equal(parsed.body, sample.body);
    assert.equal(parsed.title, sample.title);

    // Ensure no unescaped XSS tag exists anywhere in rendered HTML
    assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
    assert.equal(html.includes('<svg onload=alert(1)>'), false);
    assert.equal(/https?:\/\//i.test(html), false);
  }
});

// Regression 2: Mixed past + future lockup predicates (incl. abs_before_epoch) + server PAST_LOCKUP_DATE rejection
test('regression 2: filters expired lockups, supports abs_before_epoch, and rejects PAST_LOCKUP_DATE with HTTP 400', async () => {
  const nowIso = '2026-12-13T18:00:00.000Z';
  const nowMs = Date.parse(nowIso);
  const pastEpochSec = Math.floor(Date.parse('2025-06-01T00:00:00.000Z') / 1000);
  const futureEpochSec = Math.floor(Date.parse('2027-08-15T12:00:00.000Z') / 1000);

  const records = [
    {
      id: '00000000' + '1'.repeat(64),
      asset: 'native',
      amount: '50.0000000',
      sponsor: VALID_G_KEY,
      claimants: [
        { destination: VALID_G_KEY, predicate: { not: { abs_before: '2026-01-01T00:00:00Z' } } },
      ],
    },
    {
      id: '00000000' + '2'.repeat(64),
      asset: 'native',
      amount: '75.0000000',
      sponsor: VALID_G_KEY,
      claimants: [
        { destination: VALID_G_KEY, predicate: { not: { abs_before_epoch: String(pastEpochSec) } } },
      ],
    },
    {
      id: '00000000' + '3'.repeat(64),
      asset: 'native',
      amount: '120.5000000',
      sponsor: VALID_G_KEY,
      claimants: [
        { destination: VALID_G_KEY, predicate: { not: { abs_before_epoch: String(futureEpochSec) } } },
      ],
    },
  ];

  const extracted = extractClaimableLockups(records, VALID_G_KEY, nowMs);
  assert.equal(extracted.length, 3);
  const futureOnly = extracted.filter((l) => !l.isPast && Date.parse(l.unlockAt) > nowMs);
  assert.equal(futureOnly.length, 1);
  assert.equal(futureOnly[0].id, '00000000' + '3'.repeat(64));
  assert.equal(futureOnly[0].unlockAt, '2027-08-15T12:00:00.000Z');

  // Verify server rejects past lockup date with HTTP 400 PAST_LOCKUP_DATE
  const seqRef = { current: 30250100, closedAt: nowIso };
  const app = createWaxfoldApp({
    config: {
      port: 0,
      publicHostPort: 18450,
      host: '127.0.0.1',
      dataDir: './data',
      pollIntervalSeconds: 5,
      defaultPublicKey: '',
      previewMode: true,
      publicPreviewReadonly: false,
      horizonUrl: 'https://api.mainnet.minepi.com',
    },
    fetchImpl: makeMockFetch(seqRef, records),
    autoStartClock: false,
    ephemeralVault: true,
  });

  const addr = await app.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await app.clock.pollOnce();

    const pastRes = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Expired Lockup',
        body: 'Should be rejected.',
        unlockCondition: {
          type: 'lockup',
          publicKey: VALID_G_KEY,
          unlockAt: '2026-01-01T00:00:00.000Z',
          claimableBalanceId: VALID_CB_ID,
          lockupAmount: '50.0000000',
        },
      }),
    });
    assert.equal(pastRes.status, 400);
    const pastJson = await pastRes.json();
    assert.equal(pastJson.code, 'PAST_LOCKUP_DATE');

    // Equal to latest ledger closedAt is also rejected
    const equalRes = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Boundary Lockup',
        body: 'Exact current ledger time should also fail.',
        unlockCondition: {
          type: 'lockup',
          publicKey: VALID_G_KEY,
          unlockAt: nowIso,
          claimableBalanceId: VALID_CB_ID,
          lockupAmount: '50.0000000',
        },
      }),
    });
    assert.equal(equalRes.status, 400);
    assert.equal((await equalRes.json()).code, 'PAST_LOCKUP_DATE');

    // Future lockup succeeds
    const futureRes = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Future Lockup',
        body: 'Valid future lockup.',
        unlockCondition: {
          type: 'lockup',
          publicKey: VALID_G_KEY,
          unlockAt: '2027-08-15T12:00:00.000Z',
          claimableBalanceId: VALID_CB_ID,
          lockupAmount: '120.5000000',
        },
      }),
    });
    assert.equal(futureRes.status, 201);
  } finally {
    await app.close();
  }
});

// Regression 3: Seed-guard and strict format validation on claimableBalanceId, lockupAmount, photo.filename (0 bytes leaked to disk)
test('regression 3: rejects secret seeds and invalid formats in claimableBalanceId, lockupAmount, and photo.filename with 0 disk leaks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waxfold-reg3-'));
  const seqRef = { current: 30250200, closedAt: '2026-12-13T18:00:00.000Z' };
  const app = createWaxfoldApp({
    config: {
      port: 0,
      publicHostPort: 18450,
      host: '127.0.0.1',
      dataDir: tmpDir,
      pollIntervalSeconds: 5,
      defaultPublicKey: '',
      previewMode: true,
      publicPreviewReadonly: false,
      horizonUrl: 'https://api.mainnet.minepi.com',
    },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: false,
  });

  const addr = await app.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await app.clock.pollOnce();

    const badPayloads = [
      // S... seed in claimableBalanceId
      {
        url: '/api/letters',
        body: {
          title: 'Seed CB',
          body: 'hello',
          unlockCondition: {
            type: 'lockup',
            publicKey: VALID_G_KEY,
            unlockAt: '2027-08-15T12:00:00.000Z',
            claimableBalanceId: SYNTHETIC_S_SEED,
            lockupAmount: '10.0',
          },
        },
        expectedCode: 'SECRET_KEY_REJECTED',
      },
      // Non-72-hex invalid claimableBalanceId
      {
        url: '/api/letters',
        body: {
          title: 'Bad CB',
          body: 'hello',
          unlockCondition: {
            type: 'lockup',
            publicKey: VALID_G_KEY,
            unlockAt: '2027-08-15T12:00:00.000Z',
            claimableBalanceId: 'not-72-hex-id',
            lockupAmount: '10.0',
          },
        },
        expectedCode: 'INVALID_CLAIMABLE_BALANCE_ID',
      },
      // S... seed in lockupAmount
      {
        url: '/api/letters',
        body: {
          title: 'Seed Amount',
          body: 'hello',
          unlockCondition: {
            type: 'lockup',
            publicKey: VALID_G_KEY,
            unlockAt: '2027-08-15T12:00:00.000Z',
            claimableBalanceId: VALID_CB_ID,
            lockupAmount: SYNTHETIC_S_SEED,
          },
        },
        expectedCode: 'SECRET_KEY_REJECTED',
      },
      // Invalid non-positive or malformed lockupAmount
      {
        url: '/api/letters',
        body: {
          title: 'Bad Amount',
          body: 'hello',
          unlockCondition: {
            type: 'lockup',
            publicKey: VALID_G_KEY,
            unlockAt: '2027-08-15T12:00:00.000Z',
            claimableBalanceId: VALID_CB_ID,
            lockupAmount: '-5.00',
          },
        },
        expectedCode: 'INVALID_LOCKUP_AMOUNT',
      },
      // S... seed in photo.filename on /api/letters
      {
        url: '/api/letters',
        body: {
          title: 'Seed Filename Letter',
          body: 'hello',
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: `photo_${SYNTHETIC_S_SEED}.png` },
          unlockCondition: { type: 'demo_30s' },
        },
        expectedCode: 'SECRET_KEY_REJECTED',
      },
      // Path traversal in photo.filename on /api/letters
      {
        url: '/api/letters',
        body: {
          title: 'Traversal Filename',
          body: 'hello',
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: '../evil.png' },
          unlockCondition: { type: 'demo_30s' },
        },
        expectedCode: 'INVALID_PHOTO_FILENAME',
      },
      // S... seed in photo.filename on /api/drop
      {
        url: '/api/drop',
        body: {
          note: 'from phone',
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: `${SYNTHETIC_S_SEED}.png` },
        },
        expectedCode: 'SECRET_KEY_REJECTED',
      },
      // Path traversal in photo.filename on /api/drop
      {
        url: '/api/drop',
        body: {
          note: 'from phone',
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: 'dir/sub.png' },
        },
        expectedCode: 'INVALID_PHOTO_FILENAME',
      },
    ];

    for (const tc of badPayloads) {
      const res = await fetch(`${baseUrl}${tc.url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tc.body),
      });
      assert.equal(res.status, 400, `Expected 400 for ${tc.expectedCode}`);
      const json = await res.json();
      assert.equal(json.code, tc.expectedCode);
      assert.equal(JSON.stringify(json).includes(SYNTHETIC_S_SEED), false);
    }

    // Verify 0 letter/drop files written and 0 bytes of synthetic seed on disk
    const lettersFiles = fs.readdirSync(path.join(tmpDir, 'letters'));
    const dropsFiles = fs.readdirSync(path.join(tmpDir, 'drops'));
    assert.equal(lettersFiles.length, 0);
    assert.equal(dropsFiles.length, 0);
    const allDisk = walkFilesText(tmpDir);
    assert.equal(allDisk.includes(SYNTHETIC_S_SEED), false);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Regression 4: PUBLIC_PREVIEW_READONLY=true per-session 10-letter cap + /api/drop & /api/drops HTTP 403
test('regression 4: PUBLIC_PREVIEW_READONLY=true caps preview session at 10 letters and blocks /api/drop writes with 403', async () => {
  const seqRef = { current: 30250300, closedAt: '2026-12-13T18:00:00.000Z' };
  const app = createWaxfoldApp({
    config: {
      port: 0,
      publicHostPort: 18450,
      host: '127.0.0.1',
      dataDir: './data',
      pollIntervalSeconds: 5,
      defaultPublicKey: '',
      previewMode: true,
      publicPreviewReadonly: true,
      horizonUrl: 'https://api.mainnet.minepi.com',
    },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: true,
  });

  const addr = await app.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await app.clock.pollOnce();

    // Establish preview session (seeds 1 example letter)
    const initRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(initRes.status, 200);
    const sidCookie = initRes.headers.get('set-cookie').split(';')[0];
    const initState = await initRes.json();
    assert.equal(initState.letters.length, 1);

    // Create 9 more letters -> total 10 letters in session (all 201)
    for (let i = 2; i <= 10; i += 1) {
      const r = await fetch(`${baseUrl}/api/letters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: sidCookie },
        body: JSON.stringify({
          title: `Letter ${i}`,
          body: `Body ${i}`,
          unlockCondition: { type: 'demo_30s' },
        }),
      });
      assert.equal(r.status, 201, `Expected 201 for letter #${i}`);
    }

    // 11th letter in the session must be rejected with 429 PREVIEW_SESSION_LIMIT
    const r11 = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sidCookie },
      body: JSON.stringify({
        title: 'Letter 11',
        body: 'Should exceed cap',
        unlockCondition: { type: 'demo_30s' },
      }),
    });
    assert.equal(r11.status, 429);
    const j11 = await r11.json();
    assert.equal(j11.code, 'PREVIEW_SESSION_LIMIT');

    // /api/drop POST and /api/drops DELETE must return 403 PUBLIC_PREVIEW_READONLY
    const postDrop = await fetch(`${baseUrl}/api/drop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sidCookie },
      body: JSON.stringify({ note: 'blocked drop' }),
    });
    assert.equal(postDrop.status, 403);
    assert.equal((await postDrop.json()).code, 'PUBLIC_PREVIEW_READONLY');

    const delDrops = await fetch(`${baseUrl}/api/drops`, {
      method: 'DELETE',
      headers: { Cookie: sidCookie },
    });
    assert.equal(delDrops.status, 403);
    assert.equal((await delDrops.json()).code, 'PUBLIC_PREVIEW_READONLY');

    const delSingleDrop = await fetch(`${baseUrl}/api/drops/drp_123456`, {
      method: 'DELETE',
      headers: { Cookie: sidCookie },
    });
    assert.equal(delSingleDrop.status, 403);
    assert.equal((await delSingleDrop.json()).code, 'PUBLIC_PREVIEW_READONLY');
  } finally {
    await app.close();
  }
});

// Regression 5: Malformed wf_preview_sid cookie + >4MB request body returns clean HTTP 413 JSON
test('regression 5: malformed wf_preview_sid cookie does not 500 and >4MB body returns clean HTTP 413 JSON', async () => {
  const seqRef = { current: 30250400, closedAt: '2026-12-13T18:00:00.000Z' };
  const app = createWaxfoldApp({
    config: {
      port: 0,
      publicHostPort: 18450,
      host: '127.0.0.1',
      dataDir: './data',
      pollIntervalSeconds: 5,
      defaultPublicKey: '',
      previewMode: true,
      publicPreviewReadonly: true,
      horizonUrl: 'https://api.mainnet.minepi.com',
    },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: true,
  });

  const addr = await app.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await app.clock.pollOnce();

    // Malformed percent-encoded cookie must NOT return 500
    const badCookieRes = await fetch(`${baseUrl}/api/state`, {
      headers: { Cookie: 'wf_preview_sid=%E0%A4%A' },
    });
    assert.equal(badCookieRes.status, 200);
    const setCookie = badCookieRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('wf_preview_sid='));
    const body = await badCookieRes.json();
    assert.ok(Array.isArray(body.letters));

    // >4MB payload must return HTTP 413 JSON cleanly without UND_ERR_SOCKET
    const oversizedPayload = JSON.stringify({
      title: 'Oversized',
      body: 'A'.repeat(4 * 1024 * 1024 + 65536),
      unlockCondition: { type: 'demo_30s' },
    });
    const bigRes = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversizedPayload,
    });
    assert.equal(bigRes.status, 413);
    const bigJson = await bigRes.json();
    assert.equal(bigJson.code, 'PAYLOAD_TOO_LARGE');
  } finally {
    await app.close();
  }
});

// Regression 6: SoloHost default omits frame-ancestors & X-Frame-Options; PUBLIC_PREVIEW_READONLY=true includes frame-ancestors 'self'
test('regression 6: CSP frame-ancestors guard matches SoloHost default vs PUBLIC_PREVIEW_READONLY=true', async () => {
  const seqRef = { current: 30250500, closedAt: '2026-12-13T18:00:00.000Z' };
  const baseConfig = {
    port: 0,
    publicHostPort: 18450,
    host: '127.0.0.1',
    dataDir: './data',
    pollIntervalSeconds: 5,
    defaultPublicKey: '',
    previewMode: true,
    horizonUrl: 'https://api.mainnet.minepi.com',
  };

  const soloApp = createWaxfoldApp({
    config: { ...baseConfig, publicPreviewReadonly: false },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: true,
  });
  const previewApp = createWaxfoldApp({
    config: { ...baseConfig, publicPreviewReadonly: true },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: true,
  });

  const soloAddr = await soloApp.listen();
  const prevAddr = await previewApp.listen();
  try {
    const soloRes = await fetch(`http://127.0.0.1:${soloAddr.port}/`);
    assert.equal(soloRes.status, 200);
    assert.equal(soloRes.headers.get('content-security-policy'), null);
    assert.equal(soloRes.headers.get('x-frame-options'), null);

    const prevRes = await fetch(`http://127.0.0.1:${prevAddr.port}/`);
    assert.equal(prevRes.status, 200);
    const csp = prevRes.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("frame-ancestors 'self'"));
  } finally {
    await soloApp.close();
    await previewApp.close();
  }
});

// Regression 7: Static preview build check (no href="/", no href="/drop", proper spacing around middot)
test('regression 7: preview/index.html has no root-relative / or /drop links and fixes · Use 12 ledgers spacing', () => {
  const previewPath = path.join(ROOT, 'preview', 'index.html');
  assert.ok(fs.existsSync(previewPath), 'preview/index.html must exist');
  const html = fs.readFileSync(previewPath, 'utf8');

  assert.equal(html.includes('href="/"'), false, 'preview/index.html must not contain href="/"');
  assert.equal(html.includes('href="/drop"'), false, 'preview/index.html must not contain href="/drop"');
  assert.ok(html.includes('<a class="mark" href="#" id="wordmarkLink">'));
  assert.equal(html.includes('&middot;</span><button type="button" id="actReset">Use 12 ledgers</button>'), false);
  assert.equal(html.includes('·Use 12 ledgers'), false);
  assert.ok(
    html.includes('&middot;</span> <button type="button" id="actReset">Use 12 ledgers</button>'),
    'Expected spaced separator before Use 12 ledgers button'
  );
  // Also verify abs_before_epoch support and future-only filtering exist in preview bundle
  assert.ok(html.includes('abs_before_epoch'));
  assert.ok(html.includes('unlockMs > cutoffMs'));
});

// Regression 8: Everyday Unicode/parentheses photo filenames accepted; S... seed & traversal still rejected
test('regression 8: accepts IMG (1).jpg and Unicode filenames on /api/letters and /api/drop while rejecting seeds and traversal', async () => {
  const seqRef = { current: 30250600, closedAt: '2026-12-13T18:00:00.000Z' };
  const app = createWaxfoldApp({
    config: {
      port: 0,
      publicHostPort: 18450,
      host: '127.0.0.1',
      dataDir: './data',
      pollIntervalSeconds: 5,
      defaultPublicKey: '',
      previewMode: true,
      publicPreviewReadonly: false,
      horizonUrl: 'https://api.mainnet.minepi.com',
    },
    fetchImpl: makeMockFetch(seqRef),
    autoStartClock: false,
    ephemeralVault: true,
  });

  const addr = await app.listen();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await app.clock.pollOnce();

    const validFilenames = ['IMG (1).jpg', '사진.jpg', '2026-12-13 (Final).png'];
    for (const filename of validFilenames) {
      const letterRes = await fetch(`${baseUrl}/api/letters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Photo ${filename}`,
          body: 'Everyday filename keepsake.',
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename },
          unlockCondition: { type: 'demo_30s' },
        }),
      });
      assert.equal(letterRes.status, 201, `Expected 201 for /api/letters with filename ${filename}`);
      const letterJson = await letterRes.json();
      assert.equal(letterJson.letter.hasPhoto, true);

      const dropRes = await fetch(`${baseUrl}/api/drop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          note: `Drop ${filename}`,
          photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename },
        }),
      });
      assert.equal(dropRes.status, 201, `Expected 201 for /api/drop with filename ${filename}`);
      const dropJson = await dropRes.json();
      assert.equal(dropJson.drop.photo.filename, filename);
    }

    // Verify GET /api/drops returns 200 with preserved filenames
    const listDropsRes = await fetch(`${baseUrl}/api/drops`);
    assert.equal(listDropsRes.status, 200);
    const listDropsJson = await listDropsRes.json();
    const returnedNames = new Set(listDropsJson.drops.map((d) => d.photo?.filename));
    for (const filename of validFilenames) {
      assert.equal(returnedNames.has(filename), true);
    }

    // Reject 56-char S... seed and ../etc/passwd (and malformed names) with HTTP 400
    const rejectedCases = [
      { filename: `${SYNTHETIC_S_SEED}.jpg`, expectedCode: 'SECRET_KEY_REJECTED' },
      { filename: `IMG (${SYNTHETIC_S_SEED}).jpg`, expectedCode: 'SECRET_KEY_REJECTED' },
      { filename: '../etc/passwd', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: '.hidden.jpg', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: 'trailing.', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: ' leading.jpg', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: 'bad<tag>.jpg', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: 'ctrl\u0000.jpg', expectedCode: 'INVALID_PHOTO_FILENAME' },
      { filename: `${'a'.repeat(129)}.jpg`, expectedCode: 'INVALID_PHOTO_FILENAME' },
    ];

    for (const tc of rejectedCases) {
      for (const endpoint of ['/api/letters', '/api/drop']) {
        const payload =
          endpoint === '/api/letters'
            ? {
                title: 'Rejected Filename',
                body: 'Should fail',
                photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: tc.filename },
                unlockCondition: { type: 'demo_30s' },
              }
            : {
                note: 'Should fail',
                photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: tc.filename },
              };
        const res = await fetch(`${baseUrl}${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        assert.equal(res.status, 400, `Expected 400 on ${endpoint} for ${tc.filename}`);
        const json = await res.json();
        assert.equal(json.code, tc.expectedCode);
      }
    }
  } finally {
    await app.close();
  }
});
