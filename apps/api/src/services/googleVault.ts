import crypto from 'node:crypto';
import { UuidSchema } from '@cianotes/shared-types';

export const AES_256_GCM_ALGO = 'aes-256-gcm' as const;
export const GCM_IV_BYTES = 12; // 96-bit random IV
export const GCM_AUTH_TAG_BYTES = 16; // 128-bit GCM auth tag
export const KEK_BYTES = 32; // 256-bit key

/** Map of integer key version -> strictly 32-byte key-encryption key (KEK). */
export type VaultKeyMap = Record<number, Buffer>;

export interface EncryptedTokenPayload {
  kekVersion: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
  authTag: Uint8Array;
}

export interface SerializedEncryptedToken {
  kekVersion: number;
  ivB64: string;
  ciphertextB64: string;
  authTagB64: string;
}

function getValidatedKey(kekVersion: number, keys: VaultKeyMap): Buffer {
  if (!Number.isInteger(kekVersion) || kekVersion <= 0) {
    throw new Error(`Invalid KEK version "${kekVersion}" (must be a positive integer)`);
  }
  const key = keys[kekVersion];
  if (!key) {
    throw new Error(`Missing encryption key for KEK version ${kekVersion}`);
  }
  if (!Buffer.isBuffer(key) || key.byteLength !== KEK_BYTES) {
    throw new Error(
      `KEK version ${kekVersion} must be a ${KEK_BYTES}-byte Buffer (received ${key?.byteLength ?? 0} bytes)`,
    );
  }
  return key;
}

function buildUserAad(userId: string): Buffer {
  const validUserId = UuidSchema.parse(userId);
  return Buffer.from(validUserId, 'utf8');
}

function decodeKeyMaterial(raw: string, varName: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const buf = Buffer.from(trimmed, 'base64');
  if (buf.byteLength !== KEK_BYTES) {
    throw new Error(
      `${varName} must decode to exactly ${KEK_BYTES} bytes (hex or base64), received ${buf.byteLength} bytes`,
    );
  }
  return buf;
}

/**
 * Loads key-versioned 32-byte KEKs from environment variables matching `GOOGLE_OAUTH_KEK_V<n>`.
 * Keeps all key material strictly server-side.
 */
export function parseVaultKeysFromEnv(env: NodeJS.ProcessEnv = process.env): VaultKeyMap {
  const keys: VaultKeyMap = {};
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    const match = /^GOOGLE_OAUTH_KEK_V(\d+)$/.exec(name);
    if (!match || !match[1]) continue;
    const version = Number.parseInt(match[1], 10);
    if (Number.isInteger(version) && version > 0) {
      keys[version] = decodeKeyMaterial(value, name);
    }
  }
  return keys;
}

/**
 * Encrypts an OAuth token for a specific user using AES-256-GCM with a random 12-byte IV,
 * 16-byte authentication tag, and UTF-8 `userId` bytes bound as Additional Authenticated Data (AAD).
 */
export function encryptTokenForUser(params: {
  userId: string;
  plaintext: string;
  kekVersion: number;
  keys: VaultKeyMap;
}): EncryptedTokenPayload {
  const key = getValidatedKey(params.kekVersion, params.keys);
  const aad = buildUserAad(params.userId);

  if (typeof params.plaintext !== 'string' || params.plaintext.length === 0) {
    throw new Error('Token plaintext must be a non-empty string');
  }

  const iv = crypto.randomBytes(GCM_IV_BYTES);
  const cipher = crypto.createCipheriv(AES_256_GCM_ALGO, key, iv, {
    authTagLength: GCM_AUTH_TAG_BYTES,
  });
  cipher.setAAD(aad);

  const ciphertext = Buffer.concat([cipher.update(params.plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  if (authTag.byteLength !== GCM_AUTH_TAG_BYTES) {
    throw new Error(`Unexpected GCM auth tag length: ${authTag.byteLength}`);
  }

  return {
    kekVersion: params.kekVersion,
    iv: new Uint8Array(iv),
    ciphertext: new Uint8Array(ciphertext),
    authTag: new Uint8Array(authTag),
  };
}

/**
 * Decrypts a user-bound AES-256-GCM OAuth token payload.
 * Fails authentication tag verification if `userId` AAD differs or any byte is tampered.
 */
export function decryptTokenForUser(params: {
  userId: string;
  encrypted: EncryptedTokenPayload;
  keys: VaultKeyMap;
}): string {
  const key = getValidatedKey(params.encrypted.kekVersion, params.keys);
  const aad = buildUserAad(params.userId);

  if (params.encrypted.iv.byteLength !== GCM_IV_BYTES) {
    throw new Error(
      `Invalid GCM IV length: expected ${GCM_IV_BYTES} bytes, received ${params.encrypted.iv.byteLength}`,
    );
  }
  if (params.encrypted.authTag.byteLength !== GCM_AUTH_TAG_BYTES) {
    throw new Error(
      `Invalid GCM auth tag length: expected ${GCM_AUTH_TAG_BYTES} bytes, received ${params.encrypted.authTag.byteLength}`,
    );
  }

  const decipher = crypto.createDecipheriv(AES_256_GCM_ALGO, key, params.encrypted.iv, {
    authTagLength: GCM_AUTH_TAG_BYTES,
  });
  decipher.setAAD(aad);
  decipher.setAuthTag(params.encrypted.authTag);

  const plaintext = Buffer.concat([
    decipher.update(params.encrypted.ciphertext),
    decipher.final(),
  ]);
  return plaintext.toString('utf8');
}

export function serializeEncryptedToken(payload: EncryptedTokenPayload): SerializedEncryptedToken {
  return {
    kekVersion: payload.kekVersion,
    ivB64: Buffer.from(payload.iv).toString('base64'),
    ciphertextB64: Buffer.from(payload.ciphertext).toString('base64'),
    authTagB64: Buffer.from(payload.authTag).toString('base64'),
  };
}

export function deserializeEncryptedToken(raw: SerializedEncryptedToken): EncryptedTokenPayload {
  return {
    kekVersion: raw.kekVersion,
    iv: new Uint8Array(Buffer.from(raw.ivB64, 'base64')),
    ciphertext: new Uint8Array(Buffer.from(raw.ciphertextB64, 'base64')),
    authTag: new Uint8Array(Buffer.from(raw.authTagB64, 'base64')),
  };
}
