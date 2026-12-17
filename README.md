# Waxfold

**A letter that Pi Mainnet opens, not you.**

- **Repository:** https://github.com/crypto-mma/waxfold
- **Live Static Preview (zero cold start):** https://crypto-mma.github.io/waxfold/
- **Container Image:** `ghcr.io/crypto-mma/waxfold:v1.0.0` (multi-arch `linux/amd64`, `linux/arm64`)
- **Privacy Policy:** https://github.com/crypto-mma/waxfold/blob/main/PRIVACY.md
- **Terms of Service:** https://github.com/crypto-mma/waxfold/blob/main/TERMS.md
- **Demo Video:** https://youtu.be/hq0NW7RHiOA (164.2s 1080p demo with Flow Ultra opening wax-seal hook, real Pi Mainnet ledgers, and offline WebCrypto self-verification)
- **SoloHost App ID:** Pending LEAD publish
- **Keyless 1-Command Verification:** `npm test` (`22/22` pass, offline) | `npm run bench` (`100/100` local suite + 200 live ledgers -> `bench/results.json`) | `npm run submit-check`

## Pi Next Hackathon Official Judging Criteria (1:1 Evidence Matrix)

| Official Criterion | Verifiable Code, Live Artifact & Benchmark Evidence |
| --- | --- |
| **1. Mainnet Listing & SoloHost Readiness** | `solohost/docker-compose.yml:1-28` (`ghcr.io/crypto-mma/waxfold:v1.0.0`, `pi.ui.primary: "true"`, `127.0.0.1:${PORT:-18450}:8080`, `waxfold_data:/data`), `solohost/config_options.yml:1-51`, non-root `Dockerfile:1-22`, SoloHost CSP guard `src/server.mjs:147-161`, zero runtime deps (`package.json:1-18`). Live preview: https://crypto-mma.github.io/waxfold/ |
| **2. Pi Utility & Ecosystem Alignment** | Live 5s Pi Mainnet Horizon ledger clock (`src/horizon.mjs:172-222`), read-only `/claimable_balances` native lockup parser (`src/horizon.mjs:7-94`, `src/horizon.mjs:247-261`), optional 23-byte `WF:` memo anchor verifier via `/accounts/{G}/transactions` (`src/vault.mjs:82-85`, `src/horizon.mjs:263-293`). Measured on 200 live ledgers (`#30316832` to `#30317031`, 50 native lockups) in `bench/results.json`. |
| **3. Technical Completeness** | AES-256-GCM local vault with `0600` 32-byte key + AAD (`src/vault.mjs:87-172`), ledger-clock unlock & permanent `broken_seal` state machine (`src/vault.mjs:460-536`), plain-HTTP Remote `/drop` (`src/server.mjs:448-501`), offline WebCrypto SHA-256 HTML export + 1-byte tamper test (`src/export-html.mjs:366-405`). Keyless repro: `npm test` (`22/22`), `npm run bench` (`100/100`, `0` disk leaks, `0` tamper misses). |
| **4. UI/UX & Navigation** | Single physical envelope & crimson wax seal UI with zero dashboard clutter (`src/public/index.html:66-120`), 2s hold-to-seal interaction (`src/public/app.js:730-788`), deterministic wax cracks ticking on live ledgers (`src/public/app.js:91-126`, `src/public/app.js:355-363`), client+server `S...` secret-seed rejection (`src/guard.mjs:40-61`, `src/public/app.js:2`, `src/public/app.js:169-171`). Demo: https://youtu.be/hq0NW7RHiOA |
| **5. Long-Term Utility** | Multi-year Pi lockup letters persist in private Docker volume `waxfold_data:/data` with atomic `0600` encrypted files (`solohost/docker-compose.yml:9-10`, `src/vault.mjs:148-210`), and single-file `.html` archives embed Source Serif 4 fonts + 0-request WebCrypto verifier (`src/export-html.mjs:9-18`, `src/export-html.mjs:366-405`) so keepsakes open and verify without SoloHost or internet. |
| **6. Uniqueness** | Non-financial personal time capsule turning Pi Mainnet's 5s ledger cadence and native lockup releases into a tactile wax-cracking keepsake with an honest `broken_seal` paper-envelope model (`src/vault.mjs:460-514`, `src/public/index.html:66-115`) and zero-custody read-only architecture (`PRIVACY.md:7-25`, `TERMS.md:9-27`). |

Waxfold is a local-first SoloHost sealed letter and time capsule powered by the live Pi Mainnet ledger clock. Write a note (and optionally tuck in a photo from your computer or paired phone), hold the crimson wax seal for two seconds, and let Pi Mainnet ledgers crack the wax one by one until the envelope opens on its own.

Zero runtime npm dependencies. Zero external CDNs. Zero secret keys.

## Why SoloHost

