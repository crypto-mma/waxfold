import { assertValidPublicKey } from './guard.mjs';

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_BACKOFF_MS = 60000;
const RECENT_LEDGERS_LIMIT = 20;

export function parsePredicate(predicate) {
  if (!predicate || typeof predicate !== 'object') {
    return { kind: 'unknown', unlockAt: null, unlockAtMs: null };
  }
  if (predicate.unconditional === true) {
    return { kind: 'unconditional', unlockAt: null, unlockAtMs: null };
  }
  // Common Pi Mainnet lockup predicate: { not: { abs_before: "2027-12-13T..." } }
  if (predicate.not && typeof predicate.not === 'object') {
    const inner = predicate.not;
    if (typeof inner.abs_before === 'string') {
      const ms = Date.parse(inner.abs_before);
      if (Number.isFinite(ms)) {
        return { kind: 'lockup_after', unlockAt: new Date(ms).toISOString(), unlockAtMs: ms };
      }
    }
    if (inner.abs_before_epoch != null) {
      const sec = Number(inner.abs_before_epoch);
      if (Number.isFinite(sec) && sec > 0) {
        const ms = sec * 1000;
        return { kind: 'lockup_after', unlockAt: new Date(ms).toISOString(), unlockAtMs: ms };
      }
    }
    const nested = parsePredicate(inner);
    if (nested.unlockAtMs) {
      return {
        kind: nested.kind === 'before_deadline' ? 'lockup_after' : 'complex',
        unlockAt: nested.unlockAt,
        unlockAtMs: nested.unlockAtMs,
      };
    }
  }
  if (typeof predicate.abs_before === 'string') {
    const ms = Date.parse(predicate.abs_before);
    if (Number.isFinite(ms)) {
      return { kind: 'before_deadline', unlockAt: new Date(ms).toISOString(), unlockAtMs: ms };
    }
  }
  if (predicate.abs_before_epoch != null) {
    const sec = Number(predicate.abs_before_epoch);
    if (Number.isFinite(sec) && sec > 0) {
      const ms = sec * 1000;
      return { kind: 'before_deadline', unlockAt: new Date(ms).toISOString(), unlockAtMs: ms };
    }
  }
  if (Array.isArray(predicate.and)) {
    const parsed = predicate.and.map(parsePredicate).filter((p) => p.unlockAtMs != null);
    const lockups = parsed.filter((p) => p.kind === 'lockup_after');
    if (lockups.length > 0) {
      // Latest lockup_after constraint determines when all AND clauses are satisfied
      lockups.sort((a, b) => b.unlockAtMs - a.unlockAtMs);
      return lockups[0];
    }
    if (parsed.length > 0) return parsed[0];
  }
  if (Array.isArray(predicate.or)) {
    const parsed = predicate.or.map(parsePredicate).filter((p) => p.unlockAtMs != null);
    if (parsed.length > 0) {
      parsed.sort((a, b) => a.unlockAtMs - b.unlockAtMs);
      return parsed[0];
    }
  }
  return { kind: 'complex', unlockAt: null, unlockAtMs: null };
}

export function extractClaimableLockups(records, publicKey, nowMs = Date.now()) {
  if (!Array.isArray(records)) return [];
  const results = [];
  for (const rec of records) {
    if (!rec || rec.asset !== 'native') continue;
    const claimants = Array.isArray(rec.claimants) ? rec.claimants : [];
    const matched = claimants.find((c) => c && c.destination === publicKey);
    if (!matched) continue;
    const parsed = parsePredicate(matched.predicate);
    if (!parsed.unlockAt) continue;
    results.push({
      id: String(rec.id || ''),
      amount: String(rec.amount || '0'),
      sponsor: String(rec.sponsor || ''),
      kind: parsed.kind,
      unlockAt: parsed.unlockAt,
      unlockAtMs: parsed.unlockAtMs,
      isPast: parsed.unlockAtMs <= nowMs,
    });
  }
  results.sort((a, b) => a.unlockAtMs - b.unlockAtMs);
  return results;
}

export class HorizonClock {
  constructor({
    horizonUrl = 'https://api.mainnet.minepi.com',
    pollIntervalSeconds = 5,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
    onLedger = null,
  } = {}) {
    this.horizonUrl = horizonUrl.replace(/\/+$/, '');
    this.pollIntervalMs = Math.max(1000, pollIntervalSeconds * 1000);
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
    this.onLedger = onLedger;

    this.latestLedger = null;
    this.recentLedgers = [];
    this.pollStatus = 'starting';
    this.lastSuccessAt = null;
    this.lastAttemptAt = null;
    this.lastError = null;
    this.consecutiveFailures = 0;
    this.nextPollDelayMs = this.pollIntervalMs;

    this._timer = null;
    this._running = false;
  }

  getState() {
    return {
      horizonUrl: this.horizonUrl,
      pollStatus: this.pollStatus,
      pollIntervalSeconds: Math.round(this.pollIntervalMs / 1000),
      nextPollDelayMs: this.nextPollDelayMs,
      consecutiveFailures: this.consecutiveFailures,
      lastSuccessAt: this.lastSuccessAt,
      lastAttemptAt: this.lastAttemptAt,
      lastError: this.lastError,
      latestLedger: this.latestLedger ? { ...this.latestLedger } : null,
      recentLedgers: this.recentLedgers.map((l) => ({ ...l })),
    };
  }

