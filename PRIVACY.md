# Waxfold Privacy Policy

Effective Date: 2026-12-13

Waxfold is designed as a local-first, zero-telemetry SoloHost application.

## 1. Data You Create Stays Local

- All letters, notes, and attached photos are encrypted locally on your machine with AES-256-GCM using a 32-byte installation key stored inside your private container volume (`${DATA_DIR}/.waxfold.key`, mode `0600`).
- Waxfold does not operate a developer backend database and transmits **0 bytes** of your letter text, titles, or photos to any developer-controlled server.
- Images selected on `/drop` or the main desk are redrawn on a local HTML canvas before saving to strip EXIF metadata (including GPS coordinates).

## 2. Outbound Network Requests

- Waxfold performs read-only `GET` requests exclusively to the public Pi Mainnet Horizon API (`https://api.mainnet.minepi.com`):
  - `/ledgers?order=desc&limit=1` to read the current Pi Mainnet ledger number and close time.
  - `/claimable_balances?claimant={G}&limit=50` only when you explicitly enter a public key starting with `G` to look up lockup release dates.
  - `/accounts/{G}/transactions?order=desc&limit=50` only when you explicitly run the optional on-chain memo verification check.
- Waxfold includes zero external analytics, zero tracking scripts, and zero third-party font or asset CDNs.

## 3. Secret Keys Are Never Accepted

- Waxfold never asks for Pi passphrases, seed phrases, or secret keys.
- Any 56-character secret key starting with `S` is blocked immediately on both the client and the local server and is never stored or logged.

## 4. SoloHost Remote Pairing

- If you access `/drop` through Pi Desktop SoloHost Remote from your paired phone, traffic travels over the SoloHost Remote connection provided by Pi Desktop. Refer to Pi Desktop SoloHost documentation for transport details of that relay.

## 5. Ephemeral Public Preview Mode

- When explicitly run with `PUBLIC_PREVIEW_READONLY=true`, Waxfold uses a short-lived HTTP-only session cookie (`wf_preview_sid`) to isolate each visitor's temporary in-memory preview envelope (automatically purged after 30 minutes of inactivity; nothing is written to disk).

## 6. Offline Archives and Deletion

- Exported `.html` archives are saved directly to your device and contain zero external network calls.
- Deleting a letter inside Waxfold or uninstalling the SoloHost volume permanently deletes its local encrypted record.
