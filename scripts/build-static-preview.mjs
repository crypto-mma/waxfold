import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'src', 'public');
const OUT_DIR = path.join(ROOT, 'preview');

function main() {
  const normalFontB64 = fs
    .readFileSync(path.join(PUBLIC_DIR, 'fonts', 'source-serif-4-latin-wght-normal.woff2'))
    .toString('base64');
  const italicFontB64 = fs
    .readFileSync(path.join(PUBLIC_DIR, 'fonts', 'source-serif-4-latin-wght-italic.woff2'))
    .toString('base64');

  const styles = fs
    .readFileSync(path.join(PUBLIC_DIR, 'styles.css'), 'utf8')
    .replace(
      'url("/fonts/source-serif-4-latin-wght-normal.woff2")',
      `url("data:font/woff2;base64,${normalFontB64}")`
    )
    .replace(
      'url("/fonts/source-serif-4-latin-wght-italic.woff2")',
      `url("data:font/woff2;base64,${italicFontB64}")`
    );

  const staticAppJs = `
(function () {
  var HORIZON = 'https://api.mainnet.minepi.com';
  var SECRET_SEED_RE = /(?:^|[^A-Z0-9])S[A-Z2-7]{55}(?:$|[^A-Z0-9])/i;
  var PUBLIC_KEY_RE = /^G[A-Z2-7]{55}$/;
  var REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var IS_MOBILE = window.matchMedia('(max-width: 600px)').matches;

  var els = {
    stage: document.getElementById('stage'),
    envSvg: document.getElementById('envSvg'),
    flapOpen: document.getElementById('flapOpen'),
    flapTorn: document.getElementById('flapTorn'),
    flapTornPath: document.getElementById('flapTornPath'),
    flapClosed: document.getElementById('flapClosed'),
    letterSheet: document.getElementById('letterSheet'),
    ruledLine: document.getElementById('ruledLine'),
    sealedWax: document.getElementById('sealedWax'),
    sealedCracks: document.getElementById('sealedCracks'),
    waxHalves: document.getElementById('waxHalves'),
    cracksL: document.getElementById('cracksL'),
    cracksR: document.getElementById('cracksR'),
    pmLinear: document.getElementById('pmLinear'),
    pmN: document.getElementById('pmN'),
    pmTargetLine: document.getElementById('pmTargetLine'),
    pmLockup: document.getElementById('pmLockup'),
    pmLockupDate: document.getElementById('pmLockupDate'),
    pmLockupExtra: document.getElementById('pmLockupExtra'),
    line: document.getElementById('line'),
    holdWrap: document.getElementById('holdWrap'),
    sealBtn: document.getElementById('sealBtn'),
    sealBtnSvg: document.querySelector('#sealBtn svg'),
    letterBody: document.getElementById('letterBody'),
    letterProof: document.getElementById('letterProof'),
    letterTearLine: document.getElementById('letterTearLine'),
    ledgerLine: document.getElementById('ledgerLine'),
    ledgerDot: document.getElementById('ledgerDot'),
    ledgerText: document.getElementById('ledgerText'),
    lockupBar: document.getElementById('lockupBar'),
    lockupKeyInput: document.getElementById('lockupKeyInput'),
    lockupLookupBtn: document.getElementById('lockupLookupBtn'),
    lockupCancelBtn: document.getElementById('lockupCancelBtn'),
    lockupMsg: document.getElementById('lockupMsg'),
    subLine: document.getElementById('subLine'),
    deskNotice: document.getElementById('deskNotice'),
    sampleAside: document.getElementById('sampleAside'),
    sampleNote: document.getElementById('sampleNote'),
    sampleCracks: document.getElementById('sampleCracks'),
    sampleM: document.getElementById('sampleM'),
    sampleLeft: document.getElementById('sampleLeft'),
    howBtn: document.getElementById('howBtn'),
    howModal: document.getElementById('howModal'),
    tearModal: document.getElementById('tearModal'),
    confirmTearBtn: document.getElementById('confirmTearBtn'),
  };

  if (IS_MOBILE) els.line.placeholder = 'Dear me, when it unlocks,';
  els.line.value = 'Dear me, buy the good coffee.';

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
      return ((s ^ (s >>> 7)) >>> 0) / 4294967296;
    };
  }
  function cracks(seed, n) {
    var r = rng(seed), out = [];
    for (var i = 0; i < n; i += 1) {
      var a = (i / n) * Math.PI * 2 * 1.618 + r() * 0.6;
      var x = 60 + Math.cos(a) * (6 + r() * 10), y = 60 + Math.sin(a) * (6 + r() * 10);
      var d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1);
      var len = 3 + Math.floor(r() * 3);
      for (var k = 0; k < len; k += 1) {
        var aa = a + (r() - 0.5) * 0.9;
        var step = 8 + r() * 9;
        x += Math.cos(aa) * step; y += Math.sin(aa) * step;
        d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
      }
      out.push(d);
    }
    return out;
  }
  function buildTornFlapPath(seed) {
    var r = rng(seed), d = 'M2 2 L245 -148 ';
    for (var x = 250; x <= 330; x += 9) {
      var baseY = -176 + Math.abs(x - 290) * 0.65;
      d += 'L' + x + ' ' + (baseY + (r() - 0.5) * 14).toFixed(1) + ' ';
    }
    return d + 'L578 2 Z';
  }
  function drawCracks(el, seed, count) {
    var ps = cracks(seed, 12);
    el.innerHTML = ps.slice(0, Math.max(0, Math.min(12, count))).map(function (d) {
      return '<path d="' + d + '" fill="none" stroke="#3A080C" stroke-width="1.5" stroke-linejoin="round"/><path d="' + d + '" fill="none" stroke="#D0545C" stroke-opacity=".5" stroke-width=".6" transform="translate(.9 .7)"/>';
    }).join('');
  }
  async function sha256Hex(text) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function fmtNum(n) { return Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : '...'; }
  function shortHash(h) { return h && h.length > 12 ? h.slice(0, 4) + '...' + h.slice(-4) : (h || ''); }
  function fmtDate(iso) {
    var d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  var latestLedger = null;
  var activeLetter = null;
  var conditionMode = 'demo_60s';
  var lockupSelection = null;
  var sampleTarget = null;
  var sampleSeed = 7;
  var bootMs = Date.now();

  function updateLedgerLine() {
    if (latestLedger) {
      els.ledgerDot.classList.remove('waiting');
      els.ledgerText.innerHTML = 'Pi Mainnet closed ledger <b>' + fmtNum(latestLedger.sequence) + '</b>';
    } else if (Date.now() - bootMs > 10000) {
      els.ledgerDot.classList.add('waiting');
      els.ledgerText.textContent = "Pi Mainnet isn't answering. Your letter is safe here; sealing waits until it does.";
    } else {
      els.ledgerDot.classList.add('waiting');
      els.ledgerText.textContent = 'Waiting for the next Pi Mainnet ledger...';
    }
  }

  function render() {
    var mode = !activeLetter ? 'open' : activeLetter.state === 'sealed' ? 'sealed' : activeLetter.state === 'broken_seal' ? 'broken' : 'opened';
    els.stage.className = 'stage state-' + mode;

    if (mode === 'open') {
      els.envSvg.setAttribute('viewBox', '0 -190 580 610');
      els.flapOpen.removeAttribute('display');
      els.flapTorn.setAttribute('display', 'none');
      els.flapClosed.setAttribute('display', 'none');
      els.letterSheet.removeAttribute('display');
      els.letterSheet.removeAttribute('transform');
      els.ruledLine.removeAttribute('display');
      els.sealedWax.setAttribute('display', 'none');
      els.waxHalves.setAttribute('display', 'none');
      els.pmLinear.setAttribute('display', 'none');
      els.pmLockup.setAttribute('display', lockupSelection ? '' : 'none');
      if (lockupSelection) {
        els.pmLockupDate.textContent = fmtDate(lockupSelection.unlockAt);
        els.pmLockupExtra.textContent = lockupSelection.extraCount > 0 ? 'and ' + lockupSelection.extraCount + ' later dates' : '';
      }
      var fastTxt = conditionMode === 'demo_30s' ? 'Switch to 12 ledgers (60s)' : 'Try 6 ledgers (30s)';
      els.subLine.innerHTML = lockupSelection
        ? 'Opens on lockup ' + fmtDate(lockupSelection.unlockAt) + ' <span class="sep">&middot;</span> <button type="button" id="actReset">Use 12 ledgers</button>'
        : '<button type="button" id="actLockup">Open it on my lockup date instead</button> <span class="sep">&middot;</span> <button type="button" id="actFast">' + fastTxt + '</button>';
      var bLock = document.getElementById('actLockup');
      if (bLock) bLock.onclick = function () { els.ledgerLine.hidden = true; els.lockupBar.hidden = false; els.lockupKeyInput.focus(); };
      var bFast = document.getElementById('actFast');
      if (bFast) bFast.onclick = function () {
        conditionMode = conditionMode === 'demo_30s' ? 'demo_60s' : 'demo_30s';
        els.deskNotice.textContent = conditionMode === 'demo_30s' ? 'Fast mode: opens in 6 ledgers (30s).' : 'Standard mode: opens in 12 ledgers (60s).';
        render();
      };
      var bRes = document.getElementById('actReset');
      if (bRes) bRes.onclick = function () { lockupSelection = null; conditionMode = 'demo_60s'; render(); };
      els.sampleAside.classList.remove('hidden-sample');
      els.sampleNote.classList.remove('hidden-sample');
    } else if (mode === 'sealed') {
      els.sampleAside.classList.add('hidden-sample');
      els.sampleNote.classList.add('hidden-sample');
      els.envSvg.setAttribute('viewBox', '0 -190 580 610');
      els.flapOpen.setAttribute('display', 'none');
      els.flapTorn.setAttribute('display', 'none');
      els.flapClosed.removeAttribute('display');
      els.letterSheet.setAttribute('display', 'none');
      els.sealedWax.removeAttribute('display');
      els.waxHalves.setAttribute('display', 'none');

      var seed = parseInt(activeLetter.sealedLedgerHash.slice(0, 8), 16) || 3;
      var shown = 0;
      var leftText = 'Waiting for Pi Mainnet';
      if (activeLetter.targetLedger != null && latestLedger) {
        var total = Math.max(1, activeLetter.targetLedger - activeLetter.sealedLedger);
        var elapsed = Math.max(0, latestLedger.sequence - activeLetter.sealedLedger);
        shown = Math.min(12, Math.floor((elapsed / total) * 12));
        var left = Math.max(0, activeLetter.targetLedger - latestLedger.sequence);
        leftText = left === 1 ? '1 ledger to go' : fmtNum(left) + ' ledgers to go';
      } else if (activeLetter.unlockAt) {
        leftText = 'Opens ' + fmtDate(activeLetter.unlockAt);
      }
      drawCracks(els.sealedCracks, seed, shown);
      if (activeLetter.type === 'lockup') {
        els.pmLinear.setAttribute('display', 'none');
        els.pmLockup.removeAttribute('display');
        els.pmLockupDate.textContent = fmtDate(activeLetter.unlockAt);
      } else {
        els.pmLockup.setAttribute('display', 'none');
        els.pmLinear.removeAttribute('display');
        els.pmN.textContent = fmtNum(activeLetter.sealedLedger);
        els.pmTargetLine.innerHTML = 'Opens at ledger <tspan class="pm-num">' + fmtNum(activeLetter.targetLedger) + '</tspan>';
      }
      els.subLine.innerHTML = leftText + ' <span class="sep">&middot;</span> <button type="button" id="actTear">Tear it open early</button>';
      document.getElementById('actTear').onclick = function () { els.tearModal.hidden = false; };
    } else {
      var isBroken = mode === 'broken';
      var bSeed = parseInt(activeLetter.sealedLedgerHash.slice(0, 8), 16) || 3;
      els.sampleAside.classList.add('hidden-sample');
      els.sampleNote.classList.add('hidden-sample');
      els.envSvg.setAttribute('viewBox', '0 -300 580 720');
      els.flapClosed.setAttribute('display', 'none');
      els.letterSheet.removeAttribute('display');
      els.letterSheet.setAttribute('transform', 'translate(0 -150)');
      els.ruledLine.setAttribute('display', 'none');
      els.pmLinear.setAttribute('display', 'none');
      els.pmLockup.setAttribute('display', 'none');
      els.sealedWax.setAttribute('display', 'none');
      if (isBroken) {
        els.flapOpen.setAttribute('display', 'none');
        els.flapTorn.removeAttribute('display');
        els.flapTornPath.setAttribute('d', buildTornFlapPath(bSeed));
        els.waxHalves.setAttribute('display', 'none');
      } else {
        els.flapOpen.removeAttribute('display');
        els.flapTorn.setAttribute('display', 'none');
        els.waxHalves.removeAttribute('display');
        var cm = cracks(bSeed, 12).map(function (d) { return '<path d="' + d + '" fill="none" stroke="#3A080C" stroke-width="1.5"/>'; }).join('');
        els.cracksL.innerHTML = cm; els.cracksR.innerHTML = cm;
      }
      els.letterBody.textContent = activeLetter.body;
      if (isBroken) {
        els.letterProof.innerHTML = 'Sealed at ledger <b>' + fmtNum(activeLetter.sealedLedger) + '</b>. Original fingerprint: <code>sha-256 ' + shortHash(activeLetter.sha256) + '</code>.';
        els.letterTearLine.hidden = false;
        els.letterTearLine.textContent = 'Torn open at ledger ' + fmtNum(activeLetter.brokenLedger) + '.';
      } else {
        els.letterProof.innerHTML = 'Sealed at ledger <b>' + fmtNum(activeLetter.sealedLedger) + '</b>. Unsealed by Pi Mainnet at ledger <b>' + fmtNum(activeLetter.unlockedLedger) + '</b>. Not a word changed since: <code>sha-256 ' + shortHash(activeLetter.sha256) + '</code>.';
        els.letterTearLine.hidden = true;
      }
      els.subLine.innerHTML = '<button type="button" id="actAgain">Seal another</button>';
      document.getElementById('actAgain').onclick = function () { activeLetter = null; els.line.value = ''; render(); els.line.focus(); };
    }

    updateLedgerLine();
    if (latestLedger && mode === 'open') {
      if (!sampleTarget || latestLedger.sequence >= sampleTarget) {
        sampleTarget = latestLedger.sequence + 6;
        sampleSeed = parseInt(latestLedger.hash.slice(0, 8), 16) || 7;
      }
      var sLeft = Math.max(1, sampleTarget - latestLedger.sequence);
      els.sampleLeft.textContent = String(sLeft);
      els.sampleM.textContent = fmtNum(sampleTarget);
      drawCracks(els.sampleCracks, sampleSeed, Math.max(1, Math.min(11, 12 - sLeft)));
    } else {
      drawCracks(els.sampleCracks, sampleSeed, 6);
    }
  }

  async function pollHorizon() {
    try {
      var res = await fetch(HORIZON + '/ledgers?order=desc&limit=1', { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      var data = await res.json();
      var rec = data && data._embedded && data._embedded.records && data._embedded.records[0];
      if (!rec) return;
      latestLedger = {
        sequence: Number(rec.sequence),
        hash: String(rec.hash),
        closedAt: rec.closed_at,
        closedAtMs: Date.parse(rec.closed_at),
      };
      if (activeLetter && activeLetter.state === 'sealed') {
        var openByLedger = activeLetter.targetLedger != null && latestLedger.sequence >= activeLetter.targetLedger;
        var openByDate = activeLetter.unlockAt != null && latestLedger.closedAtMs >= Date.parse(activeLetter.unlockAt);
        if (openByLedger || openByDate) {
          activeLetter.state = 'unlocked';
          activeLetter.unlockedLedger = latestLedger.sequence;
        }
      }
      render();
    } catch (e) {
      updateLedgerLine();
    }
  }

  // Hold to seal 2s
  var holding = false, holdStart = 0, rafId = null;
  function stopHold() {
    if (!holding) return;
    holding = false;
    if (rafId) cancelAnimationFrame(rafId);
    els.holdWrap.classList.remove('pressing');
    els.sealBtnSvg.style.transform = 'scale(1)';
  }
  function beginHold(e) {
    if (activeLetter || holding) return;
    if (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') return;
    if (e.type === 'keydown') e.preventDefault();
    var body = els.line.value.trim();
    if (!body) { els.line.classList.add('blink-empty'); els.line.focus(); setTimeout(function () { els.line.classList.remove('blink-empty'); }, 180); return; }
    if (!latestLedger) { els.deskNotice.textContent = 'Waiting for Pi Mainnet ledger before sealing.'; return; }
    holding = true;
    holdStart = performance.now();
    els.holdWrap.classList.add('pressing');
    function tick(now) {
      if (!holding) return;
      var p = Math.min(1, (now - holdStart) / 2000);
      if (!REDUCED_MOTION) els.sealBtnSvg.style.transform = 'scale(' + (0.35 + p * 0.65).toFixed(3) + ')';
      if (p >= 1) {
        stopHold();
        void sealNow(body);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }
    rafId = requestAnimationFrame(tick);
  }
  async function sealNow(body) {
    var payload = JSON.stringify({
      body: body,
      sealedLedger: latestLedger.sequence,
      sealedLedgerHash: latestLedger.hash,
    });
    var digest = await sha256Hex(payload);
    activeLetter = {
      state: 'sealed',
      type: lockupSelection ? 'lockup' : conditionMode,
      body: body,
      sealedLedger: latestLedger.sequence,
      sealedLedgerHash: latestLedger.hash,
      targetLedger: lockupSelection ? null : latestLedger.sequence + (conditionMode === 'demo_30s' ? 6 : 12),
      unlockAt: lockupSelection ? lockupSelection.unlockAt : null,
      sha256: digest,
    };
    els.deskNotice.textContent = '';
    render();
  }

  els.sealBtn.addEventListener('pointerdown', beginHold);
  els.sealBtn.addEventListener('pointerup', stopHold);
  els.sealBtn.addEventListener('pointerleave', stopHold);
  els.sealBtn.addEventListener('keydown', beginHold);
  els.sealBtn.addEventListener('keyup', stopHold);

  els.confirmTearBtn.onclick = function () {
    if (!activeLetter || activeLetter.state !== 'sealed') return;
    activeLetter.state = 'broken_seal';
    activeLetter.brokenLedger = latestLedger ? latestLedger.sequence : activeLetter.sealedLedger;
    els.tearModal.hidden = true;
    render();
  };

  function guardSeedInput(inp, msgEl) {
    var fn = function () {
      if (SECRET_SEED_RE.test(inp.value)) {
        inp.value = '';
        if (msgEl) {
          msgEl.className = 'inline-msg warn';
          msgEl.textContent = 'That looks like a secret key. Waxfold never takes one. Paste the address that starts with G.';
        } else {
          els.deskNotice.textContent = 'That looks like a secret key. Waxfold never takes one.';
        }
      }
    };
    inp.addEventListener('input', fn);
    inp.addEventListener('paste', function () { setTimeout(fn, 0); });
  }
  guardSeedInput(els.line, null);
  guardSeedInput(els.lockupKeyInput, els.lockupMsg);

  function parsePredicateUnlockMs(pred) {
    if (!pred || typeof pred !== 'object') return null;
    if (pred.not && typeof pred.not === 'object') {
      var inner = pred.not;
      if (typeof inner.abs_before === 'string') {
        var ms1 = Date.parse(inner.abs_before);
        if (Number.isFinite(ms1)) return ms1;
      }
      if (inner.abs_before_epoch != null) {
        var sec1 = Number(inner.abs_before_epoch);
        if (Number.isFinite(sec1) && sec1 > 0) return sec1 * 1000;
      }
      return parsePredicateUnlockMs(inner);
    }
    if (typeof pred.abs_before === 'string') {
      var ms2 = Date.parse(pred.abs_before);
      if (Number.isFinite(ms2)) return ms2;
    }
    if (pred.abs_before_epoch != null) {
      var sec2 = Number(pred.abs_before_epoch);
      if (Number.isFinite(sec2) && sec2 > 0) return sec2 * 1000;
    }
    if (Array.isArray(pred.and)) {
      var bestAnd = null;
      for (var ai = 0; ai < pred.and.length; ai += 1) {
        var ams = parsePredicateUnlockMs(pred.and[ai]);
        if (ams != null && (bestAnd == null || ams > bestAnd)) bestAnd = ams;
      }
      return bestAnd;
    }
    if (Array.isArray(pred.or)) {
      var bestOr = null;
      for (var oi = 0; oi < pred.or.length; oi += 1) {
        var oms = parsePredicateUnlockMs(pred.or[oi]);
        if (oms != null && (bestOr == null || oms < bestOr)) bestOr = oms;
      }
      return bestOr;
    }
    return null;
  }

  els.lockupCancelBtn.onclick = function () { els.lockupBar.hidden = true; els.ledgerLine.hidden = false; };
  els.lockupLookupBtn.onclick = async function () {
    var k = els.lockupKeyInput.value.trim().toUpperCase();
    if (!PUBLIC_KEY_RE.test(k)) {
      els.lockupMsg.className = 'inline-msg warn';
      els.lockupMsg.textContent = 'Enter a 56-character Pi Mainnet address starting with G.';
      return;
    }
    els.lockupMsg.className = 'inline-msg';
    els.lockupMsg.textContent = 'Reading Pi Mainnet claimable balances...';
    try {
      var res = await fetch(HORIZON + '/claimable_balances?claimant=' + encodeURIComponent(k) + '&limit=50');
      var data = await res.json();
      var recs = (data && data._embedded && data._embedded.records) || [];
      var cutoffMs = latestLedger && Number.isFinite(latestLedger.closedAtMs) ? latestLedger.closedAtMs : Date.now();
      var futureMs = [];
      var pastCount = 0;
      for (var i = 0; i < recs.length; i += 1) {
        if (recs[i].asset !== 'native') continue;
        var cs = recs[i].claimants || [];
        for (var j = 0; j < cs.length; j += 1) {
          if (cs[j] && cs[j].destination === k) {
            var unlockMs = parsePredicateUnlockMs(cs[j].predicate);
            if (unlockMs != null && Number.isFinite(unlockMs)) {
              if (unlockMs > cutoffMs) {
                futureMs.push(unlockMs);
              } else {
                pastCount += 1;
              }
            }
          }
        }
      }
      futureMs.sort(function (a, b) { return a - b; });
      if (!futureMs.length) {
        els.lockupMsg.textContent = pastCount > 0
          ? 'No future lockup was found for this address (existing lockups have already passed). You can still seal it for twelve ledgers.'
          : 'No future lockup was found for this address. You can still seal it for twelve ledgers.';
        return;
      }
      lockupSelection = {
        publicKey: k,
        unlockAt: new Date(futureMs[0]).toISOString(),
        extraCount: Math.max(0, futureMs.length - 1),
      };
      els.lockupBar.hidden = true;
      els.ledgerLine.hidden = false;
      render();
    } catch (e) {
      els.lockupMsg.textContent = 'Pi Mainnet Horizon did not answer.';
    }
  };

  els.howBtn.onclick = function () { els.howModal.hidden = false; };
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.onclick = function () { var m = document.getElementById(b.getAttribute('data-close')); if (m) m.hidden = true; };
  });

  render();
  void pollHorizon();
  setInterval(function () { void pollHorizon(); }, 5000);
})();
`;

  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const standalone = indexHtml
    .replace('<a class="mark" href="/" id="wordmarkLink">', '<a class="mark" href="#" id="wordmarkLink">')
    .replace(
      '<p class="soft">Pairing a phone via SoloHost Remote? Open <a class="paper-link" href="/drop">/drop</a> on your phone to slip a photo and one line into this envelope over plain HTTP.</p>',
      '<p class="soft">Phone photo drop (/drop) is available only when running Waxfold locally on SoloHost Remote, not in this static browser preview.</p>'
    )
    .replace('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />', '')
    .replace('<link rel="stylesheet" href="/styles.css" />', `<style>\n${styles}\n</style>`)
    .replace('<script src="/app.js"></script>', `<script>\n${staticAppJs}\n</script>`);

  if (standalone.includes('href="/"') || standalone.includes('href="/drop"')) {
    throw new Error('Static preview HTML still contains root-relative links (/ or /drop).');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, 'index.html');
  fs.writeFileSync(outPath, standalone, 'utf8');
  console.log(`[build-preview] Wrote ${path.relative(ROOT, outPath)} (${standalone.length} bytes, 0 external CDN deps)`);
}

main();
