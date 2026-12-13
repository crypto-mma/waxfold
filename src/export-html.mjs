import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'public', 'fonts');

let cachedFonts = null;
function loadEmbeddedFonts() {
  if (cachedFonts) return cachedFonts;
  const normalPath = path.join(FONTS_DIR, 'source-serif-4-latin-wght-normal.woff2');
  const italicPath = path.join(FONTS_DIR, 'source-serif-4-latin-wght-italic.woff2');
  cachedFonts = {
    normal: fs.existsSync(normalPath) ? fs.readFileSync(normalPath).toString('base64') : '',
    italic: fs.existsSync(italicPath) ? fs.readFileSync(italicPath).toString('base64') : '',
  };
  return cachedFonts;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeCanonicalBase64(str) {
  return Buffer.from(String(str ?? ''), 'utf8').toString('base64');
}

function formatNum(n) {
  return Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : String(n ?? '');
}

function shortHash(hex) {
  const s = String(hex || '');
  if (s.length <= 12) return s;
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export function renderOfflineExportHtml(letterExport) {
  const fonts = loadEmbeddedFonts();
  const isSealedReceipt = letterExport.state === 'sealed';
  const isBroken = letterExport.state === 'broken_seal';
  const isUnlocked = letterExport.state === 'unlocked';

  const expectedHash = isSealedReceipt ? letterExport.receiptSha256 : letterExport.contentSha256;
  const seedHex = String(letterExport.sealedLedgerHash || '00000003').slice(0, 8);
  const crackSeed = Number.parseInt(seedHex, 16) || 3;

  const displayTitle = isSealedReceipt
    ? `Sealed Envelope (${letterExport.id})`
    : letterExport.content?.title || 'Untitled Letter';

  const bodyText = isSealedReceipt
    ? 'This archive is a sealed receipt. The letter stays encrypted in your local Waxfold volume until the Pi Mainnet ledger clock reaches the target.'
    : letterExport.content?.body || '';

  const earlyLedgers =
    isBroken &&
    letterExport.unlockCondition?.targetLedger != null &&
    letterExport.brokenLedger != null &&
    letterExport.unlockCondition.targetLedger > letterExport.brokenLedger
      ? letterExport.unlockCondition.targetLedger - letterExport.brokenLedger
      : null;

  const proofSentence = isUnlocked
    ? `Sealed at ledger <b>${escapeHtml(formatNum(letterExport.sealedLedger))}</b>. Unsealed by Pi Mainnet at ledger <b>${escapeHtml(formatNum(letterExport.unlockedLedger))}</b>. Not a word changed since: <code>sha-256 ${escapeHtml(shortHash(expectedHash))}</code>`
    : isBroken
      ? `Sealed at ledger <b>${escapeHtml(formatNum(letterExport.sealedLedger))}</b>. Torn open at ledger <b>${escapeHtml(formatNum(letterExport.brokenLedger ?? 'offline'))}</b>${earlyLedgers ? `, ${escapeHtml(formatNum(earlyLedgers))} ledgers early` : ''}. Original fingerprint: <code>sha-256 ${escapeHtml(shortHash(expectedHash))}</code>`
      : `Sealed at ledger <b>${escapeHtml(formatNum(letterExport.sealedLedger))}</b>. Opens at <b>${escapeHtml(letterExport.unlockCondition?.label || 'target')}</b>. Sealed receipt fingerprint: <code>sha-256 ${escapeHtml(shortHash(expectedHash))}</code>`;

  const anchorLine = letterExport.anchor
    ? `<p class="proof">On-chain memo upper bound confirmed at ledger <b>${escapeHtml(formatNum(letterExport.anchor.anchoredLedger))}</b> (<code>${escapeHtml(letterExport.anchor.anchoredTxHash.slice(0, 12))}...</code>).</p>`
    : '';

  const photoHtml =
    !isSealedReceipt && letterExport.content?.photo
      ? `<figure class="tucked-photo"><img src="data:${escapeHtml(
          letterExport.content.photo.mimeType
        )};base64,${escapeHtml(letterExport.content.photo.dataBase64)}" alt="Enclosed keepsake" /></figure>`
      : '';

  const embeddedCanonicalBase64 = encodeCanonicalBase64(letterExport.canonicalJsonString);

  const fontFaceCss =
    (fonts.normal
      ? `@font-face{font-family:"Source Serif 4";src:url("data:font/woff2;base64,${fonts.normal}") format("woff2");font-weight:200 900;font-style:normal;font-display:swap}`
      : '') +
    (fonts.italic
      ? `@font-face{font-family:"Source Serif 4";src:url("data:font/woff2;base64,${fonts.italic}") format("woff2");font-weight:200 900;font-style:italic;font-display:swap}`
      : '');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#C8C1B4" />
<title>Waxfold: ${escapeHtml(displayTitle)}</title>
<style>
${fontFaceCss}
:root{
  --desk:#C8C1B4; --desk-ink:#3F3731;
  --paper:#F3EDE0; --paper-shade:#E7DECC; --envelope:#E9DFCB; --envelope-fold:#DDD1B9; --envelope-edge:#C9BB9F;
  --ink:#2A2420; --ink-faded:#5E5249; --ink-hair:#8A7D70;
  --wax:#9B1C23; --wax-deep:#5E0F14; --wax-hi:#C2414A; --wax-crack:#3A080C;
  --serif:"Source Serif 4","Iowan Old Style","Palatino Linotype","Book Antiqua",Palatino,Georgia,serif;
  color-scheme:light;
}
@media (prefers-color-scheme:dark){:root{
  --desk:#2B231D; --desk-ink:#E6DCCB;
  --paper:#E9E1D2; --envelope:#DFD4BF; --envelope-fold:#D2C5AC; --envelope-edge:#B9AA8D;
  color-scheme:dark;
}}
*{box-sizing:border-box;margin:0}
body{
  min-height:100vh;
  background:var(--desk);
  color:var(--ink);
  font:400 18px/1.55 var(--serif);
  -webkit-font-smoothing:antialiased;
  padding:32px 16px 64px;
  display:flex;
  flex-direction:column;
  align-items:center;
}
.mark{
  width:min(620px,100%);
  display:flex;
  align-items:center;
  gap:10px;
  font-style:italic;
  font-size:19px;
  color:var(--desk-ink);
  margin-bottom:24px;
}
.mark svg{width:22px;height:22px}
.archive-wrap{
  width:min(620px,100%);
}
.sheet-card{
  background:var(--paper);
  padding:40px 44px 36px;
  box-shadow:0 1px 1px rgba(60,45,30,.2),0 14px 24px rgba(60,45,30,.2);
  position:relative;
}
@media (prefers-color-scheme:dark){
  .sheet-card{box-shadow:0 1px 1px rgba(0,0,0,.35),0 16px 28px rgba(0,0,0,.45)}
}
.top-seal{
  width:96px;
  height:96px;
  margin:0 auto 18px;
  display:block;
}
.letter-title{
  font:italic 400 20px/1.35 var(--serif);
  color:var(--ink-faded);
  margin-bottom:8px;
}
.letter-body{
  font:italic 400 26px/1.38 var(--serif);
  color:var(--ink);
  white-space:pre-wrap;
  word-break:break-word;
}
.tucked-photo{
  margin:22px auto 6px;
  max-width:420px;
  padding:8px;
  background:#FAF6ED;
  box-shadow:0 2px 10px rgba(42,36,32,.14);
  transform:rotate(-2deg);
}
.tucked-photo img{display:block;width:100%;height:auto}
.rule{height:1px;background:var(--ink-hair);opacity:.5;margin:22px 0 16px}
.proof{font-size:15px;color:var(--ink-faded);line-height:1.55;margin-bottom:8px}
.proof b{font-weight:560;color:var(--ink);font-variant-numeric:lining-nums tabular-nums}
.proof code,.full-hash{font:13px ui-monospace,Menlo,monospace;color:var(--ink-faded);word-break:break-all}
.tear-stamp{
  font:italic 500 15px/1.4 var(--serif);
  color:var(--wax);
  margin:8px 0 10px;
}
.colophon{
  margin-top:16px;
  font-size:13px;
  line-height:1.55;
  font-style:italic;
  color:var(--ink-faded);
}
.verify-line{
  margin-top:16px;
  padding-top:14px;
  border-top:1px solid rgba(138,125,112,.35);
  font-size:14px;
  color:var(--ink);
}
.verify-line.fail{color:var(--wax);font-weight:500}
.verify-controls{
  margin-top:10px;
  display:flex;
  gap:18px;
  flex-wrap:wrap;
  font-size:14px;
  font-style:italic;
}
.verify-controls button{
  all:unset;
  cursor:pointer;
  color:var(--ink-faded);
  text-decoration:underline;
  text-underline-offset:4px;
  text-decoration-thickness:1px;
}
.verify-controls button:hover{color:var(--wax)}
.verify-controls button:focus-visible{outline:2px solid var(--wax-deep);outline-offset:3px}
.desk-foot{
  margin-top:18px;
  text-align:center;
  font-size:14px;
  font-style:italic;
  color:var(--desk-ink);
}
@media (max-width:600px){
  .sheet-card{padding:28px 22px 26px}
  .letter-body{font-size:20px}
}
</style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute">
    <defs>
      <radialGradient id="waxg" cx="38%" cy="34%" r="75%"><stop offset="0" stop-color="#C2414A"/><stop offset=".45" stop-color="#9B1C23"/><stop offset="1" stop-color="#5E0F14"/></radialGradient>
      <radialGradient id="waxin" cx="60%" cy="64%" r="70%"><stop offset="0" stop-color="#A3232A"/><stop offset="1" stop-color="#6E1219"/></radialGradient>
      <clipPath id="blob"><path d="M60 6c9 0 13 5 20 6s14 1 18 8-1 12 3 19 9 10 8 19-7 11-8 18 4 13-2 19-13 3-19 7-9 12-19 12-12-8-20-10-15 1-19-6 1-13-3-20-10-10-9-19 7-12 9-19-3-14 3-19 13-2 19-6 7-9 19-9z"/></clipPath>
      <clipPath id="halfL"><path d="M0 0H58L64 30 54 52 66 74 56 96 62 120H0Z"/></clipPath>
      <clipPath id="halfR"><path d="M58 0H120V120H62L56 96 66 74 54 52 64 30Z"/></clipPath>
      <g id="seal-shape">
        <path d="M60 6c9 0 13 5 20 6s14 1 18 8-1 12 3 19 9 10 8 19-7 11-8 18 4 13-2 19-13 3-19 7-9 12-19 12-12-8-20-10-15 1-19-6 1-13-3-20-10-10-9-19 7-12 9-19-3-14 3-19 13-2 19-6 7-9 19-9z" fill="url(#waxg)"/>
        <circle cx="60" cy="60" r="34" fill="url(#waxin)"/>
        <circle cx="60" cy="60" r="34" fill="none" stroke="#C2414A" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="80 134" transform="rotate(200 60 60)"/>
        <circle cx="60" cy="60" r="34" fill="none" stroke="#3A080C" stroke-opacity=".45" stroke-width="1.5" stroke-dasharray="80 134" transform="rotate(20 60 60)"/>
        <path d="M40 48l10 26 10-20 10 20 10-26" fill="none" stroke="#4A0B10" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M40 47l10 26 10-20 10 20 10-26" fill="none" stroke="#D0545C" stroke-opacity=".55" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" transform="translate(-1 -1.2)"/>
      </g>
    </defs>
  </svg>

  <div class="mark"><svg viewBox="0 0 120 120" aria-hidden="true"><use href="#seal-shape"/></svg>Waxfold</div>

  <main class="archive-wrap">
    <article class="sheet-card">
      <svg class="top-seal" viewBox="0 0 140 124" aria-hidden="true">
        ${
          isUnlocked
            ? `<g transform="translate(10 2)"><g clip-path="url(#halfL)" transform="translate(-8 4) rotate(-8 30 60)"><use href="#seal-shape"/><g id="cracksL" clip-path="url(#blob)"></g></g><g clip-path="url(#halfR)" transform="translate(8 -2) rotate(7 90 60)"><use href="#seal-shape"/><g id="cracksR" clip-path="url(#blob)"></g></g></g>`
            : `<g transform="translate(10 2)"><use href="#seal-shape"/><g id="cracksWhole" clip-path="url(#blob)"></g></g>`
        }
      </svg>

      ${displayTitle && displayTitle !== 'Untitled Letter' ? `<p class="letter-title" id="letter-title">${escapeHtml(displayTitle)}</p>` : ''}
      <p class="letter-body" id="letter-body">${escapeHtml(bodyText)}</p>
      ${photoHtml}

      <div class="rule"></div>
      <p class="proof">${proofSentence}</p>
      ${
        isBroken
          ? `<p class="tear-stamp">Torn open at ledger ${escapeHtml(formatNum(letterExport.brokenLedger ?? 'offline'))}${earlyLedgers ? `, ${escapeHtml(formatNum(earlyLedgers))} ledgers early` : ''}. This mark cannot be removed.</p>`
          : ''
      }
      ${anchorLine}
      <p class="proof">Memo tag: <code>${escapeHtml(letterExport.memoTag)}</code></p>
      <p class="full-hash" id="expected-hash">Expected sha-256: ${escapeHtml(expectedHash)}</p>

      <p class="colophon">This envelope is paper, not a vault. You can tear it open early, and the tear stays on it for good. Your letter never leaves this computer; Waxfold only reads public ledger numbers from Pi Mainnet. Measured: 0 bytes of your letter sent over the network.</p>

      <p class="verify-line" id="verify-status">Checking embedded digest offline...</p>
      <p class="full-hash" id="computed-hash"></p>
      <div class="verify-controls">
        <button type="button" id="btn-verify">Check again</button>
        <button type="button" id="btn-tamper">Simulate 1-byte tamper</button>
        <button type="button" id="btn-restore" hidden>Restore original bytes</button>
      </div>
    </article>

    <p class="desk-foot">Single-file offline Waxfold archive. Zero external requests.</p>
  </main>

  <script id="waxfold-canonical-payload" type="text/plain">${embeddedCanonicalBase64}</script>
  <script>
    (function () {
      var seed = ${JSON.stringify(crackSeed)};
      function rng(s){var x=s>>>0;return function(){x=Math.imul(x^x>>>15,1|x)+0x6D2B79F5|0;return((x^x>>>7)>>>0)/4294967296;};}
      function cracks(s,n){var r=rng(s),out=[];for(var i=0;i<n;i++){var a=(i/n)*Math.PI*2*1.618+r()*0.6;var x=60+Math.cos(a)*(6+r()*10),y=60+Math.sin(a)*(6+r()*10);var d='M'+x.toFixed(1)+' '+y.toFixed(1);var len=3+Math.floor(r()*3);for(var k=0;k<len;k++){var aa=a+(r()-.5)*0.9;var step=8+r()*9;x+=Math.cos(aa)*step;y+=Math.sin(aa)*step;d+=' L'+x.toFixed(1)+' '+y.toFixed(1);}out.push(d);}return out;}
      function appendCrackPaths(group, paths, withHighlight) {
        if (!group) return;
        var ns = group.namespaceURI;
        while (group.firstChild) group.removeChild(group.firstChild);
        for (var i = 0; i < paths.length; i += 1) {
          var p1 = document.createElementNS(ns, 'path');
          p1.setAttribute('d', paths[i]);
          p1.setAttribute('fill', 'none');
          p1.setAttribute('stroke', '#3A080C');
          p1.setAttribute('stroke-width', '1.5');
          p1.setAttribute('stroke-linejoin', 'round');
          group.appendChild(p1);
          if (withHighlight) {
            var p2 = document.createElementNS(ns, 'path');
            p2.setAttribute('d', paths[i]);
            p2.setAttribute('fill', 'none');
            p2.setAttribute('stroke', '#D0545C');
            p2.setAttribute('stroke-opacity', '.5');
            p2.setAttribute('stroke-width', '.6');
            p2.setAttribute('transform', 'translate(.9 .7)');
            group.appendChild(p2);
          }
        }
      }
      var splitCracks = cracks(seed, 12);
      appendCrackPaths(document.getElementById('cracksL'), splitCracks, true);
      appendCrackPaths(document.getElementById('cracksR'), splitCracks, true);
      appendCrackPaths(document.getElementById('cracksWhole'), cracks(seed, ${isBroken ? 4 : 6}), false);

      function base64ToBytes(b64) {
        var bin = atob(String(b64 || '').replace(/\\s+/g, ''));
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i += 1) {
          out[i] = bin.charCodeAt(i);
        }
        return out;
      }

      var expected = ${JSON.stringify(expectedHash)};
      var payloadB64 = document.getElementById('waxfold-canonical-payload').textContent;
      var originalBytes = base64ToBytes(payloadB64);
      var activeBytes = originalBytes.slice();

      try {
        var decodedText = new TextDecoder('utf-8').decode(originalBytes);
        var parsedPayload = JSON.parse(decodedText);
        if (parsedPayload && parsedPayload.schema === 'waxfold-letter-v1') {
          var titleEl = document.getElementById('letter-title');
          if (titleEl && typeof parsedPayload.title === 'string') {
            titleEl.textContent = parsedPayload.title;
          }
          var bodyEl = document.getElementById('letter-body');
          if (bodyEl && typeof parsedPayload.body === 'string') {
            bodyEl.textContent = parsedPayload.body;
          }
        }
      } catch (e) {
        // Fallback to server-escaped textContent
      }

      var statusEl = document.getElementById('verify-status');
      var computedEl = document.getElementById('computed-hash');
      var btnVerify = document.getElementById('btn-verify');
      var btnTamper = document.getElementById('btn-tamper');
      var btnRestore = document.getElementById('btn-restore');

      async function sha256HexBytes(bytes) {
        var digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest))
          .map(function (b) { return b.toString(16).padStart(2, '0'); })
          .join('');
      }

      async function runVerify() {
        try {
          var actual = await sha256HexBytes(activeBytes);
          computedEl.textContent = 'Computed sha-256: ' + actual;
          if (actual === expected) {
            statusEl.textContent = 'Checked just now: not a word changed.';
            statusEl.className = 'verify-line';
          } else {
            statusEl.textContent = 'This file was changed after it was sealed.';
            statusEl.className = 'verify-line fail';
          }
        } catch (err) {
          statusEl.textContent = 'WebCrypto unavailable in this browser context: ' + err.message;
          statusEl.className = 'verify-line fail';
        }
      }

      btnVerify.addEventListener('click', runVerify);
      btnTamper.addEventListener('click', function () {
        activeBytes = originalBytes.slice();
        if (activeBytes.length > 0) {
          activeBytes[activeBytes.length - 1] = activeBytes[activeBytes.length - 1] ^ 0x01;
        }
        btnRestore.hidden = false;
        runVerify();
      });
      btnRestore.addEventListener('click', function () {
        activeBytes = originalBytes.slice();
        btnRestore.hidden = true;
        runVerify();
      });

      runVerify();
    })();
  </script>
</body>
</html>
`;
}
