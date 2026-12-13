# Waxfold Terms of Service

Effective Date: 2026-12-13

## 1. Software Provided As-Is

Waxfold is open-source, self-hosted personal software provided "as is", without warranty of any kind, express or implied. You are solely responsible for maintaining backups of your SoloHost volume and exported offline HTML archives.

## 2. Honest Paper Envelope Model

- Waxfold uses local AES-256-GCM encryption paired with the public Pi Mainnet ledger clock. It is **not** a cryptographic timelock and does not guarantee prevention of self-opening.
- Because the encryption key resides on your own computer, you may tear an envelope open early at any time; doing so permanently marks the envelope as `broken_seal`.

## 3. Non-Custodial and Non-Financial Scope

- Waxfold does not custody, transfer, swap, broker, or hold Pi or any other digital asset.
- Waxfold performs read-only queries against public Pi Mainnet Horizon endpoints only.
- Never enter secret seeds, passphrases, or private keys into Waxfold.

## 4. Local Responsibility

- You are solely responsible for the legality and safety of content you store in your own local Waxfold vault and offline HTML exports.
- Waxfold does not moderate, inspect, or have access to your local encrypted files.

## 5. Third-Party Network Availability

- Automatic ledger-clock unlocking depends on reachability of the public Pi Mainnet Horizon API. If Horizon is temporarily unreachable, Waxfold pauses automatic unlocking without fabricating ledgers and resumes once connectivity returns.
