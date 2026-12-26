-- CiaNotes Initial PostgreSQL 16+ Schema & Mandatory Tenant Isolation (FORCE RLS)
-- Source of Truth: cianotes-plan/04-cianotes-master-plan.md §4.1
-- Note: Better Auth session/verification/credential tables are managed separately
-- so `oauth_accounts` remains dedicated strictly to the encrypted Google Drive/Docs vault.

CREATE TABLE users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Encrypted Google Incremental OAuth Vault (AES-256-GCM + user_id AAD)
CREATE TABLE oauth_accounts (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  provider_account_id TEXT NOT NULL,
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  kek_version SMALLINT NOT NULL DEFAULT 1,
  refresh_token_iv BYTEA,
  refresh_token_ct BYTEA,
  refresh_token_tag BYTEA,
  access_token_iv BYTEA,
  access_token_ct BYTEA,
  access_token_tag BYTEA,
  access_token_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_account_id)
);
CREATE INDEX idx_oauth_accounts_user ON oauth_accounts (user_id);

CREATE TABLE folders (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES folders(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color_token TEXT NOT NULL DEFAULT 'stone',
  sort_index TEXT NOT NULL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_folders_user ON folders (user_id, sort_index);

CREATE TABLE notebooks (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id UUID REFERENCES folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  cover_spec JSONB NOT NULL,
  default_page_spec JSONB NOT NULL,
  last_opened_page_id UUID,
  page_count INT NOT NULL DEFAULT 1,
  drive_backup_file_id TEXT,
  is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notebooks_user_recent ON notebooks (user_id, updated_at DESC);

-- Sharded Yjs Documents: 1 meta doc + N lazy per-page docs per notebook
CREATE TABLE yjs_documents (
  doc_key TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  page_id UUID,
  state_vector BYTEA NOT NULL,
  snapshot_blob BYTEA NOT NULL CHECK (octet_length(snapshot_blob) <= 16777216),
  extracted_search_text TEXT,
  search_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', coalesce(extracted_search_text, ''))) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_yjs_docs_user_nb ON yjs_documents (user_id, notebook_id);
CREATE INDEX idx_yjs_docs_fts ON yjs_documents USING GIN (search_tsv);

-- Content-Addressed Tenant Binary Assets (Private R2/S3; SVG strictly excluded)
CREATE TABLE assets (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sha256 CHAR(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  object_key TEXT NOT NULL CHECK (object_key = 'tenants/' || user_id::text || '/blobs/' || sha256),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('application/pdf','image/png','image/jpeg','image/webp','image/gif')),
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  width_px INT,
  height_px INT,
  page_count INT,
  frame_count INT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, sha256)
);

-- Personal Sticker Drawer (Uploaded PNG/WebP/GIF + Zod-Validated StrokeGroupSticker JSON)
CREATE TABLE user_stickers (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('diagrams','stamps','labels','gifs')),
  title TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('raster','gif','stroke_group')),
  asset_sha256 CHAR(64),
  stroke_group_json JSONB,
  width_pt REAL NOT NULL,
  height_pt REAL NOT NULL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_stickers_user ON user_stickers (user_id, updated_at DESC);

-- In-Notebook Saved Review Deck (Offline-Synced Active-Recall Flashcards)
CREATE TABLE review_cards (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notebook_id UUID NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
  source_page_id UUID,
  source_rect_pt JSONB,
  snippet_asset_sha256 CHAR(64),
  card_type TEXT NOT NULL CHECK (card_type IN ('qa','cloze','formula','diagram')),
  front_markdown TEXT NOT NULL,
  back_markdown TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT '{}',
  origin TEXT NOT NULL CHECK (origin IN ('manual','gemini_lasso','gemini_study_prep')),
  srs_state TEXT NOT NULL DEFAULT 'new' CHECK (srs_state IN ('new','learning','review','relearning')),
  ease_factor REAL NOT NULL DEFAULT 2.5,
  interval_days REAL NOT NULL DEFAULT 0,
  repetitions INT NOT NULL DEFAULT 0,
  lapses INT NOT NULL DEFAULT 0,
  last_rating TEXT CHECK (last_rating IN ('again','hard','good','easy')),
  last_reviewed_at TIMESTAMPTZ,
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_review_cards_due ON review_cards (user_id, notebook_id, next_review_at);

-- Per-User Gemini Quota & Rate-Limit Ledger
CREATE TABLE ai_usage_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INT NOT NULL,
  output_tokens INT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ai_ledger_user_time ON ai_usage_ledger (user_id, created_at DESC);

-- =============================================================================
-- Mandatory Defense-in-Depth Row-Level Security (All 8 Tenant-Owned Tables)
-- Scoped per transaction via: SELECT set_config('app.current_user_id', $1, true)
-- =============================================================================

ALTER TABLE oauth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oauth_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_oauth_accounts ON oauth_accounts
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE folders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_folders ON folders
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE notebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE notebooks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_notebooks ON notebooks
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE yjs_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE yjs_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_yjs_documents ON yjs_documents
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_assets ON assets
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE user_stickers ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_stickers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_user_stickers ON user_stickers
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE review_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_review_cards ON review_cards
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

ALTER TABLE ai_usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_usage_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_ai_usage_ledger ON ai_usage_ledger
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);
