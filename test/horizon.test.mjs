import assert from 'node:assert/strict';
import test from 'node:test';
import { HorizonClock, extractClaimableLockups, parsePredicate } from '../src/horizon.mjs';

const VALID_G_KEY = 'G' + 'C'.repeat(55);

test('parses Pi Mainnet claimable balance lockup predicates', () => {
  const p1 = parsePredicate({ not: { abs_before: '2027-12-13T10:00:00Z' } });
  assert.equal(p1.kind, 'lockup_after');
  assert.equal(p1.unlockAt, '2027-12-13T10:00:00.000Z');

  const p2 = parsePredicate({ not: { abs_before_epoch: '1800000000' } });
  assert.equal(p2.kind, 'lockup_after');
  assert.equal(p2.unlockAtMs, 1800000000 * 1000);

  const p3 = parsePredicate({
    and: [
      { not: { abs_before: '2027-01-01T00:00:00Z' } },
      { not: { abs_before: '2028-06-15T00:00:00Z' } },
    ],
  });
  assert.equal(p3.kind, 'lockup_after');
  assert.equal(p3.unlockAt, '2028-06-15T00:00:00.000Z');

  const records = [
    {
      id: 'cb-native-future',
      asset: 'native',
      amount: '150.0000000',
      sponsor: VALID_G_KEY,
      claimants: [
        {
          destination: VALID_G_KEY,
          predicate: { not: { abs_before: '2027-12-13T00:00:00Z' } },
        },
      ],
    },
    {
      id: 'cb-non-native',
      asset: 'TEST:GOTHER',
      amount: '10.0',
      claimants: [
        {
          destination: VALID_G_KEY,
          predicate: { not: { abs_before: '2027-05-01T00:00:00Z' } },
        },
      ],
    },
  ];
  const lockups = extractClaimableLockups(records, VALID_G_KEY, Date.parse('2026-12-13T00:00:00Z'));
  assert.equal(lockups.length, 1);
  assert.equal(lockups[0].id, 'cb-native-future');
  assert.equal(lockups[0].isPast, false);
});

test('HorizonClock backs off on 429/5xx/network errors and never fabricates ledgers', async () => {
  let callCount = 0;
  let observedLedgers = [];
  const fakeFetch = async () => {
    callCount += 1;
    if (callCount === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          _embedded: {
            records: [
              {
                sequence: 30247000,
                hash: 'a'.repeat(64),
                closed_at: '2026-12-13T13:20:00Z',
                successful_transaction_count: 8,
              },
            ],
          },
        }),
      };
    }
    if (callCount === 2) {
      return {
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '12' }),
        json: async () => ({}),
      };
    }
    if (callCount === 3) {
      return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) };
    }
    throw new Error('network unreachable');
  };

  const clock = new HorizonClock({
    pollIntervalSeconds: 5,
    fetchImpl: fakeFetch,
    onLedger: (l) => observedLedgers.push(l.sequence),
  });

  const first = await clock.pollOnce();
  assert.equal(first.sequence, 30247000);
  assert.equal(clock.pollStatus, 'live');
  assert.equal(observedLedgers.length, 1);

  // 429 -> degraded + respects retry-after/backoff, does NOT emit fabricated ledger
  const second = await clock.pollOnce();
  assert.equal(second, null);
  assert.equal(clock.pollStatus, 'degraded');
  assert.ok(clock.nextPollDelayMs >= 12000);
  assert.equal(clock.latestLedger.sequence, 30247000);
  assert.equal(observedLedgers.length, 1);

  // 503 -> still degraded, backoff increases
  await clock.pollOnce();
  assert.equal(clock.pollStatus, 'degraded');
  assert.equal(clock.consecutiveFailures, 2);
  assert.equal(observedLedgers.length, 1);

  // Network error (3rd failure) -> offline, never fabricates ledgers
  await clock.pollOnce();
  assert.equal(clock.pollStatus, 'offline');
  assert.equal(clock.consecutiveFailures, 3);
  assert.equal(clock.latestLedger.sequence, 30247000);
  assert.equal(observedLedgers.length, 1);
});

test('HorizonClock verifies optional on-chain memo anchor', async () => {
  const fakeFetch = async (url) => {
    assert.ok(url.includes(`/accounts/${VALID_G_KEY}/transactions`));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        _embedded: {
          records: [
            {
              successful: true,
              ledger: 30247055,
              hash: 'f'.repeat(64),
              created_at: '2026-12-13T13:24:35Z',
              memo_type: 'text',
              memo: 'WF:0123456789abcdef0123',
            },
          ],
        },
      }),
    };
  };

  const clock = new HorizonClock({ fetchImpl: fakeFetch });
  const match = await clock.verifyAnchorMemo(VALID_G_KEY, 'WF:0123456789abcdef0123');
  assert.equal(match.found, true);
  assert.equal(match.anchoredLedger, 30247055);
  assert.equal(match.anchoredTxHash, 'f'.repeat(64));

  const miss = await clock.verifyAnchorMemo(VALID_G_KEY, 'WF:ffffffffffffffffffff');
  assert.equal(miss.found, false);
});
