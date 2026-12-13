import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_BODY_CHARS,
  MAX_DROP_NOTE_CHARS,
  MAX_TITLE_CHARS,
  assertNoSecretSeed,
  assertValidClaimableBalanceId,
  assertValidLockupAmount,
  assertValidPhotoFilename,
  assertValidPublicKey,
  validatePhotoInput,
} from './guard.mjs';

const MASTER_KEY_FILENAME = '.waxfold.key';
const LETTERS_DIRNAME = 'letters';
const DROPS_DIRNAME = 'drops';
const MAX_PENDING_DROPS = 10;

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return (
    '{' +
    keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(',') +
    '}'
  );
}

export function buildLetterAad({ id, sealedLedger, unlockCondition }) {
  const target =
    unlockCondition.targetLedger != null
      ? `L:${unlockCondition.targetLedger}`
      : `T:${unlockCondition.unlockAt || ''}`;
  return `waxfold:v1|${id}|${sealedLedger}|${unlockCondition.type}|${target}`;
}

export function buildCanonicalPayload({
  id,
  sealedLedger,
  sealedLedgerHash,
  sealedAt,
  unlockCondition,
  title,
  body,
  photo,
}) {
  const photoBytes = photo ? Buffer.from(photo.dataBase64, 'base64') : null;
  return {
    schema: 'waxfold-letter-v1',
    id,
    sealedLedger,
    sealedLedgerHash,
    sealedAt,
    unlockCondition: {
      type: unlockCondition.type,
      targetLedger: unlockCondition.targetLedger ?? null,
      unlockAt: unlockCondition.unlockAt ?? null,
      publicKey: unlockCondition.publicKey ?? null,
      claimableBalanceId: unlockCondition.claimableBalanceId ?? null,
    },
    title,
    body,
    photoSha256: photoBytes ? sha256Hex(photoBytes) : null,
    photoMimeType: photo ? photo.mimeType : null,
    photoSizeBytes: photoBytes ? photoBytes.length : 0,
  };
}

export function makeMemoTag(contentSha256) {
  // 3 + 20 = 23 ASCII bytes, strictly <= 28-byte Stellar/Pi text memo limit
  return `WF:${String(contentSha256).slice(0, 20)}`;
}

function encryptJson(masterKey, plaintextObj, aadString) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, iv);
  cipher.setAAD(Buffer.from(aadString, 'utf8'));
  const plaintextBuf = Buffer.from(JSON.stringify(plaintextObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    aad: aadString,
  };
}