Pi Mainnet lockups span months or years, far longer than typical hackathon servers stay online. Letters written to your future self or family are deeply private. Running Waxfold locally in Pi Desktop SoloHost keeps every encrypted letter inside your own Docker named volume (`waxfold_data:/data`) and lets you export any envelope as a single offline self-verifying HTML archive that opens and verifies in any browser without SoloHost or internet access.

## Core Capabilities

- **Live Pi Mainnet Ledger Clock (`src/horizon.mjs`):** Polls `https://api.mainnet.minepi.com/ledgers?order=desc&limit=1` every 5 seconds with an 8-second request timeout and exponential backoff on HTTP 429/5xx or network outages. Never fabricates ledgers or triggers fake unlocks while offline.
- **AES-256-GCM Local Vault (`src/vault.mjs`):** Generates a 32-byte installation master key (`0600`) at `${DATA_DIR}/.waxfold.key` and encrypts every letter title, body, and attached photo with a random 12-byte IV and AAD bound to the envelope ID, sealing ledger, and unlock target. Plaintext never touches disk.
- **Two Unlock Conditions + Zero-Secret Guard (`src/guard.mjs`):**
  - **Pi Mainnet Lockup Date (Read-Only):** Paste a public address starting with `G` to read native lockup unlock dates from `/claimable_balances?claimant=G...&limit=50` and stamp a circular postmark onto the envelope.
  - **Ledger Number, UTC Date, or Live Demo Countdowns:** Seal for 12 ledgers (60s), 6 ledgers (30s), a specific future ledger, or a UTC date evaluated against Horizon ledger close times.
  - **Secret-Key Rejection:** Both browser inputs and server endpoints immediately reject 56-character secret seeds starting with `S` (HTTP 400) without storing or logging the input.
- **Optional On-Chain Upper-Bound Anchor (`POST /api/letters/:id/verify-anchor`):** At seal time, Waxfold derives a canonical SHA-256 fingerprint and a 23-byte memo tag (`WF:` + 20 hex chars). Optionally include that tag in any ordinary Pi Wallet transfer memo and let Waxfold confirm the anchoring ledger via read-only `/accounts/{G}/transactions` lookup. Sealing and opening work 100% without this step.
- **SoloHost Remote Mobile Drop (`/drop`):** Pair one phone via SoloHost Remote and open `/drop` to slip a resized, EXIF-stripped photo (up to 2 MB) and one line into your desktop envelope over plain HTTP (`POST /api/drop` + 3-second polling on `GET /api/drops`, no WebSocket or SSE required).
- **Single-File Offline Self-Verifying HTML Export (`GET /api/letters/:id/export`):** Exports an unlocked letter, broken-seal letter, or sealed receipt as one standalone `.html` file with embedded local Source Serif 4 fonts, zero external URLs, and a 0-request WebCrypto `SHA-256` verifier plus a 1-byte tamper simulation control.

## Scope & Limitations

Waxfold intentionally defines clear technical and operational boundaries instead of making cryptographic or custodial claims it cannot uphold:

1. **Paper envelope model, not a cryptographic timelock (`src/vault.mjs:148-169`, `src/vault.mjs:490-536`):** Because the 32-byte AES-256-GCM installation key (`${DATA_DIR}/.waxfold.key`, mode `0600`) resides on the user's own host, Waxfold does not use witness encryption, threshold decryption, or external timelock puzzles. A user can choose to tear an envelope open early (`POST /api/letters/:id/force-open`), which permanently transitions state to `broken_seal` (recording the tear timestamp, ledger, torn flap edge, and original `contentSha256`; a `broken_seal` letter can never revert to `sealed` or `unlocked`), and anyone with host filesystem access to `.waxfold.key` can decrypt local vault files.
2. **Read-only Pi Mainnet Horizon integration and zero custody (`src/horizon.mjs:172-293`, `src/guard.mjs:40-61`):** Waxfold issues only read-only `GET` requests to `https://api.mainnet.minepi.com` (`/ledgers`, `/claimable_balances`, and optional `/accounts/{G}/transactions`). It never holds funds, builds or signs transactions, or accepts private keys; 56-character `S...` secret seeds are rejected on both client and server (`HTTP 400`).
3. **Horizon reachability dependency (`src/horizon.mjs:164-222`, `src/vault.mjs:343-351`):** Sealing a letter requires at least one observed real Mainnet ledger (`HTTP 503 MAINNET_CLOCK_UNAVAILABLE` if Horizon has never responded). During network or Horizon outages, polling backs off exponentially up to 60s (`degraded` -> `offline`) and pauses automatic unlocking without fabricating ledgers; automatic unlocking resumes when Horizon returns.
4. **Static preview vs SoloHost container deployment (`preview/index.html`, `src/server.mjs:206-241`, `src/server.mjs:433-446`):** The hosted preview at `https://crypto-mma.github.io/waxfold/` is a static client-side bundle that reads live Pi Mainnet Horizon directly in the browser for zero-cold-start evaluation without disk persistence or mobile `/drop`. Persistent AES-256-GCM disk storage (`waxfold_data:/data`) and `/drop` require the SoloHost container (`ghcr.io/crypto-mma/waxfold:v1.0.0`, `PUBLIC_PREVIEW_READONLY=false`). In `PUBLIC_PREVIEW_READONLY=true` container mode, each visitor gets an isolated ephemeral in-memory vault (`wf_preview_sid`, max 10 letters, 30-minute TTL) and `/api/drop` writes return `HTTP 403`.
5. **SoloHost Remote relay boundary (`src/server.mjs:448-501`, `PRIVACY.md:26-28`):** Mobile `/drop` operates over plain HTTP (`POST /api/drop` + 3s `GET /api/drops` polling) through Pi Desktop's SoloHost Remote tunnel. Because Remote proxy internals are external to Waxfold, Waxfold makes no zero-relay transport claim across Remote pairing. Photos are resized and canvas-redrawn client-side to strip EXIF metadata and capped at 2 MB (`src/guard.mjs:11`, `src/guard.mjs:193-240`).
6. **Offline HTML archive verification scope & browser WebCrypto assumptions (`src/export-html.mjs:43-94`, `src/export-html.mjs:338-405`):** Exported `.html` files hash the embedded Base64 canonical JSON payload with `crypto.subtle.digest('SHA-256', ...)` and compare it against the embedded expected digest with zero network calls. This detects any modification to the payload bytes, but an unanchored file could still be edited consistently if both the payload and embedded expected digest are rewritten together unless compared against an externally saved digest or optional 23-byte `WF:` on-chain Pi memo transaction. In addition, `crypto.subtle` requires a secure browser context (HTTPS, `localhost`, or modern browser `file://` support); restricted environments display an explicit WebCrypto-unavailable error rather than a false pass.
7. **Local backup responsibility (`TERMS.md:5-24`):** Waxfold transmits `0` bytes of letter content to any developer server (`externalContentBytesTransmitted: 0`). Losing both the local Docker volume (`waxfold_data:/data`) and exported `.html` archives renders encrypted letters permanently unrecoverable.

## Measured Benchmarks (`bench/results.json`)

Reproduce at any time with `npm run bench` (or `make bench`). Latest verified run: `2026-12-17T14:41:13.649Z`.

| Metric | Source | Measured Value |
| --- | --- | --- |
| Pi Mainnet ledger sample | `LIVE_PI_MAINNET_HORIZON` (`#30316832` to `#30317031`, `2026-12-17T14:24:34Z` to `2026-12-17T14:41:09Z`, `n=200`) | Interval `min=5s`, `p50=5s`, `p95=5s`, `max=5s`; fetch `555.47ms` |
| `/claimable_balances?limit=50` lookup | `LIVE_PI_MAINNET_HORIZON` (3 requests, 50 records inspected) | `p50=136.16ms`, `p95=152.29ms`, `max=152.29ms`, 50 native lockup predicates observed |
| State machine, encryption, seed guard, tamper suite | `SIMULATED_DETERMINISTIC_LOCAL_SUITE` (`n=100` scenarios) | `100/100` passed (`0%` error), internal unlock/decrypt `p50=0.175ms`, `p95=0.264ms`, `max=0.42ms` |
| Security and privacy invariants | `SIMULATED_DETERMINISTIC_LOCAL_SUITE` (`n=100` scenarios) | `0` plaintext disk leaks, `0` premature unlocks, `0` `broken_seal` reversions, `0` secret seeds accepted, `0` offline tamper misses, `0` external content bytes transmitted |

## Quick Start (Local)

Requires Node.js 22+.

```sh
npm start
# Open http://127.0.0.1:18450 (desktop envelope)
# Open http://127.0.0.1:18450/drop (mobile drop page)
```

## Verification Commands

```sh
npm test                 # Unit and HTTP integration tests (node --test, 22/22 pass, offline)
npm run lint-hygiene     # Hygiene, zero-CDN, SoloHost config, and compliance checks
npm run bench            # Live Horizon + 100 deterministic local scenarios -> bench/results.json
npm run build-preview    # Generates standalone static preview/index.html
npm run submit-check     # Local contract and artifact consistency verification
```

## SoloHost Package (`solohost/`)

- Image: `ghcr.io/crypto-mma/waxfold:v1.0.0`
- UI Label: `pi.ui.primary: "true"`
- Port: `127.0.0.1:${PORT:-18450}:8080`
- Persistent Storage: plain named volume `waxfold_data:/data`
- Healthcheck: `http://127.0.0.1:8080/healthz`
- CSP Guard: In standard SoloHost mode (`PUBLIC_PREVIEW_READONLY=false`), `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options` are omitted so Pi Desktop SoloHost and Remote embed cleanly. When hosted as a public demo (`PUBLIC_PREVIEW_READONLY=true`), `frame-ancestors 'self'` is enforced and each visitor receives an isolated in-memory session (`wf_preview_sid`).
