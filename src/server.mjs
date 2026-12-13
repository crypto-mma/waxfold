import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderOfflineExportHtml } from './export-html.mjs';
import { assertNoSecretSeed, assertValidPhotoFilename, assertValidPublicKey } from './guard.mjs';
import { HorizonClock } from './horizon.mjs';
import { PreviewSessionStore, WaxfoldVault } from './vault.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_REQUEST_BODY_BYTES = 4 * 1024 * 1024; // 4 MB (covers 2 MB photo in base64)
const PREVIEW_COOKIE_NAME = 'wf_preview_sid';

function parseCookies(headerValue) {
  const out = {};
  if (!headerValue) return out;
  for (const part of String(headerValue).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      // Ignore malformed percent-encoding so callers gracefully fall back to a fresh session
    }
  }
  return out;
}

function readRawBody(req, maxBytes = MAX_REQUEST_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    let settled = false;
    const hardDrainCap = maxBytes * 8;

    function rejectTooLarge() {
      if (settled) return;
      settled = true;
      const err = new Error('Request payload too large.');
      err.statusCode = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      reject(err);
    }

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        if (total > hardDrainCap) {
          rejectTooLarge();
        }
        return;
      }
      if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (settled) return;
      if (tooLarge) {
        rejectTooLarge();
        return;
      }
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function readJsonBody(req) {
  const buf = await readRawBody(req);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    const err = new Error('Malformed JSON body.');
    err.statusCode = 400;
    err.code = 'INVALID_JSON';
    throw err;
  }
}

function parseMultipartFormData(buf, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) {
    const err = new Error('Missing multipart boundary.');
    err.statusCode = 400;
    throw err;
  }
  const boundary = match[1] || match[2];
  const delim = Buffer.from(`--${boundary}`);
  const fields = {};
  let file = null;

  let pos = buf.indexOf(delim);
  while (pos !== -1) {
    const start = pos + delim.length;
    if (buf[start] === 0x2d && buf[start + 1] === 0x2d) break; // -- closing boundary
    const partStart = buf[start] === 0x0d && buf[start + 1] === 0x0a ? start + 2 : start + 1;
    const nextPos = buf.indexOf(delim, partStart);
    if (nextPos === -1) break;
    // Strip trailing CRLF before boundary
    let partEnd = nextPos;
    if (buf[partEnd - 2] === 0x0d && buf[partEnd - 1] === 0x0a) partEnd -= 2;
    else if (buf[partEnd - 1] === 0x0a) partEnd -= 1;

    const part = buf.subarray(partStart, partEnd);
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const headerText = part.subarray(0, headerEnd).toString('utf8');
      const bodyBuf = part.subarray(headerEnd + 4);
      const dispMatch = /name="([^"]+)"/i.exec(headerText);
      const fileMatch = /filename="([^"]*)"/i.exec(headerText);
      const mimeMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerText);
      if (dispMatch) {
        const name = dispMatch[1];
        if (fileMatch && fileMatch[1]) {
          if (bodyBuf.length > 0) {
            file = {
              fieldName: name,
              filename: fileMatch[1],
              mimeType: (mimeMatch ? mimeMatch[1] : 'application/octet-stream').trim().toLowerCase(),
              dataBase64: bodyBuf.toString('base64'),
            };
          }
        } else {
          fields[name] = bodyBuf.toString('utf8');
        }
      }
    }
    pos = nextPos;
  }
  return { fields, file };
}

function applySecurityHeaders(res, config) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // CRITICAL SoloHost CSP Regression Guard:
  // ONLY send frame-ancestors 'self' when PUBLIC_PREVIEW_READONLY=true.
  // In SoloHost default mode (PUBLIC_PREVIEW_READONLY=false), never send
  // frame-ancestors 'self' and never send X-Frame-Options so Pi Desktop SoloHost
  // and Remote can embed the UI cleanly.
  if (config.publicPreviewReadonly) {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self' data:; font-src 'self' data:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'"
    );
  }
}

function sendJson(res, statusCode, payload, config, extraHeaders = {}) {
  applySecurityHeaders(res, config);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.writeHead(statusCode);
  res.end(JSON.stringify(payload));
}

function sendHtml(res, statusCode, html, config, extraHeaders = {}) {
  applySecurityHeaders(res, config);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.writeHead(statusCode);
  res.end(html);
}

function sendStaticAsset(res, filename, contentType, config) {
  const filePath = path.join(PUBLIC_DIR, filename);
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'Asset not found.' }, config);
    return;
  }
  const content = fs.readFileSync(filePath);
  applySecurityHeaders(res, config);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(200);
  res.end(content);
}

