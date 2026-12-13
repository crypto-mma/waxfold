import fs from 'node:fs';
import path from 'node:path';
import { isSecretSeed, isValidPublicKey } from './guard.mjs';

function isWritableDir(dirPath) {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function loadConfig(env = process.env) {
  const rawPort = env.SERVER_PORT || env.PORT || '18450';
  const parsedPort = Number.parseInt(String(rawPort), 10);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 18450;

  const rawHostPort = env.PUBLIC_HOST_PORT || String(port);
  const parsedHostPort = Number.parseInt(String(rawHostPort), 10);
  const publicHostPort =
    Number.isInteger(parsedHostPort) && parsedHostPort > 0 && parsedHostPort <= 65535 ? parsedHostPort : port;

  const host = env.HOST || '0.0.0.0';

  let dataDir = env.DATA_DIR;
  if (!dataDir) {
    if (fs.existsSync('/data') && isWritableDir('/data')) {
      dataDir = '/data';
    } else {
      dataDir = path.resolve(process.cwd(), 'data');
    }
  }

  const rawPoll = Number.parseInt(String(env.POLL_INTERVAL_SECONDS ?? '5'), 10);
  const pollIntervalSeconds = Number.isFinite(rawPoll) ? Math.min(300, Math.max(3, rawPoll)) : 5;

  const rawKey = String(env.DEFAULT_PUBLIC_KEY ?? '').trim().toUpperCase();
  let defaultPublicKey = '';
  if (rawKey && !isSecretSeed(rawKey) && isValidPublicKey(rawKey)) {
    defaultPublicKey = rawKey;
  }

  const previewMode = String(env.PREVIEW_MODE ?? 'true').toLowerCase() === 'true';
  const publicPreviewReadonly = String(env.PUBLIC_PREVIEW_READONLY ?? 'false').toLowerCase() === 'true';

  const horizonUrl = String(env.HORIZON_URL || 'https://api.mainnet.minepi.com').replace(/\/+$/, '');

  return {
    port,
    publicHostPort,
    host,
    dataDir,
    pollIntervalSeconds,
    defaultPublicKey,
    previewMode,
    publicPreviewReadonly,
    horizonUrl,
  };
}
