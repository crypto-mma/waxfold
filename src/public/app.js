(function () {
  const SECRET_SEED_RE = /(?:^|[^A-Z0-9])S[A-Z2-7]{55}(?:$|[^A-Z0-9])/i;
  const PUBLIC_KEY_RE = /^G[A-Z2-7]{55}$/;
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const IS_MOBILE = window.matchMedia('(max-width: 600px)').matches;

  const els = {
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
    pmM: document.getElementById('pmM'),
    pmTargetLine: document.getElementById('pmTargetLine'),
    pmLockup: document.getElementById('pmLockup'),
    pmLockupDate: document.getElementById('pmLockupDate'),
    pmLockupExtra: document.getElementById('pmLockupExtra'),
    line: document.getElementById('line'),
    draftPhoto: document.getElementById('draftPhoto'),
    draftPhotoImg: document.getElementById('draftPhotoImg'),
    removePhotoBtn: document.getElementById('removePhotoBtn'),
    photoInput: document.getElementById('photoInput'),
    holdWrap: document.getElementById('holdWrap'),
    sealBtn: document.getElementById('sealBtn'),
    sealBtnSvg: document.querySelector('#sealBtn svg'),
    holdLabel: document.getElementById('holdLabel'),
    letterBody: document.getElementById('letterBody'),
    openedPhoto: document.getElementById('openedPhoto'),
    openedPhotoImg: document.getElementById('openedPhotoImg'),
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
    dateBar: document.getElementById('dateBar'),
    dateInput: document.getElementById('dateInput'),
    dateApplyBtn: document.getElementById('dateApplyBtn'),
    dateCancelBtn: document.getElementById('dateCancelBtn'),
    dateMsg: document.getElementById('dateMsg'),
    subLine: document.getElementById('subLine'),
    deskNotice: document.getElementById('deskNotice'),
    sampleAside: document.getElementById('sampleAside'),
    sampleNote: document.getElementById('sampleNote'),
    sampleCracks: document.getElementById('sampleCracks'),
    sampleM: document.getElementById('sampleM'),
    sampleLeft: document.getElementById('sampleLeft'),
    howBtn: document.getElementById('howBtn'),
    lettersBtn: document.getElementById('lettersBtn'),
    howModal: document.getElementById('howModal'),
    tearModal: document.getElementById('tearModal'),
    confirmTearBtn: document.getElementById('confirmTearBtn'),
    anchorModal: document.getElementById('anchorModal'),
    anchorMemoTag: document.getElementById('anchorMemoTag'),
    anchorKeyInput: document.getElementById('anchorKeyInput'),
    anchorWarn: document.getElementById('anchorWarn'),
    anchorStatus: document.getElementById('anchorStatus'),
    verifyAnchorBtn: document.getElementById('verifyAnchorBtn'),
    lettersModal: document.getElementById('lettersModal'),
    lettersList: document.getElementById('lettersList'),
    newEnvelopeBtn: document.getElementById('newEnvelopeBtn'),
  };

  if (IS_MOBILE) {
    els.line.placeholder = 'Dear me, when it unlocks,';
  }

  // Deterministic PRNG & wax cracks ported directly from Waxfold design prototype
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
      return ((s ^ (s >>> 7)) >>> 0) / 4294967296;
    };
  }

  function cracks(seed, n) {
    const r = rng(seed);
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 * 1.618 + r() * 0.6;
      let x = 60 + Math.cos(a) * (6 + r() * 10);
      let y = 60 + Math.sin(a) * (6 + r() * 10);
      let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const len = 3 + Math.floor(r() * 3);
      for (let k = 0; k < len; k += 1) {
        const aa = a + (r() - 0.5) * 0.9;
        const step = 8 + r() * 9;
        x += Math.cos(aa) * step;
        y += Math.sin(aa) * step;
        d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      out.push(d);
    }
    return out;
  }

  function buildTornFlapPath(seed) {
    // Jagged torn edge across the top tip of the opened flap (40px span, 4px amp, 9px spacing)
    const r = rng(seed);
    let d = 'M2 2 L245 -148 ';
    for (let x = 250; x <= 330; x += 9) {
      const baseY = -176 + Math.abs(x - 290) * 0.65;
      const jag = (r() - 0.5) * 14;
      d += `L${x} ${(baseY + jag).toFixed(1)} `;
    }
    d += 'L578 2 Z';
    return d;
  }

  function drawCracks(groupEl, seed, shownCount, animateNewest) {
    const paths = cracks(seed, 12);
    const clamped = Math.max(0, Math.min(12, shownCount));
    groupEl.innerHTML = paths
      .slice(0, clamped)
      .map((d, idx) => {
        const isLast = animateNewest && !REDUCED_MOTION && idx === clamped - 1;
        return (
          `<path d="${d}" fill="none" stroke="#3A080C" stroke-width="1.5" stroke-linejoin="round"${
            isLast ? ' data-anim="1"' : ''
          }/>` +
          `<path d="${d}" fill="none" stroke="#D0545C" stroke-opacity=".5" stroke-width=".6" transform="translate(.9 .7)"/>`
        );
      })
      .join('');

    if (animateNewest && !REDUCED_MOTION) {
      const animPath = groupEl.querySelector('path[data-anim="1"]');
      if (animPath && typeof animPath.getTotalLength === 'function') {
        const len = animPath.getTotalLength();
        animPath.style.strokeDasharray = `${len}`;
        animPath.style.strokeDashoffset = `${len}`;
        animPath.getBoundingClientRect();
        animPath.style.transition = 'stroke-dashoffset 400ms cubic-bezier(.23,1,.32,1)';
        animPath.style.strokeDashoffset = '0';
      }
    }
  }

  function fmtNum(n) {
    return Number.isFinite(Number(n)) ? Number(n).toLocaleString('en-US') : '...';
  }

  function shortHash(hex) {
    const s = String(hex || '');
    return s.length > 12 ? `${s.slice(0, 4)}...${s.slice(-4)}` : s;
  }

  function fmtDayMonthYear(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function hasSecretSeed(text) {
    return SECRET_SEED_RE.test(String(text || '').trim());
  }

  // Application state
  const state = {
    config: { previewMode: true, publicPreviewReadonly: false, defaultPublicKey: '', pollIntervalSeconds: 5 },
    clock: { pollStatus: 'starting', latestLedger: null },
    letters: [],
    activeLetterId: null, // null = composing new envelope
    viewMode: 'open', // 'open' | 'sealed' | 'opened' | 'broken'
    conditionMode: 'demo_60s', // 'demo_60s' | 'demo_30s' | 'lockup' | 'date'
    lockupSelection: null, // { publicKey, unlockAt, claimableBalanceId, amount, extraCount }
    customDateIso: null,
    draftPhoto: null, // { mimeType, dataBase64, filename, dropId? }
    seenDropIds: new Set(),
    lastRenderedLedgerSeq: null,
    lastCrackCount: 0,
    bootTimeMs: Date.now(),
    sampleTargetLedger: null,
    sampleSeed: 7,
    userHasSealedThisVisit: false,
  };

  function showDeskNotice(msg) {
    els.deskNotice.textContent = msg || '';
  }

  function getActiveLetter() {
    if (!state.activeLetterId) return null;
    return state.letters.find((l) => l.id === state.activeLetterId) || null;
  }

  function computeCrackCount(letter, latestLedger) {
    if (!letter) return 0;
    if (letter.state === 'unlocked') return 12;
    const cond = letter.unlockCondition;
    if (cond.targetLedger != null && latestLedger) {
      const total = Math.max(1, cond.targetLedger - letter.sealedLedger);
      const elapsed = Math.max(0, latestLedger.sequence - letter.sealedLedger);
      // In 6-ledger fast mode, advance 2 cracks per ledger so all 12 complete by unlock
      return Math.min(12, Math.floor((elapsed / total) * 12));
    }
    if (cond.unlockAt && latestLedger) {
      const startMs = Date.parse(letter.sealedAt);
      const endMs = Date.parse(cond.unlockAt);
      const nowMs = latestLedger.closedAtMs;
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
        const frac = Math.max(0, Math.min(1, (nowMs - startMs) / (endMs - startMs)));
        return Math.min(12, Math.floor(frac * 12));
      }
    }
    return 0;
  }

  function updateSampleEnvelope(latestLedger) {
    if (state.viewMode !== 'open' || state.userHasSealedThisVisit) {
      els.sampleAside.classList.add('hidden-sample');
      els.sampleNote.classList.add('hidden-sample');
      return;
    }
    els.sampleAside.classList.remove('hidden-sample');
    els.sampleNote.classList.remove('hidden-sample');

    if (!latestLedger) {
      drawCracks(els.sampleCracks, state.sampleSeed, 6, false);
      els.sampleLeft.textContent = '6';
      els.sampleM.textContent = '...';
      return;
    }

    if (!state.sampleTargetLedger || latestLedger.sequence >= state.sampleTargetLedger) {
      state.sampleTargetLedger = latestLedger.sequence + 6;
      state.sampleSeed = Number.parseInt(latestLedger.hash.slice(0, 8), 16) || 7;
    }
    const left = Math.max(1, state.sampleTargetLedger - latestLedger.sequence);
    const shownCracks = Math.max(1, Math.min(11, 12 - left));
    els.sampleLeft.textContent = String(left);
    els.sampleM.textContent = fmtNum(state.sampleTargetLedger);
    drawCracks(els.sampleCracks, state.sampleSeed, shownCracks, true);
  }

  function renderLedgerLine() {
    const latest = state.clock.latestLedger;
    const isNewSeq = latest && state.lastRenderedLedgerSeq !== latest.sequence;

    if (latest) {
      els.ledgerDot.classList.remove('waiting');
      if (isNewSeq && !REDUCED_MOTION) {
        els.ledgerDot.classList.remove('pulse');
        void els.ledgerDot.offsetWidth;
        els.ledgerDot.classList.add('pulse');
      }
      if (state.clock.pollStatus === 'offline') {
        els.ledgerText.innerHTML = `Pi Mainnet isn't answering. Last closed ledger <b>${fmtNum(latest.sequence)}</b>.`;
      } else {
        els.ledgerText.innerHTML = `Pi Mainnet closed ledger <b>${fmtNum(latest.sequence)}</b>`;
      }
      state.lastRenderedLedgerSeq = latest.sequence;
    } else {
      els.ledgerDot.classList.add('waiting');
      const waitedMs = Date.now() - state.bootTimeMs;
      if (waitedMs > 10000 || state.clock.pollStatus === 'offline') {
        els.ledgerText.textContent = "Pi Mainnet isn't answering. Your letter is safe here; sealing waits until it does.";
      } else {
        els.ledgerText.textContent = 'Waiting for the next Pi Mainnet ledger...';
      }
    }
  }

  function renderStage() {
    const letter = getActiveLetter();
    const latest = state.clock.latestLedger;

    if (!letter) {
      state.viewMode = 'open';
    } else if (letter.state === 'sealed') {
      state.viewMode = 'sealed';
    } else if (letter.state === 'broken_seal') {
      state.viewMode = 'broken';
    } else {
      state.viewMode = 'opened';
    }

    els.stage.className = `stage state-${state.viewMode}`;

    // Top-right Letters drawer button (only shown if vault has at least 1 non-hidden envelope)
    if (state.letters.length > 0) {
      els.lettersBtn.hidden = false;
      els.lettersBtn.textContent = `Letters (${state.letters.length})`;
    } else {
      els.lettersBtn.hidden = true;
    }

    if (state.viewMode === 'open') {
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
      els.pmLockup.setAttribute('display', 'none');

      // Show circular lockup stamp preview if user selected a real lockup condition
      if (state.conditionMode === 'lockup' && state.lockupSelection) {
        els.pmLockup.removeAttribute('display');
        els.pmLockupDate.textContent = fmtDayMonthYear(state.lockupSelection.unlockAt);
        els.pmLockupExtra.textContent =
          state.lockupSelection.extraCount > 0 ? `and ${state.lockupSelection.extraCount} later dates` : '';
      }

      // Draft photo preview
      if (state.draftPhoto) {
        els.draftPhoto.hidden = false;
        els.draftPhotoImg.src = `data:${state.draftPhoto.mimeType};base64,${state.draftPhoto.dataBase64}`;
      } else {
        els.draftPhoto.hidden = true;
      }

      // Sub links for compose state (plain italic links only, zero pill badges)
      const toggleLabel =
        state.conditionMode === 'demo_30s'
          ? 'Switch to 12 ledgers (60s)'
          : 'Try 6 ledgers (30s)';
      const condSummary =
        state.conditionMode === 'lockup' && state.lockupSelection
          ? `Opens on lockup ${fmtDayMonthYear(state.lockupSelection.unlockAt)} · <button type="button" id="actResetCond">Use 12 ledgers</button>`
          : state.conditionMode === 'date' && state.customDateIso
            ? `Opens ${fmtDayMonthYear(state.customDateIso)} · <button type="button" id="actResetCond">Use 12 ledgers</button>`
            : `<button type="button" id="actLockup">Open it on my lockup date instead</button><span class="sep">&middot;</span><button type="button" id="actFastToggle">${toggleLabel}</button><span class="sep">&middot;</span><button type="button" id="actPickDate">Pick a date</button><span class="sep">&middot;</span><button type="button" id="actAddPhoto">Add photo</button>`;
      els.subLine.innerHTML = condSummary;
      bindComposeSubLinks();
    } else if (state.viewMode === 'sealed') {
      els.envSvg.setAttribute('viewBox', '0 -190 580 610');
      els.flapOpen.setAttribute('display', 'none');
      els.flapTorn.setAttribute('display', 'none');
      els.flapClosed.removeAttribute('display');
      els.letterSheet.setAttribute('display', 'none');
      els.sealedWax.removeAttribute('display');
      els.waxHalves.setAttribute('display', 'none');

      const seed = Number.parseInt(String(letter.sealedLedgerHash || '00000003').slice(0, 8), 16) || 3;
      const crackCount = computeCrackCount(letter, latest);
      const isNewCrack = crackCount > state.lastCrackCount;
      drawCracks(els.sealedCracks, seed, crackCount, isNewCrack);
      if (isNewCrack && !REDUCED_MOTION) {
        els.sealedWax.classList.remove('seal-tremor');
        void els.sealedWax.getBoundingClientRect();
        els.sealedWax.classList.add('seal-tremor');
      }
      state.lastCrackCount = crackCount;

      if (letter.unlockCondition.type === 'lockup') {
        els.pmLinear.setAttribute('display', 'none');
        els.pmLockup.removeAttribute('display');
        els.pmLockupDate.textContent = fmtDayMonthYear(letter.unlockCondition.unlockAt);
        els.pmLockupExtra.textContent = '';
      } else {
        els.pmLockup.setAttribute('display', 'none');
        els.pmLinear.removeAttribute('display');
        els.pmN.textContent = fmtNum(letter.sealedLedger);
        if (letter.unlockCondition.targetLedger != null) {
          els.pmTargetLine.innerHTML = `Opens at ledger <tspan class="pm-num">${fmtNum(letter.unlockCondition.targetLedger)}</tspan>`;
        } else {
          els.pmTargetLine.innerHTML = `Opens on <tspan class="pm-num">${fmtDayMonthYear(letter.unlockCondition.unlockAt)}</tspan>`;
        }
      }

      let remainingText = 'Waiting for Pi Mainnet';
      if (letter.unlockCondition.targetLedger != null && latest) {
        const left = Math.max(0, letter.unlockCondition.targetLedger - latest.sequence);
        remainingText = left === 1 ? '1 ledger to go' : `${fmtNum(left)} ledgers to go`;
      } else if (letter.unlockCondition.unlockAt) {
        remainingText = `Opens ${fmtDayMonthYear(letter.unlockCondition.unlockAt)}`;
      }
      els.subLine.innerHTML =
        `${remainingText}<span class="sep">&middot;</span><button type="button" id="actTear">Tear it open early</button>` +
        `<span class="sep">&middot;</span><a href="/api/letters/${encodeURIComponent(letter.id)}/export">Save receipt</a>` +
        `<span class="sep">&middot;</span><button type="button" id="actAnchor">Anchor memo</button>`;
      bindSealedSubLinks(letter);
    } else if (state.viewMode === 'opened' || state.viewMode === 'broken') {
      const isBroken = state.viewMode === 'broken';
      const seed = Number.parseInt(String(letter.sealedLedgerHash || '00000003').slice(0, 8), 16) || 3;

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
        els.flapTornPath.setAttribute('d', buildTornFlapPath(seed));
        els.waxHalves.setAttribute('display', 'none');
      } else {
        els.flapOpen.removeAttribute('display');
        els.flapTorn.setAttribute('display', 'none');
        els.waxHalves.removeAttribute('display');
        const crackMarkup = cracks(seed, 12)
          .map((d) => `<path d="${d}" fill="none" stroke="#3A080C" stroke-width="1.5"/>`)
          .join('');
        els.cracksL.innerHTML = crackMarkup;
        els.cracksR.innerHTML = crackMarkup;
      }

      els.letterBody.textContent = letter.content?.body || '';
      if (letter.content?.photo) {
        els.openedPhoto.hidden = false;
        els.openedPhotoImg.src = `data:${letter.content.photo.mimeType};base64,${letter.content.photo.dataBase64}`;
      } else {
        els.openedPhoto.hidden = true;
      }

      const anchorNote = letter.anchor
        ? ` Anchored on-chain at ledger <b>${fmtNum(letter.anchor.anchoredLedger)}</b>.`
        : '';

      if (isBroken) {
        const earlyCount =
          letter.unlockCondition.targetLedger != null && letter.brokenLedger != null
            ? Math.max(0, letter.unlockCondition.targetLedger - letter.brokenLedger)
            : null;
        els.letterProof.innerHTML =
          `Sealed at ledger <b>${fmtNum(letter.sealedLedger)}</b>. Original fingerprint: <code>sha-256 ${shortHash(letter.contentSha256)}</code>.${anchorNote}`;
        els.letterTearLine.hidden = false;
        els.letterTearLine.textContent = `Torn open at ledger ${fmtNum(letter.brokenLedger ?? 'offline')}${
          earlyCount ? `, ${fmtNum(earlyCount)} ledgers early` : ''
        }.`;
      } else {
        els.letterProof.innerHTML =
          `Sealed at ledger <b>${fmtNum(letter.sealedLedger)}</b>. Unsealed by Pi Mainnet at ledger <b>${fmtNum(letter.unlockedLedger)}</b>. ` +
          `Not a word changed since: <code>sha-256 ${shortHash(letter.contentSha256)}</code>.${anchorNote}`;
        els.letterTearLine.hidden = true;
      }

      els.subLine.innerHTML =
        `<button type="button" id="actSealAnother">Seal another</button>` +
        `<span class="sep">&middot;</span><a href="/api/letters/${encodeURIComponent(letter.id)}/export">Save as one file</a>` +
        `<span class="sep">&middot;</span><button type="button" id="actAnchor">Anchor memo</button>`;
      bindOpenedSubLinks(letter);
    }

    renderLedgerLine();
    updateSampleEnvelope(latest);
  }

  function bindComposeSubLinks() {
    const actLockup = document.getElementById('actLockup');
    const actFastToggle = document.getElementById('actFastToggle');
    const actPickDate = document.getElementById('actPickDate');
    const actAddPhoto = document.getElementById('actAddPhoto');
    const actResetCond = document.getElementById('actResetCond');

    if (actLockup) {
      actLockup.addEventListener('click', () => {
        els.ledgerLine.hidden = true;
        els.dateBar.hidden = true;
        els.lockupBar.hidden = false;
        els.lockupMsg.textContent = '';
        els.lockupMsg.className = 'inline-msg';
        if (state.config.defaultPublicKey && !els.lockupKeyInput.value) {
          els.lockupKeyInput.value = state.config.defaultPublicKey;
        }
        els.lockupKeyInput.focus();
      });
    }
    if (actFastToggle) {
      actFastToggle.addEventListener('click', () => {
        state.conditionMode = state.conditionMode === 'demo_30s' ? 'demo_60s' : 'demo_30s';
        showDeskNotice(
          state.conditionMode === 'demo_30s'
            ? 'Fast mode: opens in 6 Pi Mainnet ledgers (about 30 seconds).'
            : 'Standard mode: opens in 12 Pi Mainnet ledgers (about 60 seconds).'
        );
        renderStage();
      });
    }
    if (actPickDate) {
      actPickDate.addEventListener('click', () => {
        els.ledgerLine.hidden = true;
        els.lockupBar.hidden = true;
        els.dateBar.hidden = false;
        const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
        els.dateInput.value = tomorrow.toISOString().slice(0, 16);
        els.dateInput.focus();
      });
    }
    if (actAddPhoto) {
      actAddPhoto.addEventListener('click', () => els.photoInput.click());
    }
    if (actResetCond) {
      actResetCond.addEventListener('click', () => {
        state.conditionMode = 'demo_60s';
        state.lockupSelection = null;
        state.customDateIso = null;
        showDeskNotice('');
        renderStage();
      });
    }
  }

  function bindSealedSubLinks(letter) {
    const actTear = document.getElementById('actTear');
    const actAnchor = document.getElementById('actAnchor');
    if (actTear) {
      actTear.addEventListener('click', () => {
        els.tearModal.hidden = false;
      });
    }
    if (actAnchor) {
      actAnchor.addEventListener('click', () => openAnchorModal(letter));
    }
  }

  function bindOpenedSubLinks(letter) {
    const actSealAnother = document.getElementById('actSealAnother');
    const actAnchor = document.getElementById('actAnchor');
    if (actSealAnother) {
      actSealAnother.addEventListener('click', () => {
        state.activeLetterId = null;
        state.lastCrackCount = 0;
        state.draftPhoto = null;
        els.line.value = '';
        showDeskNotice('');
        renderStage();
        els.line.focus();
      });
    }
    if (actAnchor) {
      actAnchor.addEventListener('click', () => openAnchorModal(letter));
    }
  }

  // Client-side Zero-Secret Guard on all inputs
  function attachSecretGuard(inputEl, onBlocked) {
    const check = () => {
      if (hasSecretSeed(inputEl.value)) {
        inputEl.value = '';
        onBlocked();
      }
    };
    inputEl.addEventListener('input', check);
    inputEl.addEventListener('paste', () => setTimeout(check, 0));
  }

  attachSecretGuard(els.line, () => {
    showDeskNotice('That looks like a secret key. Waxfold never takes one.');
  });

  attachSecretGuard(els.lockupKeyInput, () => {
    els.lockupMsg.textContent =
      'That looks like a secret key. Waxfold never takes one. Paste the address that starts with G.';
    els.lockupMsg.className = 'inline-msg warn';
  });

  attachSecretGuard(els.anchorKeyInput, () => {
    els.anchorWarn.hidden = false;
    els.anchorWarn.textContent =
      'That looks like a secret key. Waxfold never takes one. Paste the address that starts with G.';
  });

  // Lockup lookup handler
  els.lockupCancelBtn.addEventListener('click', () => {
    els.lockupBar.hidden = true;
    els.ledgerLine.hidden = false;
  });

  els.lockupLookupBtn.addEventListener('click', async () => {
    const raw = els.lockupKeyInput.value.trim().toUpperCase();
    if (hasSecretSeed(raw)) {
      els.lockupKeyInput.value = '';
      els.lockupMsg.textContent =
        'That looks like a secret key. Waxfold never takes one. Paste the address that starts with G.';
      els.lockupMsg.className = 'inline-msg warn';
      return;
    }
    if (!PUBLIC_KEY_RE.test(raw)) {
      els.lockupMsg.textContent = 'Enter a 56-character Pi Mainnet address starting with G.';
      els.lockupMsg.className = 'inline-msg warn';
      return;
    }
    els.lockupMsg.className = 'inline-msg';
    els.lockupMsg.textContent = 'Reading Pi Mainnet claimable balances...';
    try {
      const res = await fetch(`/api/lockups?publicKey=${encodeURIComponent(raw)}`);
      const data = await res.json();
      if (!res.ok) {
        els.lockupMsg.className = 'inline-msg warn';
        els.lockupMsg.textContent = data.error || 'Could not read lockups from Pi Mainnet.';
        return;
      }
      const cutoffMs = state.clock.latestLedger?.closedAtMs ?? Date.now();
      const allLockups = Array.isArray(data.lockups) ? data.lockups : [];
      const futureLockups = allLockups
        .filter((l) => {
          const ms = Number.isFinite(Number(l.unlockAtMs)) ? Number(l.unlockAtMs) : Date.parse(l.unlockAt || '');
          return !l.isPast && Number.isFinite(ms) && ms > cutoffMs;
        })
        .sort((a, b) => Date.parse(a.unlockAt) - Date.parse(b.unlockAt));
      const chosen = futureLockups[0] || null;
      if (!chosen) {
        els.lockupMsg.className = 'inline-msg';
        els.lockupMsg.textContent =
          allLockups.length > 0
            ? 'No future lockup was found for this address (existing lockups have already passed). You can still seal it for twelve ledgers.'
            : 'No future lockup was found for this address. You can still seal it for twelve ledgers.';
        return;
      }
      state.conditionMode = 'lockup';
      state.lockupSelection = {
        publicKey: raw,
        unlockAt: chosen.unlockAt,
        claimableBalanceId: chosen.id,
        lockupAmount: chosen.amount,
        extraCount: Math.max(0, futureLockups.length - 1),
      };
      els.lockupBar.hidden = true;
      els.ledgerLine.hidden = false;
      showDeskNotice(`Stamped for lockup release on ${fmtDayMonthYear(chosen.unlockAt)}.`);
      renderStage();
    } catch {
      els.lockupMsg.className = 'inline-msg warn';
      els.lockupMsg.textContent = 'Pi Mainnet Horizon did not answer. Try again in a moment.';
    }
  });

  // Custom date condition handler
  els.dateCancelBtn.addEventListener('click', () => {
    els.dateBar.hidden = true;
    els.ledgerLine.hidden = false;
  });

  els.dateApplyBtn.addEventListener('click', () => {
    const val = els.dateInput.value;
    if (!val) return;
    const ms = Date.parse(val + 'Z');
    if (!Number.isFinite(ms) || ms <= Date.now()) {
      els.dateMsg.textContent = 'Pick a UTC date and time in the future.';
      return;
    }
    state.conditionMode = 'date';
    state.customDateIso = new Date(ms).toISOString();
    els.dateBar.hidden = true;
    els.ledgerLine.hidden = false;
    showDeskNotice(`Stamped to open on ${fmtDayMonthYear(state.customDateIso)} (UTC).`);
    renderStage();
  });

  // Local photo picker (resizes down to max 1600px JPEG 0.82, stripping EXIF)
  els.photoInput.addEventListener('change', async () => {
    const file = els.photoInput.files?.[0];
    if (!file) return;
    try {
      const processed = await compressImageFile(file);
      state.draftPhoto = processed;
      els.draftPhoto.classList.add('entering');
      renderStage();
      requestAnimationFrame(() => els.draftPhoto.classList.remove('entering'));
      showDeskNotice('Photo tucked into the envelope.');
    } catch (err) {
      showDeskNotice(err.message || 'Could not read image.');
    }
    els.photoInput.value = '';
  });

  els.removePhotoBtn.addEventListener('click', async () => {
    const dropId = state.draftPhoto?.dropId;
    state.draftPhoto = null;
    if (dropId) {
      await fetch(`/api/drops/${encodeURIComponent(dropId)}`, { method: 'DELETE' }).catch(() => {});
    }
    renderStage();
  });

  function compressImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported image format.'));
        img.onload = () => {
          const maxSide = 1600;
          let w = img.naturalWidth;
          let h = img.naturalHeight;
          if (w > maxSide || h > maxSide) {
            if (w >= h) {
              h = Math.round((h * maxSide) / w);
              w = maxSide;
            } else {
              w = Math.round((w * maxSide) / h);
              h = maxSide;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const b64 = dataUrl.split(',')[1];
          resolve({
            mimeType: 'image/jpeg',
            dataBase64: b64,
            filename: (file.name || 'photo.jpg').replace(/\.[^.]+$/, '.jpg'),
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // 2-second hold-to-seal choreography (mouse, touch, Space/Enter keyboard)
  let holdRaf = null;
  let holdStartMs = 0;
  let isHolding = false;
  const HOLD_DURATION_MS = 2000;

  function cancelHold() {
    if (!isHolding) return;
    isHolding = false;
    if (holdRaf) cancelAnimationFrame(holdRaf);
    holdRaf = null;
    els.holdWrap.classList.remove('pressing');
    els.sealBtnSvg.style.transform = 'scale(1)';
    els.sealBtnSvg.style.opacity = '1';
  }

  function startHold(e) {
    if (state.viewMode !== 'open' || isHolding) return;
    if (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') return;
    if (e.type === 'keydown') e.preventDefault();

    const text = els.line.value.trim();
    if (!text && !state.draftPhoto) {
      els.line.classList.add('blink-empty');
      els.line.focus();
      setTimeout(() => els.line.classList.remove('blink-empty'), 180);
      return;
    }
    if (!state.clock.latestLedger) {
      showDeskNotice("Waiting for Pi Mainnet ledger before sealing.");
      return;
    }

    isHolding = true;
    holdStartMs = performance.now();
    els.holdWrap.classList.add('pressing');

    const step = (now) => {
      if (!isHolding) return;
      const progress = Math.min(1, (now - holdStartMs) / HOLD_DURATION_MS);
      if (REDUCED_MOTION) {
        els.sealBtnSvg.style.opacity = String(0.35 + progress * 0.65);
      } else {
        // Wax pools outward from 0.35 -> 1.0 over 2000ms linear
        const scale = 0.35 + progress * 0.65;
        els.sealBtnSvg.style.transform = `scale(${scale.toFixed(3)})`;
      }
      if (progress >= 1) {
        isHolding = false;
        els.holdWrap.classList.remove('pressing');
        els.sealBtnSvg.style.transform = 'scale(1)';
        els.sealBtnSvg.style.opacity = '1';
        if (navigator.vibrate) navigator.vibrate(12);
        void performSeal();
      } else {
        holdRaf = requestAnimationFrame(step);
      }
    };
    holdRaf = requestAnimationFrame(step);
  }

  els.sealBtn.addEventListener('pointerdown', startHold);
  els.sealBtn.addEventListener('pointerup', cancelHold);
  els.sealBtn.addEventListener('pointerleave', cancelHold);
  els.sealBtn.addEventListener('pointercancel', cancelHold);
  els.sealBtn.addEventListener('keydown', startHold);
  els.sealBtn.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') cancelHold();
  });

  async function performSeal() {
    const body = els.line.value.trim();
    let unlockCondition;
    if (state.conditionMode === 'lockup' && state.lockupSelection) {
      unlockCondition = {
        type: 'lockup',
        publicKey: state.lockupSelection.publicKey,
        unlockAt: state.lockupSelection.unlockAt,
        claimableBalanceId: state.lockupSelection.claimableBalanceId,
        lockupAmount: state.lockupSelection.lockupAmount,
      };
    } else if (state.conditionMode === 'date' && state.customDateIso) {
      unlockCondition = { type: 'date', unlockAt: state.customDateIso };
    } else if (state.conditionMode === 'demo_30s') {
      unlockCondition = { type: 'demo_30s' };
    } else {
      unlockCondition = { type: 'demo_60s' };
    }

    // Play folding slide-down animation if motion allowed
    if (!REDUCED_MOTION) {
      els.letterSheet.style.transform = 'translateY(150px)';
    }

    try {
      const res = await fetch('/api/letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: body.slice(0, 64) || 'Enclosed Keepsake',
          body,
          photo: state.draftPhoto
            ? {
                mimeType: state.draftPhoto.mimeType,
                dataBase64: state.draftPhoto.dataBase64,
                filename: state.draftPhoto.filename,
              }
            : null,
          unlockCondition,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        els.letterSheet.style.transform = '';
        showDeskNotice(data.error || 'Could not seal letter.');
        return;
      }

      // Clear used drop if it came from mobile /drop
      if (state.draftPhoto?.dropId) {
        fetch(`/api/drops/${encodeURIComponent(state.draftPhoto.dropId)}`, { method: 'DELETE' }).catch(() => {});
      }

      state.userHasSealedThisVisit = true;
      state.draftPhoto = null;
      state.letters.unshift(data.letter);
      state.activeLetterId = data.letter.id;
      state.lastCrackCount = 0;
      els.letterSheet.style.transform = '';
      showDeskNotice('');
      renderStage();
    } catch {
      els.letterSheet.style.transform = '';
      showDeskNotice('Could not reach local Waxfold server.');
    }
  }

  // Force-open (tear early) handler
  els.confirmTearBtn.addEventListener('click', async () => {
    const letter = getActiveLetter();
    if (!letter) return;
    try {
      const res = await fetch(`/api/letters/${encodeURIComponent(letter.id)}/force-open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      const data = await res.json();
      if (res.ok && data.letter) {
        const idx = state.letters.findIndex((l) => l.id === data.letter.id);
        if (idx !== -1) state.letters[idx] = data.letter;
        els.tearModal.hidden = true;
        renderStage();
      }
    } catch {
      showDeskNotice('Could not tear open envelope.');
    }
  });

  // Optional anchor memo modal
  function openAnchorModal(letter) {
    els.anchorMemoTag.textContent = letter.memoTag;
    els.anchorWarn.hidden = true;
    els.anchorKeyInput.value = letter.unlockCondition?.publicKey || state.config.defaultPublicKey || '';
    els.anchorStatus.textContent = letter.anchor
      ? `Confirmed at ledger ${fmtNum(letter.anchor.anchoredLedger)} (tx ${shortHash(letter.anchor.anchoredTxHash)}).`
      : '';
    els.anchorModal.hidden = false;
  }

  els.verifyAnchorBtn.addEventListener('click', async () => {
    const letter = getActiveLetter();
    if (!letter) return;
    const key = els.anchorKeyInput.value.trim().toUpperCase();
    if (hasSecretSeed(key)) {
      els.anchorKeyInput.value = '';
      els.anchorWarn.hidden = false;
      els.anchorWarn.textContent =
        'That looks like a secret key. Waxfold never takes one. Paste the address that starts with G.';
      return;
    }
    els.anchorWarn.hidden = true;
    els.anchorStatus.textContent = 'Checking recent Pi Mainnet transactions...';
    try {
      const res = await fetch(`/api/letters/${encodeURIComponent(letter.id)}/verify-anchor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicKey: key }),
      });
      const data = await res.json();
      if (!res.ok) {
        els.anchorWarn.hidden = false;
        els.anchorWarn.textContent = data.error || 'Verification failed.';
        els.anchorStatus.textContent = '';
        return;
      }
      if (data.anchor?.found) {
        const idx = state.letters.findIndex((l) => l.id === letter.id);
        if (idx !== -1) state.letters[idx] = data.letter;
        els.anchorStatus.textContent = `Confirmed at ledger ${fmtNum(data.anchor.anchoredLedger)}.`;
        renderStage();
      } else {
        els.anchorStatus.textContent = `No matching ${letter.memoTag} memo found in the last ${data.anchor?.checkedCount || 50} transactions.`;
      }
    } catch {
      els.anchorStatus.textContent = 'Pi Mainnet Horizon did not answer.';
    }
  });

  // Modals open/close
  els.howBtn.addEventListener('click', () => {
    els.howModal.hidden = false;
  });

  els.lettersBtn.addEventListener('click', () => {
    els.lettersList.innerHTML = '';
    for (const l of state.letters) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      const label =
        l.content?.body?.slice(0, 44) ||
        (l.state === 'sealed' ? `Sealed at ledger ${fmtNum(l.sealedLedger)}` : l.id);
      btn.textContent = label;
      btn.addEventListener('click', () => {
        state.activeLetterId = l.id;
        state.lastCrackCount = 0;
        els.lettersModal.hidden = true;
        renderStage();
      });
      const meta = document.createElement('span');
      meta.textContent =
        l.state === 'unlocked'
          ? `Opened at #${fmtNum(l.unlockedLedger)}`
          : l.state === 'broken_seal'
            ? `Torn at #${fmtNum(l.brokenLedger ?? 'offline')}`
            : l.unlockCondition?.label || 'Sealed';
      li.appendChild(btn);
      li.appendChild(meta);
      els.lettersList.appendChild(li);
    }
    els.lettersModal.hidden = false;
  });

  els.newEnvelopeBtn.addEventListener('click', () => {
    state.activeLetterId = null;
    state.lastCrackCount = 0;
    els.lettersModal.hidden = true;
    renderStage();
    els.line.focus();
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close');
      const modal = document.getElementById(id);
      if (modal) modal.hidden = true;
    });
  });

  document.querySelectorAll('.sheet-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  // Polling: state & Pi Mainnet clock (every 3s) + /api/drops (every 3s)
  async function syncState(isFirstLoad) {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      state.config = data.config || state.config;
      state.clock = data.clock || state.clock;
      state.letters = data.letters || [];

      if (isFirstLoad) {
        if (state.config.previewMode && !els.line.value) {
          els.line.value = 'Dear me, buy the good coffee.';
          els.line.setSelectionRange(0, 0);
        }
        els.line.focus();
      }

      // Check incoming mobile Remote drops
      const drops = data.drops || [];
      for (const drop of drops) {
        if (state.seenDropIds.has(drop.id)) continue;
        state.seenDropIds.add(drop.id);
        if (state.viewMode === 'open') {
          if (drop.note && (!els.line.value || els.line.value === 'Dear me, buy the good coffee.')) {
            els.line.value = drop.note.slice(0, 140);
          }
          if (drop.photo) {
            state.draftPhoto = { ...drop.photo, dropId: drop.id };
            els.draftPhoto.classList.add('entering');
            requestAnimationFrame(() => els.draftPhoto.classList.remove('entering'));
          }
          showDeskNotice('Dropped in from your phone.');
        } else {
          showDeskNotice("This one's already sealed. Start a new envelope to add it.");
        }
      }

      renderStage();
    } catch {
      renderLedgerLine();
    }
  }

  void syncState(true);
  setInterval(() => void syncState(false), 3000);
})();