export function createWaxfoldApp({
  config,
  fetchImpl = globalThis.fetch,
  autoStartClock = true,
  ephemeralVault = false,
} = {}) {
  const startedAt = Date.now();
  const isReadonlyPreview = Boolean(config.publicPreviewReadonly);

  const persistentVault = isReadonlyPreview
    ? null
    : new WaxfoldVault({ dataDir: config.dataDir, ephemeral: ephemeralVault });
  const previewStore = isReadonlyPreview ? new PreviewSessionStore() : null;

  const clock = new HorizonClock({
    horizonUrl: config.horizonUrl,
    pollIntervalSeconds: config.pollIntervalSeconds,
    fetchImpl,
    onLedger: (ledger) => {
      if (persistentVault) {
        persistentVault.evaluateLedger(ledger);
      }
      if (previewStore) {
        previewStore.evaluateLedgerAll(ledger);
      }
    },
  });

  function resolveVault(req, res) {
    if (!isReadonlyPreview) {
      return { vault: persistentVault, sessionId: null };
    }
    const cookies = parseCookies(req.headers.cookie);
    const existingSid = cookies[PREVIEW_COOKIE_NAME];
    const { sessionId, vault, isNew } = previewStore.getOrCreate(existingSid, clock.latestLedger);
    if (isNew || existingSid !== sessionId) {
      res.setHeader(
        'Set-Cookie',
        `${PREVIEW_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`
      );
    }
    return { vault, sessionId };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = parsedUrl.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // Health check (always 200 JSON)
      if (method === 'GET' && pathname === '/healthz') {
        sendJson(
          res,
          200,
          {
            ok: true,
            app: 'waxfold',
            version: '1.0.0',
            mode: isReadonlyPreview ? 'public-preview' : config.previewMode ? 'solohost-preview' : 'solohost',
            pollStatus: clock.pollStatus,
            latestLedger: clock.latestLedger ? clock.latestLedger.sequence : null,
            uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          },
          config
        );
        return;
      }

      // UI routes
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        resolveVault(req, res);
        sendStaticAsset(res, 'index.html', 'text/html; charset=utf-8', config);
        return;
      }
      if (method === 'GET' && (pathname === '/drop' || pathname === '/drop/')) {
        resolveVault(req, res);
        sendStaticAsset(res, 'drop.html', 'text/html; charset=utf-8', config);
        return;
      }
      if (method === 'GET' && pathname === '/styles.css') {
        sendStaticAsset(res, 'styles.css', 'text/css; charset=utf-8', config);
        return;
      }
      if (method === 'GET' && pathname === '/app.js') {
        sendStaticAsset(res, 'app.js', 'application/javascript; charset=utf-8', config);
        return;
      }
      if (method === 'GET' && pathname === '/favicon.svg') {
        sendStaticAsset(res, 'favicon.svg', 'image/svg+xml; charset=utf-8', config);
        return;
      }
      if (method === 'GET' && pathname === '/fonts/source-serif-4-latin-wght-normal.woff2') {
        sendStaticAsset(res, 'fonts/source-serif-4-latin-wght-normal.woff2', 'font/woff2', config);
        return;
      }
      if (method === 'GET' && pathname === '/fonts/source-serif-4-latin-wght-italic.woff2') {
        sendStaticAsset(res, 'fonts/source-serif-4-latin-wght-italic.woff2', 'font/woff2', config);
        return;
      }

      // API routes
      if (method === 'GET' && pathname === '/api/clock') {
        sendJson(res, 200, clock.getState(), config);
        return;
      }

      if (method === 'GET' && pathname === '/api/state') {
        const { vault } = resolveVault(req, res);
        sendJson(
          res,
          200,
          {
            config: {
              previewMode: config.previewMode,
              publicPreviewReadonly: config.publicPreviewReadonly,
              defaultPublicKey: config.defaultPublicKey,
              pollIntervalSeconds: config.pollIntervalSeconds,
              publicHostPort: config.publicHostPort,
            },
            clock: clock.getState(),
            letters: vault.listLetters(),
            drops: vault.listDrops(),
          },
          config
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/lockups') {
        const publicKey = parsedUrl.searchParams.get('publicKey') || '';
        const validKey = assertValidPublicKey(publicKey);
        const result = await clock.fetchLockups(validKey);
        sendJson(res, 200, result, config);
        return;
      }

      if (method === 'GET' && pathname === '/api/letters') {
        const { vault } = resolveVault(req, res);
        sendJson(res, 200, { letters: vault.listLetters() }, config);
        return;
      }

      if (method === 'POST' && pathname === '/api/letters') {
        const { vault } = resolveVault(req, res);
        const body = await readJsonBody(req);
        if (!clock.latestLedger) {
          await clock.pollOnce();
        }
        const created = vault.createLetter(
          {
            title: body.title,
            body: body.body,
            photo: body.photo || null,
            unlockCondition: body.unlockCondition,
          },
          clock.latestLedger
        );
        sendJson(res, 201, { letter: created }, config);
        return;
      }

      const letterMatch = /^\/api\/letters\/([a-zA-Z0-9_-]+)(?:\/([a-z-]+))?$/.exec(pathname);
      if (letterMatch) {
        const letterId = letterMatch[1];
        const subAction = letterMatch[2] || null;
        const { vault } = resolveVault(req, res);

        if (method === 'GET' && !subAction) {
          const letter = vault.getLetter(letterId);
          if (!letter) {
            sendJson(res, 404, { error: 'Letter not found.' }, config);
            return;
          }
          sendJson(res, 200, { letter }, config);
          return;
        }

        if (method === 'DELETE' && !subAction) {
          const removed = vault.deleteLetter(letterId);
          if (!removed) {
            sendJson(res, 404, { error: 'Letter not found.' }, config);
            return;
          }
          sendJson(res, 200, { ok: true, id: letterId }, config);
          return;
        }

        if (method === 'POST' && subAction === 'force-open') {
          const body = await readJsonBody(req);
          if (body.confirm !== true) {
            sendJson(
              res,
              400,
              { error: 'Force-opening requires confirm: true and permanently marks the envelope as broken_seal.' },
              config
            );
            return;
          }
          const opened = vault.forceOpen(letterId, clock.latestLedger);
          sendJson(res, 200, { letter: opened }, config);
          return;
        }

        if (method === 'POST' && subAction === 'verify-anchor') {
          const letter = vault.getLetter(letterId);
          if (!letter) {
            sendJson(res, 404, { error: 'Letter not found.' }, config);
            return;
          }
          const body = await readJsonBody(req);
          const publicKey = assertValidPublicKey(body.publicKey || letter.unlockCondition?.publicKey || '');
          const anchorRes = await clock.verifyAnchorMemo(publicKey, letter.memoTag);
          const updated = anchorRes.found ? vault.recordAnchor(letterId, anchorRes) : letter;
          sendJson(res, 200, { anchor: anchorRes, letter: updated }, config);
          return;
        }

        if (method === 'GET' && subAction === 'export') {
          const exportData = vault.getLetterForExport(letterId);
          if (!exportData) {
            sendJson(res, 404, { error: 'Letter not found.' }, config);
            return;
          }
          const html = renderOfflineExportHtml(exportData);
          const safeFilename = `waxfold-${letterId.replace(/[^a-zA-Z0-9_-]/g, '')}.html`;
          sendHtml(res, 200, html, config, {
            'Content-Disposition': `attachment; filename="${safeFilename}"`,
          });
          return;
        }
      }

      // SoloHost Remote plain-HTTP /drop endpoints
      if (
        isReadonlyPreview &&
        method !== 'GET' &&
        method !== 'HEAD' &&
        (pathname === '/api/drop' || pathname === '/api/drops' || pathname.startsWith('/api/drops/'))
      ) {
        sendJson(
          res,
          403,
          { error: 'Drop endpoints are disabled in public preview mode.', code: 'PUBLIC_PREVIEW_READONLY' },
          config
        );
        return;
      }

      if (method === 'GET' && pathname === '/api/drops') {
        const { vault } = resolveVault(req, res);
        sendJson(res, 200, { drops: vault.listDrops() }, config);
        return;
      }

      if (method === 'POST' && pathname === '/api/drop') {
        const { vault } = resolveVault(req, res);
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        let note = '';
        let photo = null;
        if (contentType.includes('multipart/form-data')) {
          const raw = await readRawBody(req);
          const parsed = parseMultipartFormData(raw, req.headers['content-type']);
          note = parsed.fields.note || '';
          photo = parsed.file
            ? {
                mimeType: parsed.file.mimeType,
                dataBase64: parsed.file.dataBase64,
                filename: parsed.file.filename,
              }
            : null;
        } else {
          const body = await readJsonBody(req);
          note = body.note || '';
          photo = body.photo || null;
        }
        assertNoSecretSeed(note, 'drop note');
        if (photo && typeof photo === 'object' && photo.filename !== undefined) {
          assertValidPhotoFilename(photo.filename);
        }
        const createdDrop = vault.addDrop({ note, photo, source: 'remote-drop' });
        sendJson(res, 201, { drop: createdDrop }, config);
        return;
      }

      if (method === 'DELETE' && pathname === '/api/drops') {
        const { vault } = resolveVault(req, res);
        vault.clearDrops();
        sendJson(res, 200, { ok: true }, config);
        return;
      }

      const dropMatch = /^\/api\/drops\/([a-zA-Z0-9_-]+)$/.exec(pathname);
      if (method === 'DELETE' && dropMatch) {
        const { vault } = resolveVault(req, res);
        const removed = vault.deleteDrop(dropMatch[1]);
        if (!removed) {
          sendJson(res, 404, { error: 'Drop not found.' }, config);
          return;
        }
        sendJson(res, 200, { ok: true, id: dropMatch[1] }, config);
        return;
      }

      sendJson(res, 404, { error: 'Not found.' }, config);
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      const code = err?.code || (status === 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST');
      // Never leak secret seeds into server logs or responses
      const safeMessage =
        status >= 500 ? 'Internal server error.' : String(err?.message || 'Request failed.');
      const extraHeaders = status === 413 ? { Connection: 'close' } : {};
      sendJson(res, status, { error: safeMessage, code }, config, extraHeaders);
    }
  });

  if (autoStartClock) {
    clock.start();
  }

  return {
    server,
    clock,
    vault: persistentVault,
    previewStore,
    async listen() {
      await new Promise((resolve) => server.listen(config.port, config.host, resolve));
      return server.address();
    },
    async close() {
      clock.stop();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
