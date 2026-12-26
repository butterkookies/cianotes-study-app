# CiaNotes — Production Backend & Tauri v2 Signing Setup Guide

This guide walks through provisioning every external secret, database policy, storage bucket, OAuth credential, AI key, and desktop signing key needed to deploy **CiaNotes** (`cianotes-study-app`) and build signed Windows/macOS installers via `.github/workflows/desktop-release.yml`.

> **Security Rule:** Keep all server secrets on your API host (or GitHub Actions Secrets for desktop signing). Never place secrets in `VITE_*` variables or commit `.key`, `.env`, or credential JSON files to git.

---

## 1. PostgreSQL 16+ & Mandatory `FORCE RLS`

CiaNotes enforces tenant isolation in PostgreSQL using `FORCE ROW LEVEL SECURITY` driven by a transaction-local `app.current_user_id` setting (`withTenantContext()` in `apps/api/src/db/rls.ts`).

### 1.1 Choose a Host
Pick any PostgreSQL 16+ provider with TLS enabled (for example **Neon**, **Supabase**, **Railway**, or self-hosted Postgres 16+). `createPgDatabase()` in `apps/api/src/db/rls.ts` enforces TLS certificate validation (`rejectUnauthorized: true`) by default on all non-loopback URLs.

### 1.2 Create a Dedicated Non-Superuser, `NOBYPASSRLS` Role
> **Critical Pitfall:** Superusers (`postgres`) and roles with `BYPASSRLS` **silently bypass `FORCE ROW LEVEL SECURITY`**. Run the schema migration as an admin/owner role, and point the API runtime `DATABASE_URL` at a restricted application role (`cianotes_app`).

Connect as your admin role via `psql` and run:

```sql
-- Replace the password with a long random value (e.g., `openssl rand -base64 32`)
CREATE ROLE cianotes_app WITH LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
```

### 1.3 Apply `0001_initial_rls.sql`
Run the initial migration as the schema owner/admin:

```bash
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/src/db/migrations/0001_initial_rls.sql
```

Grant minimum runtime privileges to `cianotes_app`:

```sql
GRANT USAGE ON SCHEMA public TO cianotes_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cianotes_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cianotes_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cianotes_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cianotes_app;
```

### 1.4 Provision Better Auth Tables Separately
`0001_initial_rls.sql` keeps `oauth_accounts` dedicated exclusively to the encrypted Google Drive/Docs vault. Let Better Auth manage its own credential/session/verification tables in the same database (or dedicated schema) using the Better Auth CLI against `apps/api/src/auth/auth.ts` (`emailAndPassword` + `socialProviders.google` only — zero banned plugins). Verify your generated auth tables do **not** collide with or alter `oauth_accounts`.

### 1.5 Verify `FORCE RLS` on All 8 Tenant Tables
Run this SQL check after migration:

```sql
SELECT relname AS table_name,
       relrowsecurity AS rls_enabled,
       relforcerowsecurity AS rls_forced
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN (
    'oauth_accounts',
    'folders',
    'notebooks',
    'yjs_documents',
    'assets',
    'user_stickers',
    'review_cards',
    'ai_usage_ledger'
  )
ORDER BY relname;
```

Expected: **8 rows**, every row showing `rls_enabled = t` and `rls_forced = t`.

Also confirm `cianotes_app` cannot bypass RLS:

```sql
SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'cianotes_app';
```

Expected: `rolsuper = f` and `rolbypassrls = f`.

---

## 2. Cloudflare R2 Private Bucket & Scoped API Token

All user PDFs, images, and GIFs are stored content-addressed under `tenants/<userId>/blobs/<sha256>` in a **private** R2 (or S3-compatible) bucket via short-lived presigned URLs (`TTL <= 300s` in `apps/api/src/assets/r2Presigner.ts`).

### 2.1 Create the Private Bucket
1. Open **Cloudflare Dashboard → R2 Object Storage → Create bucket**.
2. Name it (for example `cianotes-tenant-blobs-prod`).
3. Leave **Public Development URL (`r2.dev`)** and custom public domains **disabled**.

### 2.2 Add a Strict Bucket CORS Policy
In the bucket's **Settings → CORS Policy**, paste (replacing `https://app.cianotes.app` with your real web origin):

```json
[
  {
    "AllowedOrigins": [
      "https://app.cianotes.app",
      "tauri://localhost",
      "http://tauri.localhost"
    ],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 300
  }
]
```

*(For local development only, temporarily add `http://127.0.0.1:5173` to `AllowedOrigins`.)*

### 2.3 Create a Bucket-Scoped R2 API Token
1. Go to **R2 Object Storage → Manage R2 API Tokens → Create API token**.
2. Choose **Object Read & Write**.
3. Under **Specify bucket(s)**, select **Apply to specific buckets only** → choose `cianotes-tenant-blobs-prod`.
4. Copy the generated values into your API host environment:
   - `R2_BUCKET` = `cianotes-tenant-blobs-prod`
   - `R2_ENDPOINT` = `https://<CLOUDFLARE_ACCOUNT_ID>.r2.cloudflarestorage.com`
   - `R2_ACCESS_KEY_ID` = `<Access Key ID>`
   - `R2_SECRET_ACCESS_KEY` = `<Secret Access Key>`

