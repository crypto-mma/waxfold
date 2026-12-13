import assert from 'node:assert/strict';
import test from 'node:test';
import { createWaxfoldApp } from '../src/server.mjs';

const VALID_G_KEY = 'G' + 'E'.repeat(55);
const SYNTHETIC_S_SEED = 'S' + 'F'.repeat(55);
const MINI_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeMockFetch(sequenceRef) {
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
                closed_at: new Date(Date.parse('2026-12-13T18:00:00.000Z') + (seq - 30248000) * 5000).toISOString(),
                successful_transaction_count: 5,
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
          _embedded: {
            records: [
              {
                id: '00000000' + 'b'.repeat(64),
                asset: 'native',
                amount: '42.0000000',
                sponsor: VALID_G_KEY,
                claimants: [
                  {
                    destination: VALID_G_KEY,
                    predicate: { not: { abs_before: '2027-06-01T00:00:00Z' } },
                  },
                ],
              },
            ],
          },
        }),
      };
    }
    if (url.includes('/transactions')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          _embedded: {
            records: [
              {
                successful: true,
                ledger: sequenceRef.current + 1,
                hash: 'b'.repeat(64),
                created_at: '2026-12-13T18:00:05.000Z',
                memo_type: 'text',
                memo: sequenceRef.anchorMemo || '',
              },
            ],
          },
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

test('SoloHost default mode (PUBLIC_PREVIEW_READONLY=false) omits frame-ancestors and X-Frame-Options', async () => {
  const seqRef = { current: 30248000, anchorMemo: '' };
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

    // Check /healthz and CSP regression guard
    const healthRes = await fetch(`${baseUrl}/healthz`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('content-security-policy'), null);
    assert.equal(healthRes.headers.get('x-frame-options'), null);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.latestLedger, 30248000);

    // Reject S... secret seed on /api/lockups and /api/letters
    const badLockup = await fetch(`${baseUrl}/api/lockups?publicKey=${SYNTHETIC_S_SEED}`);
    assert.equal(badLockup.status, 400);
    const badLockupJson = await badLockup.json();
    assert.equal(badLockupJson.code, 'SECRET_KEY_REJECTED');

    const badLetter = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Seed leak attempt',
        body: `Here is ${SYNTHETIC_S_SEED}`,
        unlockCondition: { type: 'demo_30s' },
      }),
    });
    assert.equal(badLetter.status, 400);

    // Valid lockup lookup
    const goodLockup = await fetch(`${baseUrl}/api/lockups?publicKey=${VALID_G_KEY}`);
    assert.equal(goodLockup.status, 200);
    const lockupData = await goodLockup.json();
    assert.equal(lockupData.lockups.length, 1);

    // Create & seal letter
    const createRes = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Mainnet Capsule',
        body: 'Hello from ledger 30248000.',
        unlockCondition: { type: 'demo_30s' },
      }),
    });
    assert.equal(createRes.status, 201);
    const { letter } = await createRes.json();
    assert.equal(letter.state, 'sealed');
    assert.equal(letter.unlockCondition.targetLedger, 30248006);

    // Verify optional anchor memo
    seqRef.anchorMemo = letter.memoTag;
    const anchorRes = await fetch(`${baseUrl}/api/letters/${letter.id}/verify-anchor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey: VALID_G_KEY }),
    });
    assert.equal(anchorRes.status, 200);
    const anchorJson = await anchorRes.json();
    assert.equal(anchorJson.anchor.found, true);
    assert.equal(anchorJson.letter.anchor.anchoredLedger, 30248001);

    // Advance ledger to unlock automatically
    seqRef.current = 30248006;
    await app.clock.pollOnce();

    const getRes = await fetch(`${baseUrl}/api/letters/${letter.id}`);
    const { letter: opened } = await getRes.json();
    assert.equal(opened.state, 'unlocked');
    assert.equal(opened.content.body, 'Hello from ledger 30248000.');

    // Export standalone offline HTML
    const expRes = await fetch(`${baseUrl}/api/letters/${letter.id}/export`);
    assert.equal(expRes.status, 200);
    const expHtml = await expRes.text();
    assert.ok(expHtml.includes('Hello from ledger 30248000.'));
    assert.equal(/https?:\/\//i.test(expHtml), false);

    // Mobile Remote /drop JSON upload + polling + delete
    const dropRes = await fetch(`${baseUrl}/api/drop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        note: 'Photo from my phone',
        photo: { mimeType: 'image/png', dataBase64: MINI_PNG_B64, filename: 'phone.png' },
      }),
    });
    assert.equal(dropRes.status, 201);
    const { drop } = await dropRes.json();
    assert.equal(drop.note, 'Photo from my phone');

    const dropsListRes = await fetch(`${baseUrl}/api/drops`);
    const dropsList = await dropsListRes.json();
    assert.equal(dropsList.drops.length, 1);

    const delDropRes = await fetch(`${baseUrl}/api/drops/${drop.id}`, { method: 'DELETE' });
    assert.equal(delDropRes.status, 200);

    // Multipart /drop plain HTTP upload
    const pngBytes = Buffer.from(MINI_PNG_B64, 'base64');
    const boundary = '----WaxfoldTestBoundary7MA4YWxkTrZu0gW';
    const mpBody = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="note"\r\n\r\nMultipart note\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="mp.png"\r\nContent-Type: image/png\r\n\r\n`
      ),
      pngBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const mpRes = await fetch(`${baseUrl}/api/drop`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: mpBody,
    });
    assert.equal(mpRes.status, 201);
    const mpJson = await mpRes.json();
    assert.equal(mpJson.drop.note, 'Multipart note');
    assert.equal(mpJson.drop.photo.mimeType, 'image/png');

    // Force-open early -> permanent broken_seal
    const sealedRes2 = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Tear Test',
        body: 'Opening this early leaves a permanent mark.',
        unlockCondition: { type: 'demo_60s' },
      }),
    });
    const { letter: l2 } = await sealedRes2.json();
    const noConfirm = await fetch(`${baseUrl}/api/letters/${l2.id}/force-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: false }),
    });
    assert.equal(noConfirm.status, 400);

    const tornRes = await fetch(`${baseUrl}/api/letters/${l2.id}/force-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    });
    assert.equal(tornRes.status, 200);
    const tornJson = await tornRes.json();
    assert.equal(tornJson.letter.state, 'broken_seal');
    assert.equal(tornJson.letter.content.body, 'Opening this early leaves a permanent mark.');

    // Serve UI pages and local fonts with 0 CSP frame-ancestors
    for (const assetPath of [
      '/',
      '/drop',
      '/styles.css',
      '/app.js',
      '/favicon.svg',
      '/fonts/source-serif-4-latin-wght-normal.woff2',
      '/fonts/source-serif-4-latin-wght-italic.woff2',
    ]) {
      const r = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(r.status, 200, `Expected 200 for ${assetPath}`);
      assert.equal(r.headers.get('content-security-policy'), null);
      assert.equal(r.headers.get('x-frame-options'), null);
    }
  } finally {
    await app.close();
  }
});

test('Public Preview Readonly mode (PUBLIC_PREVIEW_READONLY=true) sets frame-ancestors self and isolates sessions', async () => {
  const seqRef = { current: 30249000, anchorMemo: '' };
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

    // Judge A loads state -> gets wf_preview_sid cookie + CSP frame-ancestors 'self' + 1 seeded example letter
    const resA = await fetch(`${baseUrl}/api/state`);
    assert.equal(resA.status, 200);
    const csp = resA.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("frame-ancestors 'self'"));
    const cookieA = resA.headers.get('set-cookie');
    assert.ok(cookieA && cookieA.includes('wf_preview_sid='));
    const sidA = cookieA.split(';')[0];
    const stateA = await resA.json();
    assert.equal(stateA.letters.length, 1);
    assert.equal(stateA.letters[0].isExample, true);

    // Judge A seals a new letter
    const postA = await fetch(`${baseUrl}/api/letters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: sidA },
      body: JSON.stringify({
        title: 'Judge A Private',
        body: 'Only Judge A sees this.',
        unlockCondition: { type: 'demo_30s' },
      }),
    });
    assert.equal(postA.status, 201);

    // Judge B (no cookie) must NOT see Judge A's letter
    const resB = await fetch(`${baseUrl}/api/state`);
    const stateB = await resB.json();
    assert.equal(stateB.letters.length, 1);
    assert.notEqual(stateB.letters[0].id, (await postA.json()).letter.id);
  } finally {
    await app.close();
  }
});