  async _fetchJson(urlPath) {
    const url = `${this.horizonUrl}${urlPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) {
        const retryAfterRaw = res.headers?.get?.('retry-after');
        const retryAfterSec = retryAfterRaw ? Number.parseInt(retryAfterRaw, 10) : NaN;
        const err = new Error(`Horizon HTTP ${res.status}`);
        err.httpStatus = res.status;
        if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
          err.retryAfterMs = Math.min(MAX_BACKOFF_MS, retryAfterSec * 1000);
        }
        throw err;
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  _recordFailure(err) {
    this.consecutiveFailures += 1;
    this.pollStatus = this.consecutiveFailures >= 3 ? 'offline' : 'degraded';
    this.lastError = err?.name === 'AbortError' ? 'Horizon request timed out' : String(err?.message || 'Horizon unavailable');
    const expDelay = Math.min(MAX_BACKOFF_MS, this.pollIntervalMs * Math.pow(2, Math.min(this.consecutiveFailures, 4)));
    this.nextPollDelayMs = err?.retryAfterMs ? Math.max(err.retryAfterMs, expDelay) : expDelay;
  }

  async pollOnce() {
    this.lastAttemptAt = new Date().toISOString();
    try {
      const data = await this._fetchJson('/ledgers?order=desc&limit=1');
      const rec = data?._embedded?.records?.[0];
      const seq = Number(rec?.sequence);
      const hash = typeof rec?.hash === 'string' ? rec.hash : '';
      const closedAt = typeof rec?.closed_at === 'string' ? rec.closed_at : '';
      const closedAtMs = Date.parse(closedAt);

      if (!Number.isInteger(seq) || seq <= 0 || hash.length < 32 || !Number.isFinite(closedAtMs)) {
        throw new Error('Malformed ledger payload from Horizon');
      }

      const ledger = {
        sequence: seq,
        hash,
        closedAt: new Date(closedAtMs).toISOString(),
        closedAtMs,
        successfulTxCount: Number(rec.successful_transaction_count ?? 0),
      };

      const isNew = !this.latestLedger || ledger.sequence > this.latestLedger.sequence;
      this.latestLedger = ledger;
      this.consecutiveFailures = 0;
      this.pollStatus = 'live';
      this.lastSuccessAt = new Date().toISOString();
      this.lastError = null;
      this.nextPollDelayMs = this.pollIntervalMs;

      if (isNew) {
        this.recentLedgers.unshift({
          sequence: ledger.sequence,
          hash: ledger.hash,
          closedAt: ledger.closedAt,
        });
        if (this.recentLedgers.length > RECENT_LEDGERS_LIMIT) {
          this.recentLedgers.length = RECENT_LEDGERS_LIMIT;
        }
      }

      if (typeof this.onLedger === 'function') {
        await this.onLedger(ledger, { isNew });
      }
      return ledger;
    } catch (err) {
      // Honest offline/degraded behavior: never fabricate ledgers or fake unlocks
      this._recordFailure(err);
      return null;
    }
  }

  start() {
    if (this._running) return;
    this._running = true;
    const loop = async () => {
      if (!this._running) return;
      await this.pollOnce();
      if (!this._running) return;
      this._timer = setTimeout(loop, this.nextPollDelayMs);
      if (typeof this._timer.unref === 'function') {
        this._timer.unref();
      }
    };
    void loop();
  }

  stop() {
    this._running = false;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
  }

  async fetchLockups(publicKey) {
    const validKey = assertValidPublicKey(publicKey);
    const data = await this._fetchJson(
      `/claimable_balances?claimant=${encodeURIComponent(validKey)}&limit=50`
    );
    const records = data?._embedded?.records ?? [];
    const nowMs = this.latestLedger?.closedAtMs ?? Date.now();
    const lockups = extractClaimableLockups(records, validKey, nowMs);
    return {
      publicKey: validKey,
      totalRecords: records.length,
      lockups,
      fetchedAt: new Date().toISOString(),
    };
  }

  async verifyAnchorMemo(publicKey, expectedMemo) {
    const validKey = assertValidPublicKey(publicKey);
    const memo = String(expectedMemo || '').trim();
    if (!memo || memo.length > 28) {
      const err = new Error('Anchor memo must be between 1 and 28 bytes.');
      err.statusCode = 400;
      throw err;
    }
    const data = await this._fetchJson(
      `/accounts/${encodeURIComponent(validKey)}/transactions?order=desc&limit=50`
    );
    const records = data?._embedded?.records ?? [];
    for (const tx of records) {
      if (!tx || tx.successful === false) continue;
      if (tx.memo_type === 'text' && String(tx.memo || '').trim() === memo) {
        return {
          found: true,
          anchoredLedger: Number(tx.ledger),
          anchoredTxHash: String(tx.hash || ''),
          anchoredAt: String(tx.created_at || ''),
          anchorPublicKey: validKey,
          checkedCount: records.length,
        };
      }
    }
    return {
      found: false,
      anchorPublicKey: validKey,
      checkedCount: records.length,
    };
  }
}