---

## 3. Auth Secret, Google OAuth + Picker + KEK, and Gemini API Key

### 3.1 Better Auth Secret & Origins
`buildAuthOptions()` in `apps/api/src/auth/auth.ts` requires a `secret` of **at least 32 characters** and explicit `trustedOrigins`. Generate the secret:

```bash
openssl rand -hex 32
```

Set on your API host:
- `BETTER_AUTH_SECRET` = `<64-char hex output>`
- `BETTER_AUTH_URL` = `https://api.cianotes.app` (your deployed API origin)
- `TRUSTED_ORIGINS` = `https://app.cianotes.app,tauri://localhost,http://tauri.localhost`

### 3.2 Google Cloud Console (OAuth, Drive, Docs & Picker)
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a dedicated project for CiaNotes.
2. Go to **APIs & Services → Library** and enable:
   - **Google Drive API**
   - **Google Docs API**
   - **Google Picker API**
3. Go to **Google Auth platform → Audience / Branding** (OAuth consent screen):
   - Add app name `CiaNotes`, support email, and your production domain.
   - Under **Data Access / Scopes**, add **only** these minimal scopes:
     - `openid`
     - `email`
     - `profile`
     - `https://www.googleapis.com/auth/drive.file`
     - `https://www.googleapis.com/auth/documents`
   > **Warning:** Never add restricted scopes like `drive`, `drive.readonly`, or `drive.metadata.readonly`. `apps/api/src/services/googleOAuth.ts` explicitly rejects them (`RestrictedScopeError`).
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - **Authorized JavaScript origins:**
     - `https://app.cianotes.app`
     - `http://127.0.0.1:5173` *(dev only)*
   - **Authorized redirect URIs:**
     - `https://api.cianotes.app/api/auth/callback/google` *(Better Auth sign-in)*
     - `https://api.cianotes.app/api/integrations/google/callback` *(incremental Drive/Docs vault)*
     - `http://127.0.0.1:5173/api/integrations/google/callback` *(dev only)*
   - Record `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
   - *(Desktop note: CiaNotes' Tauri shell opens Google OAuth in the OS default browser and validates callbacks strictly against `cianotes://auth/callback` or `http://127.0.0.1:<port>/auth/callback` in `apps/desktop/src-tauri/src/oauth_guard.rs`. For desktop native loopback redirects, create a separate **Desktop app** OAuth client or relay through your HTTPS `/api/integrations/google/callback` endpoint into `cianotes://auth/callback`.)*
5. *(Optional — Google Picker UI in browser):* Under **Credentials → Create Credentials → API key**, restrict the key:
   - **API restrictions:** Restrict key → **Google Picker API** only.
   - **Application restrictions:** Websites → `https://app.cianotes.app/*` (and `http://127.0.0.1:5173/*` for dev).

### 3.3 AES-256-GCM Token Vault Key (`GOOGLE_OAUTH_KEK_V1`)
`parseVaultKeysFromEnv()` in `apps/api/src/services/googleVault.ts` loads `GOOGLE_OAUTH_KEK_V<n>` variables that decode to **exactly 32 bytes** (64 hex chars or 32-byte base64):

```bash
openssl rand -hex 32
```

Set on your API host:
- `GOOGLE_OAUTH_KEK_V1` = `<64-char hex string>`

**Zero-downtime rotation:** When rotating keys later, generate `GOOGLE_OAUTH_KEK_V2`, keep `GOOGLE_OAUTH_KEK_V1` loaded so existing rows decrypt, encrypt new writes with `kekVersion: 2`, re-encrypt old rows lazily or via batch script, and only then remove `V1`.

