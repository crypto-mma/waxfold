# Waxfold

**A letter that Pi Mainnet opens, not you.**

- **Repository:** https://github.com/crypto-mma/waxfold
- **Live Static Preview (zero cold start):** https://crypto-mma.github.io/waxfold/
- **Container Image:** `ghcr.io/crypto-mma/waxfold:v1.0.0` (multi-arch `linux/amd64`, `linux/arm64`)
- **Privacy Policy:** https://github.com/crypto-mma/waxfold/blob/main/PRIVACY.md
- **Terms of Service:** https://github.com/crypto-mma/waxfold/blob/main/TERMS.md
- **Demo Video:** https://youtu.be/hq0NW7RHiOA (164.2s 1080p demo with Flow Ultra opening wax-seal hook, real Pi Mainnet ledgers, and offline WebCrypto self-verification)
- **SoloHost App ID:** Pending LEAD publish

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

## Honest Paper Envelope Model

Waxfold is a **paper envelope model**, not a cryptographic timelock:

1. **Early tear is possible and permanently marked:** Because the AES-256-GCM key lives on your own machine, you can choose to tear an envelope open early. Doing so permanently transitions the letter to `broken_seal`, recording the tear timestamp, ledger number, torn flap edge, and original `contentSha256`. A `broken_seal` letter can never revert to `sealed` or `unlocked`.
2. **SoloHost Remote relay honesty:** Because SoloHost Remote proxy internals are external to Waxfold, `/drop` uses standard plain HTTP requests and short polling rather than WebSocket/SSE, and does not claim zero-relay transport across Remote pairing.
3. **Optional on-chain memo anchor:** Including the 23-byte `WF:...` memo in a Pi Wallet transfer is optional so differences in wallet memo entry never block sealing, opening, or offline verification.

## Measured Benchmarks (`bench/results.json`)

Reproduce at any time with `npm run bench` (or `make bench`):

| Metric | Source | Measured Value |
| --- | --- | --- |
| Pi Mainnet ledger sample | `LIVE_PI_MAINNET_HORIZON` (`#30247594` to `#30247793`, `2026-12-13T14:14:44Z` to `2026-12-13T14:31:19Z`, `n=200`) | Interval `min=5s`, `p50=5s`, `p95=5s`, `max=5s`; fetch `701.57ms` |
| `/claimable_balances?limit=50` lookup | `LIVE_PI_MAINNET_HORIZON` (3 requests, 50 records inspected) | `p50=145.68ms`, `p95=146.66ms`, 50 native lockup predicates observed |
| State machine, encryption, seed guard, tamper suite | `SIMULATED_DETERMINISTIC_LOCAL_SUITE` (`n=100` scenarios) | `100/100` passed (`0%` error), internal unlock/decrypt `p50=0.257ms`, `p95=0.882ms` |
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
npm test                 # Unit and HTTP integration tests (node --test)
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
