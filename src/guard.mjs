const SECRET_SEED_EXACT_RE = /^S[A-Z2-7]{55}$/i;
const SECRET_SEED_EMBEDDED_RE = /(?:^|[^A-Z0-9])S[A-Z2-7]{55}(?:$|[^A-Z0-9])/i;
const SECRET_SEED_ANYWHERE_RE = /S[A-Z2-7]{55}/i;
const PUBLIC_KEY_RE = /^G[A-Z2-7]{55}$/;
const CLAIMABLE_BALANCE_ID_RE = /^[0-9a-f]{72}$/i;
const LOCKUP_AMOUNT_RE = /^\d+(?:\.\d{1,7})?$/;
const SAFE_FILENAME_RE = /^[\p{L}\p{N}_(][\p{L}\p{M}\p{N}._() -]{0,127}$/u;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const UNSAFE_FILENAME_CHAR_RE = /[<>"'`]/;

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_TITLE_CHARS = 140;
export const MAX_BODY_CHARS = 20000;
export const MAX_DROP_NOTE_CHARS = 2000;
export const MAX_FILENAME_CHARS = 128;

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function isSecretSeed(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  return SECRET_SEED_EXACT_RE.test(trimmed) || SECRET_SEED_EMBEDDED_RE.test(trimmed);
}

export function containsSecretSeed(value) {
  return isSecretSeed(value);
}

export function isValidPublicKey(value) {
  if (typeof value !== 'string') return false;
  return PUBLIC_KEY_RE.test(value.trim());
}

export function assertNoSecretSeed(value, fieldName = 'input') {
  if (containsSecretSeed(value)) {
    const err = new Error(
      `Secret keys starting with S (56 characters) are never accepted in ${fieldName}. Use only a public key starting with G.`
    );
    err.statusCode = 400;
    err.code = 'SECRET_KEY_REJECTED';
    throw err;
  }
}

export function assertValidPublicKey(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  assertNoSecretSeed(trimmed, 'publicKey');
  if (!isValidPublicKey(trimmed)) {
    const err = new Error('Public key must be a 56-character Pi Mainnet address starting with G.');
    err.statusCode = 400;
    err.code = 'INVALID_PUBLIC_KEY';
    throw err;
  }
  return trimmed;
}

export function assertValidClaimableBalanceId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    const err = new Error('Claimable balance ID must be a 72-character hexadecimal string.');
    err.statusCode = 400;
    err.code = 'INVALID_CLAIMABLE_BALANCE_ID';
    throw err;
  }
  const trimmed = value.trim();
  assertNoSecretSeed(trimmed, 'claimableBalanceId');
  if (SECRET_SEED_ANYWHERE_RE.test(trimmed)) {
    const err = new Error('Secret keys starting with S (56 characters) are never accepted in claimableBalanceId.');
    err.statusCode = 400;
    err.code = 'SECRET_KEY_REJECTED';
    throw err;
  }
  if (!CLAIMABLE_BALANCE_ID_RE.test(trimmed)) {
    const err = new Error('Claimable balance ID must be a 72-character hexadecimal Horizon ID.');
    err.statusCode = 400;
    err.code = 'INVALID_CLAIMABLE_BALANCE_ID';
    throw err;
  }
  return trimmed.toLowerCase();
}

export function assertValidLockupAmount(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' && typeof value !== 'number') {
    const err = new Error('Lockup amount must be a positive decimal string.');
    err.statusCode = 400;
    err.code = 'INVALID_LOCKUP_AMOUNT';
    throw err;
  }
  const trimmed = String(value).trim();
  assertNoSecretSeed(trimmed, 'lockupAmount');
  if (SECRET_SEED_ANYWHERE_RE.test(trimmed)) {
    const err = new Error('Secret keys starting with S (56 characters) are never accepted in lockupAmount.');
    err.statusCode = 400;
    err.code = 'SECRET_KEY_REJECTED';
    throw err;
  }
  if (!LOCKUP_AMOUNT_RE.test(trimmed) || !(Number(trimmed) > 0)) {
    const err = new Error('Lockup amount must be a positive decimal number with up to 7 decimal places.');
    err.statusCode = 400;
    err.code = 'INVALID_LOCKUP_AMOUNT';
    throw err;
  }
  return trimmed;
}

export function assertValidPhotoFilename(value) {
  if (value === undefined || value === null || value === '') return 'attachment';
  if (typeof value !== 'string') {
    const err = new Error('Photo filename must be a plain string.');
    err.statusCode = 400;
    err.code = 'INVALID_PHOTO_FILENAME';
    throw err;
  }
  assertNoSecretSeed(value, 'photo.filename');
  if (SECRET_SEED_ANYWHERE_RE.test(value)) {
    const err = new Error('Secret keys starting with S (56 characters) are never accepted in photo.filename.');
    err.statusCode = 400;
    err.code = 'SECRET_KEY_REJECTED';
    throw err;
  }
  if (
    value !== value.trim() ||
    value.length === 0 ||
    value.length > MAX_FILENAME_CHARS ||
    value.startsWith('.') ||
    value.endsWith('.') ||
    value.includes('/') ||
    value.includes('\\') ||
    value.includes('..') ||
    CONTROL_CHAR_RE.test(value) ||
    UNSAFE_FILENAME_CHAR_RE.test(value) ||
    !SAFE_FILENAME_RE.test(value)
  ) {
    const err = new Error('Photo filename must be a safe basename (max 128 chars, no path separators).');
    err.statusCode = 400;
    err.code = 'INVALID_PHOTO_FILENAME';
    throw err;
  }
  return value;
}

export function detectImageMimeFromBytes(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function validatePhotoInput(photo) {
  if (!photo) return null;
  if (typeof photo !== 'object') {
    const err = new Error('Invalid photo payload.');
    err.statusCode = 400;
    err.code = 'INVALID_PHOTO';
    throw err;
  }
  const validatedFilename = assertValidPhotoFilename(photo.filename);
  const declaredMime = String(photo.mimeType || '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIMES.has(declaredMime)) {
    const err = new Error('Only JPEG, PNG, WebP, or GIF images are allowed.');
    err.statusCode = 400;
    err.code = 'UNSUPPORTED_IMAGE_TYPE';
    throw err;
  }
  let rawBase64 = String(photo.dataBase64 || '').trim();
  const dataUrlPrefix = /^data:image\/[a-z0-9.+-]+;base64,/i;
  if (dataUrlPrefix.test(rawBase64)) {
    rawBase64 = rawBase64.replace(dataUrlPrefix, '');
  }
  if (!rawBase64) {
    const err = new Error('Photo data is empty.');
    err.statusCode = 400;
    err.code = 'EMPTY_PHOTO';
    throw err;
  }
  const bytes = Buffer.from(rawBase64, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) {
    const err = new Error(`Photo must be between 1 byte and ${MAX_PHOTO_BYTES / (1024 * 1024)} MB.`);
    err.statusCode = 413;
    err.code = 'PHOTO_TOO_LARGE';
    throw err;
  }
  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    const err = new Error('Uploaded file bytes do not match a supported image format.');
    err.statusCode = 400;
    err.code = 'INVALID_IMAGE_BYTES';
    throw err;
  }
  return {
    mimeType: detectedMime,
    dataBase64: bytes.toString('base64'),
    filename: validatedFilename,
    sizeBytes: bytes.length,
  };
}
