import { sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  char,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import type { CoverSpec, DefaultPageSpec, RectPt, StrokeGroupSticker } from '@cianotes/shared-types';

const bytea = customType<{ data: Uint8Array; driverData: Buffer | Uint8Array }>({
  dataType() {
    return 'bytea';
  },
  toDriver(value: Uint8Array): Buffer {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  },
  fromDriver(value: Buffer | Uint8Array): Uint8Array {
    return value instanceof Uint8Array
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
  },
});

const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

export const TENANT_OWNED_TABLES = [
  'oauth_accounts',
  'folders',
  'notebooks',
  'yjs_documents',
  'assets',
  'user_stickers',
  'review_cards',
  'ai_usage_ledger',
] as const;

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const oauthAccounts = pgTable(
  'oauth_accounts',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    grantedScopes: text('granted_scopes').array().notNull().default(sql`'{}'::text[]`),
    kekVersion: smallint('kek_version').notNull().default(1),
    refreshTokenIv: bytea('refresh_token_iv'),
    refreshTokenCt: bytea('refresh_token_ct'),
    refreshTokenTag: bytea('refresh_token_tag'),
    accessTokenIv: bytea('access_token_iv'),
    accessTokenCt: bytea('access_token_ct'),
    accessTokenTag: bytea('access_token_tag'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_oauth_provider_account').on(table.provider, table.providerAccountId),
    index('idx_oauth_accounts_user').on(table.userId),
    check('chk_oauth_provider', sql`${table.provider} IN ('google')`),
  ],
);

export const folders = pgTable(
  'folders',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id').references((): AnyPgColumn => folders.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    colorToken: text('color_token').notNull().default('stone'),
    sortIndex: text('sort_index').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_folders_user').on(table.userId, table.sortIndex)],
);

export const notebooks = pgTable(
  'notebooks',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    coverSpec: jsonb('cover_spec').$type<CoverSpec>().notNull(),
    defaultPageSpec: jsonb('default_page_spec').$type<DefaultPageSpec>().notNull(),
    lastOpenedPageId: uuid('last_opened_page_id'),
    pageCount: integer('page_count').notNull().default(1),
    driveBackupFileId: text('drive_backup_file_id'),
    isBookmarked: boolean('is_bookmarked').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_notebooks_user_recent').on(table.userId, table.updatedAt.desc())],
);

export const yjsDocuments = pgTable(
  'yjs_documents',
  {
    docKey: text('doc_key').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notebookId: uuid('notebook_id')
      .notNull()
      .references(() => notebooks.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id'),
    stateVector: bytea('state_vector').notNull(),
    snapshotBlob: bytea('snapshot_blob').notNull(),
    extractedSearchText: text('extracted_search_text'),
    searchTsv: tsvector('search_tsv').generatedAlwaysAs(
      (): SQL => sql`to_tsvector('simple', coalesce("extracted_search_text", ''))`,
    ),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_yjs_docs_user_nb').on(table.userId, table.notebookId),
    index('idx_yjs_docs_fts').using('gin', table.searchTsv),
    check('chk_yjs_snapshot_max_bytes', sql`octet_length(${table.snapshotBlob}) <= 16777216`),
  ],
);

export const assets = pgTable(
  'assets',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sha256: char('sha256', { length: 64 }).notNull(),
    objectKey: text('object_key').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: bigint('byte_size', { mode: 'number' }).notNull(),
    widthPx: integer('width_px'),
    heightPx: integer('height_px'),
    pageCount: integer('page_count'),
    frameCount: integer('frame_count'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.sha256] }),
    check('chk_assets_sha256_hex', sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
    check(
      'chk_assets_object_key',
      sql`${table.objectKey} = 'tenants/' || ${table.userId}::text || '/blobs/' || ${table.sha256}`,
    ),
    check(
      'chk_assets_mime_allowlist',
      sql`${table.mimeType} IN ('application/pdf','image/png','image/jpeg','image/webp','image/gif')`,
    ),
    check('chk_assets_byte_size_positive', sql`${table.byteSize} > 0`),
  ],
);

export const userStickers = pgTable(
  'user_stickers',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    title: text('title').notNull(),
    kind: text('kind').notNull(),
    assetSha256: char('asset_sha256', { length: 64 }),
    strokeGroupJson: jsonb('stroke_group_json').$type<StrokeGroupSticker>(),
    widthPt: real('width_pt').notNull(),
    heightPt: real('height_pt').notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_stickers_user').on(table.userId, table.updatedAt.desc()),
    check('chk_stickers_category', sql`${table.category} IN ('diagrams','stamps','labels','gifs')`),
    check('chk_stickers_kind', sql`${table.kind} IN ('raster','gif','stroke_group')`),
  ],
);

export const reviewCards = pgTable(
  'review_cards',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notebookId: uuid('notebook_id')
      .notNull()
      .references(() => notebooks.id, { onDelete: 'cascade' }),
    sourcePageId: uuid('source_page_id'),
    sourceRectPt: jsonb('source_rect_pt').$type<RectPt>(),
    snippetAssetSha256: char('snippet_asset_sha256', { length: 64 }),
    cardType: text('card_type').notNull(),
    frontMarkdown: text('front_markdown').notNull(),
    backMarkdown: text('back_markdown').notNull(),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    origin: text('origin').notNull(),
    srsState: text('srs_state').notNull().default('new'),
    easeFactor: real('ease_factor').notNull().default(2.5),
    intervalDays: real('interval_days').notNull().default(0),
    repetitions: integer('repetitions').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    lastRating: text('last_rating'),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_review_cards_due').on(table.userId, table.notebookId, table.nextReviewAt),
    check('chk_review_card_type', sql`${table.cardType} IN ('qa','cloze','formula','diagram')`),
    check(
      'chk_review_card_origin',
      sql`${table.origin} IN ('manual','gemini_lasso','gemini_study_prep')`,
    ),
    check(
      'chk_review_srs_state',
      sql`${table.srsState} IN ('new','learning','review','relearning')`,
    ),
    check(
      'chk_review_last_rating',
      sql`${table.lastRating} IN ('again','hard','good','easy')`,
    ),
  ],
);

export const aiUsageLedger = pgTable(
  'ai_usage_ledger',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_ai_ledger_user_time').on(table.userId, table.createdAt.desc())],
);

export const schema = {
  users,
  oauthAccounts,
  folders,
  notebooks,
  yjsDocuments,
  assets,
  userStickers,
  reviewCards,
  aiUsageLedger,
};

export type UserRow = typeof users.$inferSelect;
export type OAuthAccountRow = typeof oauthAccounts.$inferSelect;
export type FolderRow = typeof folders.$inferSelect;
export type NotebookRow = typeof notebooks.$inferSelect;
export type YjsDocumentRow = typeof yjsDocuments.$inferSelect;
export type AssetRow = typeof assets.$inferSelect;
export type UserStickerRow = typeof userStickers.$inferSelect;
export type ReviewCardRow = typeof reviewCards.$inferSelect;
export type AiUsageLedgerRow = typeof aiUsageLedger.$inferSelect;
