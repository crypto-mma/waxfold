import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertNoSecretSeed,
  assertValidPublicKey,
  containsSecretSeed,
  detectImageMimeFromBytes,
  isValidPublicKey,
  validatePhotoInput,
} from '../src/guard.mjs';

// Synthetic 56-char test keys (not real Mainnet accounts)
const VALID_G_KEY = 'G' + 'A'.repeat(55);
const SYNTHETIC_S_SEED = 'S' + 'B'.repeat(55);

// Minimal valid 1x1 PNG bytes
const MINI_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('rejects 56-character secret seed starting with S', () => {
  assert.equal(containsSecretSeed(SYNTHETIC_S_SEED), true);
  assert.equal(containsSecretSeed(`my secret is ${SYNTHETIC_S_SEED} please save`), true);
  assert.throws(
    () => assertNoSecretSeed(SYNTHETIC_S_SEED, 'publicKey'),
    (err) => err.statusCode === 400 && err.code === 'SECRET_KEY_REJECTED' && !err.message.includes(SYNTHETIC_S_SEED)
  );
  assert.throws(
    () => assertValidPublicKey(SYNTHETIC_S_SEED),
    (err) => err.statusCode === 400 && err.code === 'SECRET_KEY_REJECTED'
  );
});

test('accepts valid 56-character public key starting with G', () => {
  assert.equal(isValidPublicKey(VALID_G_KEY), true);
  assert.equal(assertValidPublicKey(`  ${VALID_G_KEY}  `), VALID_G_KEY);
  assert.equal(containsSecretSeed(VALID_G_KEY), false);
});

test('rejects malformed public keys', () => {
  assert.equal(isValidPublicKey('GSHORT'), false);
  assert.throws(
    () => assertValidPublicKey('not-a-key'),
    (err) => err.statusCode === 400 && err.code === 'INVALID_PUBLIC_KEY'
  );
});

test('validates photo magic bytes and enforces 2 MB limit', () => {
  const ok = validatePhotoInput({
    mimeType: 'image/png',
    dataBase64: MINI_PNG_B64,
    filename: 'keepsake.png',
  });
  assert.equal(ok.mimeType, 'image/png');
  assert.equal(ok.filename, 'keepsake.png');
  assert.ok(ok.sizeBytes > 0);

  // Spoofed text bytes claiming image/png
  assert.throws(
    () =>
      validatePhotoInput({
        mimeType: 'image/png',
        dataBase64: Buffer.from('not really a png file at all').toString('base64'),
      }),
    (err) => err.statusCode === 400 && err.code === 'INVALID_IMAGE_BYTES'
  );

  // Unsupported MIME
  assert.throws(
    () =>
      validatePhotoInput({
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg></svg>').toString('base64'),
      }),
    (err) => err.statusCode === 400 && err.code === 'UNSUPPORTED_IMAGE_TYPE'
  );

  // Oversized image (> 2 MB)
  const oversized = Buffer.alloc(2 * 1024 * 1024 + 16, 0);
  oversized[0] = 0x89;
  oversized[1] = 0x50;
  oversized[2] = 0x4e;
  oversized[3] = 0x47;
  oversized[4] = 0x0d;
  oversized[5] = 0x0a;
  oversized[6] = 0x1a;
  oversized[7] = 0x0a;
  assert.equal(detectImageMimeFromBytes(oversized), 'image/png');
  assert.throws(
    () =>
      validatePhotoInput({
        mimeType: 'image/png',
        dataBase64: oversized.toString('base64'),
      }),
    (err) => err.statusCode === 413 && err.code === 'PHOTO_TOO_LARGE'
  );
});
