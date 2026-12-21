# Encryption keys — owner steps

From Phase 78 the platform no longer falls back to keys written in its source code. Outside the automated tests, these settings must be present and sound, or the feature that needs them stops with a plain message naming the missing setting:

| Setting | Used for | Rule |
|---|---|---|
| `DOCUMENT_VAULT_MASTER_KEY` | Document vault and servicing evidence encryption (AES-256-GCM) | At least 32 random characters |
| `DOCUMENT_VAULT_TOKEN_SECRET` | Signing short-lived document access links | At least 32 random characters, different from the master key |
| `ENCRYPTION_MASTER_KEY` | Field encryption (PAN, account numbers) | Exactly 64 hexadecimal characters |
| `BLIND_INDEX_SALT` | Search indexes over encrypted fields | At least 16 random characters |
| `SERVICING_VAULT_KEY` (optional) | Overrides the evidence key if set | At least 32 random characters |

Placeholders (anything containing `REPLACE_WITH`, `CHANGE_ME`, `DEV_`, `EXAMPLE`, …), short values and the old built-in development values are refused.

**What happens if a setting is missing:** the server still starts, but the first action that needs the key fails. That covers document upload, evidence upload or download, document links and field encryption. The error names the setting and points here. The staff provider-status screen shows an "Encryption keys" row: configured, or which setting is missing (never the value).

Do **not** change `ENCRYPTION_MASTER_KEY` or `BLIND_INDEX_SALT` once data exists. Existing encrypted fields and indexes depend on them, and there is no re-key tool for them yet.

## 1. Generate the keys (on your Mac)

```bash
openssl rand -base64 48   # DOCUMENT_VAULT_MASTER_KEY
openssl rand -base64 48   # DOCUMENT_VAULT_TOKEN_SECRET (run again — must differ)
```

Add both lines to `.env.local`. Never commit that file, and keep a copy in your password manager. Losing the master key makes stored evidence unreadable.

```
DOCUMENT_VAULT_MASTER_KEY=<first value>
DOCUMENT_VAULT_TOKEN_SECRET=<second value>
```

If a `DOCUMENT_VAULT_MASTER_KEY` or `SERVICING_VAULT_KEY` was **ever** set before, also add the old value as `OLD_DOCUMENT_VAULT_MASTER_KEY` (or `OLD_SERVICING_VAULT_KEY`), so the re-key script can open what it protected.

## 2. Re-encrypt stored evidence (sandbox only)

Until now, servicing evidence on the sandbox was encrypted with `ENCRYPTION_MASTER_KEY`, the setting used when no vault key was set. Once `DOCUMENT_VAULT_MASTER_KEY` is set, it takes over, so existing evidence must be re-encrypted:

```bash
npx tsx scripts/ops/vault-rekey.ts           # dry run: shows counts, changes nothing
npx tsx scripts/ops/vault-rekey.ts --apply   # re-encrypts
```

The script:
- refuses unless `FINANCIAL_ENVIRONMENT=sandbox`, all 11 `LIVE_*` flags are false and `APP_ENV` is not production;
- opens each evidence object with the new key or a known previous key (old settings, `ENCRYPTION_MASTER_KEY`, the old built-in key), checks its SHA-256 and re-encrypts it under the new key, one transaction per object;
- labels each object with a fingerprint of its key (never the key), so a second run skips everything already done and a later key change is reported clearly instead of looking like tampering;
- leaves unchanged, and counts, anything it cannot open;
- writes counts-only evidence to `docs/implementation/security/vault-rekey-<time>.json`.

Then restart the dev server (`npm run dev`).

KYC document rows (`kyc_documents`) hold metadata only, with no stored file bytes, so they need no re-encryption.

## 3. Production

The production path needs a cloud KMS or HSM (status `NOT_INTEGRATED` today). Document uploads are blocked in production until that is in place.
