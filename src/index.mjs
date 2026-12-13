import { loadConfig } from './config.mjs';
import { createWaxfoldApp } from './server.mjs';

const config = loadConfig(process.env);
const app = createWaxfoldApp({ config });

const addr = await app.listen();
const displayHost = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
console.log(
  `[waxfold] listening on http://${displayHost}:${addr.port} (mode=${
    config.publicPreviewReadonly ? 'public-preview' : 'solohost'
  }, poll=${config.pollIntervalSeconds}s, dataDir=${config.dataDir})`
);

async function shutdown(signal) {
  console.log(`[waxfold] received ${signal}, shutting down cleanly...`);
  await app.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