function decryptJson(masterKey, encBox, expectedAad) {
  if (!encBox || encBox.alg !== 'aes-256-gcm') {
    throw new Error('Unsupported encryption envelope.');
  }
  const aad = expectedAad ?? encBox.aad;
  const iv = Buffer.from(encBox.iv, 'base64');
  const authTag = Buffer.from(encBox.authTag, 'base64');
  const ciphertext = Buffer.from(encBox.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

function atomicWriteJson(filePath, data) {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export class WaxfoldVault {
  constructor({ dataDir = null, ephemeral = false, maxLetters = null } = {}) {
    this.ephemeral = Boolean(ephemeral);
    this.maxLetters = Number.isInteger(maxLetters) && maxLetters > 0 ? maxLetters : null;
    this.dataDir = this.ephemeral ? null : path.resolve(dataDir || './data');
    this.lettersDir = this.ephemeral ? null : path.join(this.dataDir, LETTERS_DIRNAME);
    this.dropsDir = this.ephemeral ? null : path.join(this.dataDir, DROPS_DIRNAME);

    this._records = new Map();
    this._drops = new Map();
    this._masterKey = null;

    this._init();
  }

  _init() {
    if (this.ephemeral) {
      this._masterKey = crypto.randomBytes(32);
      return;
    }

    fs.mkdirSync(this.lettersDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.dropsDir, { recursive: true, mode: 0o700 });

    const keyPath = path.join(this.dataDir, MASTER_KEY_FILENAME);
    if (fs.existsSync(keyPath)) {
      const raw = fs.readFileSync(keyPath, 'utf8').trim();
      const keyBuf = Buffer.from(raw, 'hex');
      if (keyBuf.length !== 32) {
        throw new Error('Corrupted installation key file.');
      }
      this._masterKey = keyBuf;
      try {
        fs.chmodSync(keyPath, 0o600);
      } catch {
        // Ignore chmod errors on platforms where it is unsupported
      }
    } else {
      this._masterKey = crypto.randomBytes(32);
      fs.writeFileSync(keyPath, this._masterKey.toString('hex') + '\n', { mode: 0o600 });
      try {
        fs.chmodSync(keyPath, 0o600);
      } catch {
        // Ignore chmod errors on platforms where it is unsupported
      }
    }

    this._loadFromDisk();
  }

  _loadFromDisk() {
    if (this.ephemeral) return;
    if (fs.existsSync(this.lettersDir)) {
      const files = fs.readdirSync(this.lettersDir).filter((f) => f.endsWith('.enc.json'));
      for (const file of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(this.lettersDir, file), 'utf8'));
          if (parsed && parsed.id && parsed.encrypted) {
            this._records.set(parsed.id, parsed);
          }
        } catch {
          // Skip unreadable or corrupted partial files
        }
      }
    }
    if (fs.existsSync(this.dropsDir)) {
      const files = fs.readdirSync(this.dropsDir).filter((f) => f.endsWith('.enc.json'));
      for (const file of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(path.join(this.dropsDir, file), 'utf8'));
          if (parsed && parsed.id && parsed.encrypted) {
            this._drops.set(parsed.id, parsed);
          }
        } catch {
          // Skip unreadable drop files
        }
      }
    }
  }

  _saveLetter(record) {
    this._records.set(record.id, record);
    if (!this.ephemeral) {
      const filePath = path.join(this.lettersDir, `${record.id}.enc.json`);
      atomicWriteJson(filePath, record);
    }
  }

  _deleteLetterFile(id) {
    if (!this.ephemeral) {
      const filePath = path.join(this.lettersDir, `${id}.enc.json`);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
  }

  _saveDrop(record) {
    this._drops.set(record.id, record);
    if (!this.ephemeral) {
      const filePath = path.join(this.dropsDir, `${record.id}.enc.json`);
      atomicWriteJson(filePath, record);
    }
  }

  _deleteDropFile(id) {
    if (!this.ephemeral) {
      const filePath = path.join(this.dropsDir, `${id}.enc.json`);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
  }

  _normalizeUnlockCondition(input, latestLedger) {
    const type = String(input?.type || 'demo_60s').trim();
    if (type === 'demo_60s') {
      return {
        type: 'demo_60s',
        label: '60s live Mainnet countdown (12 ledgers)',
        targetLedger: latestLedger.sequence + 12,
        unlockAt: null,
        publicKey: null,
        claimableBalanceId: null,
        lockupAmount: null,
      };
    }
    if (type === 'demo_30s') {
      return {
        type: 'demo_30s',
        label: '30s live Mainnet countdown (6 ledgers)',
        targetLedger: latestLedger.sequence + 6,
        unlockAt: null,
        publicKey: null,
        claimableBalanceId: null,
        lockupAmount: null,
      };
    }
    if (type === 'ledger') {
      const targetLedger = Number.parseInt(String(input.targetLedger), 10);
      if (!Number.isInteger(targetLedger) || targetLedger <= latestLedger.sequence) {
        const err = new Error(`Target ledger must be greater than current Mainnet ledger #${latestLedger.sequence}.`);
        err.statusCode = 400;
        err.code = 'INVALID_TARGET_LEDGER';
        throw err;
      }
      if (targetLedger > latestLedger.sequence + 100000000) {
        const err = new Error('Target ledger is unreasonably far in the future.');
        err.statusCode = 400;
        err.code = 'INVALID_TARGET_LEDGER';
        throw err;
      }
      return {
        type: 'ledger',
        label: `Pi Mainnet Ledger #${targetLedger}`,
        targetLedger,
        unlockAt: null,
        publicKey: null,
        claimableBalanceId: null,
        lockupAmount: null,
      };
    }
    if (type === 'date') {
      const rawDate = String(input.unlockAt || '').trim();
      const ms = Date.parse(rawDate);
      if (!Number.isFinite(ms)) {
        const err = new Error('Unlock date must be a valid UTC date/time.');
        err.statusCode = 400;
        err.code = 'INVALID_UNLOCK_DATE';
        throw err;
      }
      if (ms <= latestLedger.closedAtMs) {
        const err = new Error('Unlock date must be later than the latest Pi Mainnet ledger close time.');
        err.statusCode = 400;
        err.code = 'PAST_UNLOCK_DATE';
        throw err;
      }
      const iso = new Date(ms).toISOString();
      return {
        type: 'date',
        label: `UTC ${iso.slice(0, 16).replace('T', ' ')}Z`,
        targetLedger: null,
        unlockAt: iso,
        publicKey: null,
        claimableBalanceId: null,
        lockupAmount: null,
      };
    }
    if (type === 'lockup') {
      const validKey = assertValidPublicKey(input.publicKey);
      const rawDate = String(input.unlockAt || '').trim();
      const ms = Date.parse(rawDate);
      if (!Number.isFinite(ms)) {
        const err = new Error('Lockup unlock timestamp is required and must be a valid ISO date.');
        err.statusCode = 400;
        err.code = 'INVALID_LOCKUP_DATE';
        throw err;
      }
      if (ms <= latestLedger.closedAtMs) {
        const err = new Error('Lockup unlock timestamp must be later than the latest Pi Mainnet ledger close time.');
        err.statusCode = 400;
        err.code = 'PAST_LOCKUP_DATE';
        throw err;
      }
      const iso = new Date(ms).toISOString();
      const claimableBalanceId = assertValidClaimableBalanceId(input.claimableBalanceId);
      const lockupAmount = assertValidLockupAmount(input.lockupAmount);
      return {
        type: 'lockup',
        label: `Pi Lockup Release (${iso.slice(0, 10)})`,
        targetLedger: null,
        unlockAt: iso,
        publicKey: validKey,
        claimableBalanceId,
        lockupAmount,
      };
    }
    const err = new Error(`Unsupported unlock condition type: ${type}`);
    err.statusCode = 400;
    err.code = 'INVALID_UNLOCK_TYPE';
    throw err;
  }

  createLetter({ title = '', body = '', photo = null, unlockCondition, isExample = false }, latestLedger) {
    if (!latestLedger || !Number.isInteger(latestLedger.sequence) || !latestLedger.hash) {
      const err = new Error(
        'Cannot seal a letter while Pi Mainnet Horizon is unreachable and no real ledger has been observed yet.'
      );
      err.statusCode = 503;
      err.code = 'MAINNET_CLOCK_UNAVAILABLE';
      throw err;
    }

    if (this.maxLetters != null && this._records.size >= this.maxLetters) {
      const err = new Error(`Preview session limit reached (maximum ${this.maxLetters} letters per session).`);
      err.statusCode = 429;
      err.code = 'PREVIEW_SESSION_LIMIT';
      throw err;
    }

    const cleanTitle = String(title ?? '').trim();
    const cleanBody = String(body ?? '').trim();

    assertNoSecretSeed(cleanTitle, 'title');
    assertNoSecretSeed(cleanBody, 'body');
    if (unlockCondition?.publicKey) {
      assertNoSecretSeed(String(unlockCondition.publicKey), 'publicKey');
    }
    if (unlockCondition?.claimableBalanceId !== undefined && unlockCondition?.claimableBalanceId !== null && unlockCondition?.claimableBalanceId !== '') {
      assertValidClaimableBalanceId(unlockCondition.claimableBalanceId);
    }
    if (unlockCondition?.lockupAmount !== undefined && unlockCondition?.lockupAmount !== null && unlockCondition?.lockupAmount !== '') {
      assertValidLockupAmount(unlockCondition.lockupAmount);
    }
    if (photo && typeof photo === 'object' && photo.filename !== undefined) {
      assertValidPhotoFilename(photo.filename);
    }

    if (cleanTitle.length > MAX_TITLE_CHARS) {
      const err = new Error(`Title exceeds ${MAX_TITLE_CHARS} characters.`);
      err.statusCode = 400;
      throw err;
    }
    if (cleanBody.length > MAX_BODY_CHARS) {
      const err = new Error(`Letter body exceeds ${MAX_BODY_CHARS} characters.`);
      err.statusCode = 400;
      throw err;
    }

    const validatedPhoto = validatePhotoInput(photo);
    if (!cleanBody && !validatedPhoto) {
      const err = new Error('Write at least one line or attach a photo before sealing.');
      err.statusCode = 400;
      err.code = 'EMPTY_LETTER';
      throw err;
    }

    const normalizedCondition = this._normalizeUnlockCondition(unlockCondition, latestLedger);
    const id = `wf_${crypto.randomBytes(8).toString('hex')}`;
    const sealedAt = latestLedger.closedAt;

    const canonicalPayload = buildCanonicalPayload({
      id,
      sealedLedger: latestLedger.sequence,
      sealedLedgerHash: latestLedger.hash,
      sealedAt,
      unlockCondition: normalizedCondition,
      title: cleanTitle || 'Untitled Letter',
      body: cleanBody,
      photo: validatedPhoto,
    });
    const canonicalString = canonicalJson(canonicalPayload);
    const contentSha256 = sha256Hex(canonicalString);
    const memoTag = makeMemoTag(contentSha256);

    const aad = buildLetterAad({
      id,
      sealedLedger: latestLedger.sequence,
      unlockCondition: normalizedCondition,
    });

    const encrypted = encryptJson(
      this._masterKey,
      {
        title: cleanTitle || 'Untitled Letter',
        body: cleanBody,
        photo: validatedPhoto,
      },
      aad
    );

    const record = {
      schema: 'waxfold-record-v1',
      id,
      state: 'sealed',
      isExample: Boolean(isExample),
      createdAt: new Date().toISOString(),
      sealedAt,
      sealedLedger: latestLedger.sequence,
      sealedLedgerHash: latestLedger.hash,
      unlockCondition: normalizedCondition,
      hasPhoto: Boolean(validatedPhoto),
      photoMimeType: validatedPhoto ? validatedPhoto.mimeType : null,
      photoSizeBytes: validatedPhoto ? validatedPhoto.sizeBytes : 0,
      contentSha256,
      memoTag,
      unlockedAt: null,
      unlockedLedger: null,
      unlockedLedgerHash: null,
      brokenAt: null,
      brokenLedger: null,
      brokenLedgerHash: null,
      anchor: null,
      encrypted,
    };

    this._saveLetter(record);
    return this._toPublicView(record, false);
  }

  evaluateLedger(ledger) {
    if (!ledger || !Number.isInteger(ledger.sequence) || !ledger.hash || !Number.isFinite(ledger.closedAtMs)) {
      return [];
    }
    const newlyUnlocked = [];
    for (const record of this._records.values()) {
      // broken_seal and already unlocked letters are strictly untouched
      if (record.state !== 'sealed') continue;
      const cond = record.unlockCondition;
      let satisfied = false;
      if (cond.targetLedger != null && ledger.sequence >= cond.targetLedger) {
        satisfied = true;
      } else if (cond.unlockAt != null) {
        const targetMs = Date.parse(cond.unlockAt);
        if (Number.isFinite(targetMs) && ledger.closedAtMs >= targetMs) {
          satisfied = true;
        }
      }
      if (satisfied) {
        record.state = 'unlocked';
        record.unlockedLedger = ledger.sequence;
        record.unlockedLedgerHash = ledger.hash;
        record.unlockedAt = ledger.closedAt;
        this._saveLetter(record);
        newlyUnlocked.push(record.id);
      }
    }
    return newlyUnlocked;
  }

  forceOpen(id, latestLedger = null) {
    const record = this._records.get(id);
    if (!record) {
      const err = new Error('Letter not found.');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (record.state === 'broken_seal') {
      return this._toPublicView(record, true);
    }
    if (record.state === 'unlocked') {
      const err = new Error('Letter is already unlocked by the Pi Mainnet ledger clock.');
      err.statusCode = 409;
      err.code = 'ALREADY_UNLOCKED';
      throw err;
    }
    // Permanently transition sealed -> broken_seal
    record.state = 'broken_seal';
    record.brokenAt = new Date().toISOString();
    record.brokenLedger = latestLedger?.sequence ?? null;
    record.brokenLedgerHash = latestLedger?.hash ?? null;
    this._saveLetter(record);
    return this._toPublicView(record, true);
  }

  transitionStateAttempt(id, nextState) {
    const record = this._records.get(id);
    if (!record) {
      const err = new Error('Letter not found.');
      err.statusCode = 404;
      throw err;
    }
    if (record.state === 'broken_seal') {
      const err = new Error('A broken_seal letter is permanently marked and can never revert to sealed or unlocked.');
      err.statusCode = 409;
      err.code = 'IMMUTABLE_BROKEN_SEAL';
      throw err;
    }
    if (record.state === 'unlocked' && nextState === 'sealed') {
      const err = new Error('An unlocked letter cannot be re-sealed.');
      err.statusCode = 409;
      err.code = 'IMMUTABLE_UNLOCKED';
      throw err;
    }
    return record;
  }

  recordAnchor(id, anchorResult) {
    const record = this._records.get(id);
    if (!record) {
      const err = new Error('Letter not found.');
      err.statusCode = 404;
      throw err;
    }
    if (!anchorResult || !anchorResult.found) {
      return this._toPublicView(record, record.state !== 'sealed');
    }
    record.anchor = {
      anchoredLedger: anchorResult.anchoredLedger,
      anchoredTxHash: anchorResult.anchoredTxHash,
      anchoredAt: anchorResult.anchoredAt,
      anchorPublicKey: anchorResult.anchorPublicKey,
      verifiedAt: new Date().toISOString(),
    };
    this._saveLetter(record);
    return this._toPublicView(record, record.state !== 'sealed');
  }

  deleteLetter(id) {
    if (!this._records.has(id)) return false;
    this._records.delete(id);
    this._deleteLetterFile(id);
    return true;
  }

  getLetter(id) {
    const record = this._records.get(id);
    if (!record) return null;
    const includeDecrypted = record.state === 'unlocked' || record.state === 'broken_seal';
    return this._toPublicView(record, includeDecrypted);
  }

  getLetterForExport(id) {
    const record = this._records.get(id);
    if (!record) return null;
    const includeDecrypted = record.state === 'unlocked' || record.state === 'broken_seal';
    const view = this._toPublicView(record, includeDecrypted);
    if (includeDecrypted) {
      const payload = buildCanonicalPayload({
        id: record.id,
        sealedLedger: record.sealedLedger,
        sealedLedgerHash: record.sealedLedgerHash,
        sealedAt: record.sealedAt,
        unlockCondition: record.unlockCondition,
        title: view.content.title,
        body: view.content.body,
        photo: view.content.photo,
      });
      return {
        ...view,
        canonicalJsonString: canonicalJson(payload),
      };
    }
    const receiptPayload = {
      schema: 'waxfold-sealed-receipt-v1',
      id: record.id,
      state: record.state,
      sealedLedger: record.sealedLedger,
      sealedLedgerHash: record.sealedLedgerHash,
      sealedAt: record.sealedAt,
      unlockCondition: record.unlockCondition,
      contentSha256: record.contentSha256,
      memoTag: record.memoTag,
    };
    const receiptCanonical = canonicalJson(receiptPayload);
    return {
      ...view,
      receiptSha256: sha256Hex(receiptCanonical),
      canonicalJsonString: receiptCanonical,
    };
  }

  listLetters() {
    const all = Array.from(this._records.values());
    all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return all.map((r) => this._toPublicView(r, r.state === 'unlocked' || r.state === 'broken_seal'));
  }

  _toPublicView(record, includeDecrypted) {
    const base = {
      id: record.id,
      state: record.state,
      isExample: Boolean(record.isExample),
      createdAt: record.createdAt,
      sealedAt: record.sealedAt,
      sealedLedger: record.sealedLedger,
      sealedLedgerHash: record.sealedLedgerHash,
      unlockCondition: { ...record.unlockCondition },
      hasPhoto: Boolean(record.hasPhoto),
      photoMimeType: record.photoMimeType,
      photoSizeBytes: record.photoSizeBytes,
      contentSha256: record.contentSha256,
      memoTag: record.memoTag,
      unlockedAt: record.unlockedAt,
      unlockedLedger: record.unlockedLedger,
      unlockedLedgerHash: record.unlockedLedgerHash,
      brokenAt: record.brokenAt,
      brokenLedger: record.brokenLedger,
      brokenLedgerHash: record.brokenLedgerHash,
      anchor: record.anchor ? { ...record.anchor } : null,
      content: null,
    };

    if (includeDecrypted) {
      const expectedAad = buildLetterAad({
        id: record.id,
        sealedLedger: record.sealedLedger,
        unlockCondition: record.unlockCondition,
      });
      const decrypted = decryptJson(this._masterKey, record.encrypted, expectedAad);
      const canonicalPayload = buildCanonicalPayload({
        id: record.id,
        sealedLedger: record.sealedLedger,
        sealedLedgerHash: record.sealedLedgerHash,
        sealedAt: record.sealedAt,
        unlockCondition: record.unlockCondition,
        title: decrypted.title,
        body: decrypted.body,
        photo: decrypted.photo,
      });
      const recomputedHash = sha256Hex(canonicalJson(canonicalPayload));
      base.content = {
        title: decrypted.title,
        body: decrypted.body,
        photo: decrypted.photo || null,
        hashVerified: recomputedHash === record.contentSha256,
      };
    }

    return base;
  }

  // Mobile Remote /drop storage (encrypted at rest)
  addDrop({ note = '', photo = null, source = 'mobile' }) {
    const cleanNote = String(note ?? '').trim();
    assertNoSecretSeed(cleanNote, 'drop note');
    if (cleanNote.length > MAX_DROP_NOTE_CHARS) {
      const err = new Error(`Drop note exceeds ${MAX_DROP_NOTE_CHARS} characters.`);
      err.statusCode = 400;
      throw err;
    }
    const validatedPhoto = validatePhotoInput(photo);
    if (!cleanNote && !validatedPhoto) {
      const err = new Error('Include a short note or a photo to drop into the envelope.');
      err.statusCode = 400;
      err.code = 'EMPTY_DROP';
      throw err;
    }

    // Prune oldest if exceeding cap
    if (this._drops.size >= MAX_PENDING_DROPS) {
      const sorted = Array.from(this._drops.values()).sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      );
      while (sorted.length >= MAX_PENDING_DROPS) {
        const oldest = sorted.shift();
        this._drops.delete(oldest.id);
        this._deleteDropFile(oldest.id);
      }
    }

    const id = `drp_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const aad = `waxfold:drop:v1|${id}|${createdAt}`;
    const encrypted = encryptJson(
      this._masterKey,
      { note: cleanNote, photo: validatedPhoto },
      aad
    );
    const record = {
      id,
      createdAt,
      source: String(source || 'mobile').slice(0, 32),
      hasPhoto: Boolean(validatedPhoto),
      photoSizeBytes: validatedPhoto ? validatedPhoto.sizeBytes : 0,
      encrypted,
    };
    this._saveDrop(record);
    return this._decryptDrop(record);
  }

  _decryptDrop(record) {
    const aad = `waxfold:drop:v1|${record.id}|${record.createdAt}`;
    const dec = decryptJson(this._masterKey, record.encrypted, aad);
    return {
      id: record.id,
      createdAt: record.createdAt,
      source: record.source,
      note: dec.note || '',
      photo: dec.photo || null,
    };
  }

  listDrops() {
    const all = Array.from(this._drops.values());
    all.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return all.map((r) => this._decryptDrop(r));
  }

  deleteDrop(id) {
    if (!this._drops.has(id)) return false;
    this._drops.delete(id);
    this._deleteDropFile(id);
    return true;
  }

  clearDrops() {
    for (const id of Array.from(this._drops.keys())) {
      this._drops.delete(id);
      this._deleteDropFile(id);
    }
  }
}

export class PreviewSessionStore {
  constructor({ maxSessions = 200, maxLettersPerSession = 10, ttlMs = 30 * 60 * 1000 } = {}) {
    this.maxSessions = maxSessions;
    this.maxLettersPerSession = maxLettersPerSession;
    this.ttlMs = ttlMs;
    this._sessions = new Map();
  }

  getOrCreate(sid, latestLedger) {
    this._pruneExpired();
    let sessionId = sid;
    let isNew = false;
    let entry = sessionId ? this._sessions.get(sessionId) : null;

    if (!entry) {
      sessionId = crypto.randomBytes(16).toString('hex');
      const vault = new WaxfoldVault({ ephemeral: true, maxLetters: this.maxLettersPerSession });
      entry = {
        id: sessionId,
        vault,
        seeded: false,
        lastSeenAt: Date.now(),
      };
      this._evictIfFull();
      this._sessions.set(sessionId, entry);
      isNew = true;
    } else {
      entry.lastSeenAt = Date.now();
    }

    if (!entry.seeded && latestLedger) {
      this._seedExampleEnvelope(entry.vault, latestLedger);
      entry.seeded = true;
    }

    return { sessionId, vault: entry.vault, isNew };
  }

  evaluateLedgerAll(ledger) {
    this._pruneExpired();
    for (const entry of this._sessions.values()) {
      entry.vault.evaluateLedger(ledger);
    }
  }

  _seedExampleEnvelope(vault, latestLedger) {
    vault.createLetter(
      {
        title: 'A Note for Twelve Ledgers From Now',
        body:
          'Sealed directly against the live Pi Mainnet ledger clock. When twelve ledgers close, this paper envelope opens on its own and proves its SHA-256 fingerprint without sending a single byte of this note to any external server.',
        unlockCondition: { type: 'demo_60s' },
        isExample: true,
      },
      latestLedger
    );
  }

  _pruneExpired() {
    const cutoff = Date.now() - this.ttlMs;
    for (const [id, entry] of this._sessions.entries()) {
      if (entry.lastSeenAt < cutoff) {
        this._sessions.delete(id);
      }
    }
  }

  _evictIfFull() {
    while (this._sessions.size >= this.maxSessions) {
      let oldestId = null;
      let oldestTime = Infinity;
      for (const [id, entry] of this._sessions.entries()) {
        if (entry.lastSeenAt < oldestTime) {
          oldestTime = entry.lastSeenAt;
          oldestId = id;
        }
      }
      if (oldestId) this._sessions.delete(oldestId);
      else break;
    }
  }
}