### 3.4 Gemini API Key (`GEMINI_API_KEY`)
1. Open [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Click **Create API key** and assign it to your CiaNotes GCP project (with billing/quotas capped to your budget).
3. Set `GEMINI_API_KEY` **strictly on the `apps/api` server** (`createDefaultGeminiClient()` in `apps/api/src/services/geminiStudy.ts`). Never expose it in `apps/web` or any `VITE_*` env var.

### 3.5 Environment Variable Summary Table

| Variable | Scope | Where to Set | Format / Constraint |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Server secret | API host | `postgres://cianotes_app:...@host/db?sslmode=require` (`NOBYPASSRLS`) |
| `R2_BUCKET` | Server config | API host | Private R2 bucket name |
| `R2_ENDPOINT` | Server config | API host | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | Server secret | API host | Bucket-scoped Object R/W token ID |
| `R2_SECRET_ACCESS_KEY` | Server secret | API host | Bucket-scoped Object R/W secret |
| `BETTER_AUTH_SECRET` | Server secret | API host | `openssl rand -hex 32` (`>= 32` chars) |
| `BETTER_AUTH_URL` | Server config | API host | `https://api.cianotes.app` |
| `TRUSTED_ORIGINS` | Server config | API host | Comma-separated origins (incl. `tauri://localhost`) |
| `GOOGLE_CLIENT_ID` | Server config | API host | OAuth 2.0 Web Client ID |
| `GOOGLE_CLIENT_SECRET` | Server secret | API host | OAuth 2.0 Web Client Secret |
| `GOOGLE_OAUTH_KEK_V1` | Server secret | API host | Exactly 32 bytes (64 hex chars or base64) |
| `GEMINI_API_KEY` | Server secret | API host | Server-only Google AI Studio key |
| `VITE_API_ORIGIN` | Public client | Web/Desktop build | `https://api.cianotes.app` (no secrets ever) |
| `VITE_GOOGLE_PICKER_API_KEY` | Public client | Web build (optional) | HTTP-referrer & Picker-API-restricted key only |
| `TAURI_SIGNING_PRIVATE_KEY` | CI secret | GitHub Actions Secrets | Contents of `~/.tauri/cianotes.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | CI secret | GitHub Actions Secrets | Password set during key generation |

---

## 4. Tauri v2 Desktop Ed25519 Signing & Release Workflow

CiaNotes builds Windows (`.msi` / `.exe`) and macOS (`.dmg`) installers on demand via `.github/workflows/desktop-release.yml`. Updater artifacts are signed with an **Ed25519 keypair**.

### 4.1 Generate the Ed25519 Keypair (Local Machine)
Run from the repo root:

```bash
mkdir -p ~/.tauri
pnpm --filter @cianotes/desktop exec tauri signer generate -w ~/.tauri/cianotes.key
```

Enter a strong password when prompted (and store it in a password manager). This creates two files:
- `~/.tauri/cianotes.key` — **PRIVATE KEY** (never commit, never share)
- `~/.tauri/cianotes.key.pub` — **PUBLIC KEY** (safe to commit into `tauri.conf.json`)

### 4.2 Embed the Public Key in `tauri.conf.json`
1. Print the public key:
   ```bash
   cat ~/.tauri/cianotes.key.pub
   ```
2. Open `apps/desktop/src-tauri/tauri.conf.json` and replace:
   ```json
   "pubkey": "REPLACE_WITH_ED25519_PUBLIC_KEY_BASE64",
   ```
   with the exact public key string printed above.
3. Confirm `plugins.updater.endpoints` matches the HTTPS URL where you will host update manifests:
   ```json
   "endpoints": [
     "https://releases.cianotes.app/{{target}}/{{arch}}/{{current_version}}"
   ]
   ```
4. Commit and push the updated `tauri.conf.json` (and verify `~/.tauri/cianotes.key` is **not** inside the repo).

### 4.3 Add Signing Secrets to GitHub Actions
1. Open your repository on GitHub → **Settings → Secrets and variables → Actions → New repository secret**.
2. Add two secrets:
   - **`TAURI_SIGNING_PRIVATE_KEY`**: Paste the **entire contents** of `~/.tauri/cianotes.key`.
   - **`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`**: Paste the exact password you chose in step 4.1.

> **Back up both the private key file and password** in your password manager/offline vault. Losing the private key prevents existing desktop installs from verifying future signed updates.

### 4.4 Trigger a Windows + macOS Desktop Build
Either:
- **Manual:** GitHub → **Actions → Desktop Release → Run workflow**, **or**
- **Tagged release:**
  ```bash
  git tag v0.1.0
  git push origin v0.1.0
  ```

When the matrix jobs finish (`windows-latest` and `macos-latest`), download the generated installers under the workflow run's **Artifacts** section:
- `cianotes-desktop-windows-latest` (`.msi`, `.exe`)
- `cianotes-desktop-macos-latest` (`.dmg`)

---

## 5. Pre-Launch Verification Checklist

- [ ] `pnpm verify` passes green (`7/7` security/anti-slop gates, `9/9` builds, `0` TS errors, all Vitest suites green).
- [ ] `rustc --test apps/desktop/src-tauri/src/oauth_guard.rs -o /tmp/oauth_guard_test && /tmp/oauth_guard_test && rm -f /tmp/oauth_guard_test` passes (`2/2`).
- [ ] PostgreSQL verification query confirms `rls_enabled = t` and `rls_forced = t` across all 8 tenant tables, and `cianotes_app` has `rolsuper = f` and `rolbypassrls = f`.
- [ ] Cloudflare R2 bucket has public access disabled, strict CORS saved, and token scoped exclusively to that bucket.
- [ ] Google OAuth consent screen contains only `openid`, `email`, `profile`, `drive.file`, and `documents` (zero restricted scopes).
- [ ] `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_KEK_V1`, `R2_SECRET_ACCESS_KEY`, and `BETTER_AUTH_SECRET` exist only on `apps/api` (never in client bundles or `VITE_*`).
- [ ] `tauri.conf.json` has your real Ed25519 `pubkey`, and GitHub Actions Secrets hold `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- [ ] `.github/workflows/desktop-release.yml` produces downloadable `.msi`/`.exe`/`.dmg` artifacts.
