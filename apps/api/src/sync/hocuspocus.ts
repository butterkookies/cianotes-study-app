import {
  Server,
  type beforeHandleMessagePayload,
  type connectedPayload,
  type onAuthenticatePayload,
  type onDisconnectPayload,
  type onLoadDocumentPayload,
  type onStoreDocumentPayload,
} from '@hocuspocus/server';
import * as Y from 'yjs';
import {
  UPLOAD_LIMITS,
  UuidSchema,
  parseYjsDocKey,
  type ParsedYjsDocKey,
} from '@cianotes/shared-types';
import type { AuthenticatedSession } from '../auth/middleware.js';

export const MAX_YJS_UPDATE_BYTES = UPLOAD_LIMITS.yjsUpdateMaxBytes; // 2 MB
export const MAX_YJS_SNAPSHOT_BYTES = UPLOAD_LIMITS.yjsSnapshotMaxBytes; // 16 MB
export const SESSION_RECHECK_MS = 5 * 60 * 1000; // 5 minutes

export interface HocuspocusAuthContext {
  session: AuthenticatedSession;
  docKey: string;
  parsedDocKey: ParsedYjsDocKey;
  token: string;
  requestHeaders: Headers;
}

export interface HocuspocusDeps {
  resolveSession(request: Request, token: string): Promise<AuthenticatedSession | null>;
  verifyNotebookOwnership(userId: string, notebookId: string): Promise<boolean>;
  loadDocumentSnapshot?(userId: string, docKey: string): Promise<Uint8Array | null>;
  storeDocumentSnapshot?(payload: {
    userId: string;
    notebookId: string;
    pageId: string | null;
    docKey: string;
    stateVector: Uint8Array;
    snapshotBlob: Uint8Array;
  }): Promise<void>;
  port?: number;
  address?: string;
  quiet?: boolean;
  recheckIntervalMs?: number;
}

export interface RoomAccessInput {
  token: string;
  documentName: string;
  request?: Request;
}

export interface RoomAccessResult {
  session: AuthenticatedSession;
  docKey: string;
  parsedDocKey: ParsedYjsDocKey;
}

/**
 * Validates that a WebSocket room request has a valid authenticated session,
 * a canonical `u:{userId}:nb:{notebookId}:(meta|p:{pageId})` document key owned by that user,
 * and confirmed database notebook ownership.
 */
export async function validateRoomAccess(
  input: RoomAccessInput,
  deps: Pick<HocuspocusDeps, 'resolveSession' | 'verifyNotebookOwnership'>,
): Promise<RoomAccessResult> {
  const request = input.request ?? new Request('http://127.0.0.1/sync');
  const hasCookieHeader = Boolean(request.headers.get('cookie'));
  if (!input.token && !hasCookieHeader) {
    throw new Error('Unauthorized: missing authentication token or session cookie');
  }

  let session: AuthenticatedSession | null;
  try {
    session = await deps.resolveSession(request, input.token);
  } catch {
    throw new Error('Unauthorized: session verification failed');
  }

  if (!session) {
    throw new Error('Unauthorized: invalid or expired session');
  }

  const userId = UuidSchema.parse(session.userId);
  const parsedDocKey = parseYjsDocKey(input.documentName);

  if (parsedDocKey.userId !== userId) {
    throw new Error('Forbidden: cross-tenant room access denied');
  }

  const ownsNotebook = await deps.verifyNotebookOwnership(userId, parsedDocKey.notebookId);
  if (!ownsNotebook) {
    throw new Error('Forbidden: notebook ownership check failed');
  }

  return {
    session: { ...session, userId },
    docKey: input.documentName,
    parsedDocKey,
  };
}

export function assertYjsUpdateSize(update: Uint8Array): void {
  if (update.byteLength > MAX_YJS_UPDATE_BYTES) {
    throw new Error(
      `Yjs update frame size ${update.byteLength} exceeds maximum ${MAX_YJS_UPDATE_BYTES} bytes`,
    );
  }
}

export function assertYjsSnapshotSize(snapshot: Uint8Array): void {
  if (snapshot.byteLength > MAX_YJS_SNAPSHOT_BYTES) {
    throw new Error(
      `Yjs snapshot size ${snapshot.byteLength} exceeds maximum ${MAX_YJS_SNAPSHOT_BYTES} bytes`,
    );
  }
}

export interface RecheckableConnection {
  socketId: string;
  context: HocuspocusAuthContext;
  request: Request;
  close(event?: { code?: number; reason?: string }): void;
}

/**
 * Tracks active authenticated connections and periodically re-validates their sessions
 * (every 5 minutes by default), disconnecting expired or revoked sockets cleanly.
 */
export class SessionRecheckRegistry {
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly intervalMs: number;
  private readonly resolveSession: HocuspocusDeps['resolveSession'];

  constructor(resolveSession: HocuspocusDeps['resolveSession'], intervalMs = SESSION_RECHECK_MS) {
    this.resolveSession = resolveSession;
    this.intervalMs = intervalMs;
  }

  private timerKey(socketId: string, docKey: string): string {
    return `${socketId}\0${docKey}`;
  }

  register(connection: RecheckableConnection): void {
    const key = this.timerKey(connection.socketId, connection.context.docKey);
    this.unregister(connection.socketId, connection.context.docKey);

    const timer = setInterval(() => {
      void this.recheckOne(connection);
    }, this.intervalMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.timers.set(key, timer);
  }

  async recheckOne(connection: RecheckableConnection): Promise<boolean> {
    try {
      const current = await this.resolveSession(connection.request, connection.context.token);
      if (!current || current.userId !== connection.context.session.userId) {
        this.unregister(connection.socketId, connection.context.docKey);
        connection.close({ code: 4401, reason: 'Session expired or revoked' });
        return false;
      }
      return true;
    } catch {
      this.unregister(connection.socketId, connection.context.docKey);
      connection.close({ code: 4401, reason: 'Session re-check failed' });
      return false;
    }
  }

  unregister(socketId: string, docKey: string): void {
    const key = this.timerKey(socketId, docKey);
    const existing = this.timers.get(key);
    if (existing !== undefined) {
      clearInterval(existing);
      this.timers.delete(key);
    }
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  get activeCount(): number {
    return this.timers.size;
  }
}

export interface HocuspocusHooks {
  onAuthenticate(data: onAuthenticatePayload<HocuspocusAuthContext>): Promise<HocuspocusAuthContext>;
  connected(data: connectedPayload<HocuspocusAuthContext>): Promise<void>;
  beforeHandleMessage(data: beforeHandleMessagePayload<HocuspocusAuthContext>): Promise<void>;
  onLoadDocument(data: onLoadDocumentPayload<HocuspocusAuthContext>): Promise<void>;
  onStoreDocument(data: onStoreDocumentPayload<HocuspocusAuthContext>): Promise<void>;
  onDisconnect(data: onDisconnectPayload<HocuspocusAuthContext>): Promise<void>;
  onDestroy(): Promise<void>;
}

/**
 * Creates a hardened Hocuspocus v4.11 server with tenant-isolated rooms,
 * strict update/snapshot byte caps, and 5-minute periodic session re-validation.
 */
export function createHocuspocusServer(deps: HocuspocusDeps) {
  const recheckRegistry = new SessionRecheckRegistry(
    deps.resolveSession,
    deps.recheckIntervalMs ?? SESSION_RECHECK_MS,
  );

  const hooks: HocuspocusHooks = {
    async onAuthenticate(data) {
      const access = await validateRoomAccess(
        {
          token: data.token,
          documentName: data.documentName,
          request: data.request,
        },
        deps,
      );

      data.connectionConfig.isAuthenticated = true;
      return {
        session: access.session,
        docKey: access.docKey,
        parsedDocKey: access.parsedDocKey,
        token: data.token,
        requestHeaders: data.requestHeaders,
      };
    },

    async connected(data) {
      recheckRegistry.register(data.connection);
    },

    async beforeHandleMessage(data) {
      assertYjsUpdateSize(data.update);
    },

    async onLoadDocument(data) {
      if (!deps.loadDocumentSnapshot) return;
      const snapshot = await deps.loadDocumentSnapshot(
        data.context.session.userId,
        data.documentName,
      );
      if (snapshot && snapshot.byteLength > 0) {
        assertYjsSnapshotSize(snapshot);
        Y.applyUpdate(data.document, snapshot);
      }
    },

    async onStoreDocument(data) {
      const snapshotBlob = Y.encodeStateAsUpdate(data.document);
      assertYjsSnapshotSize(snapshotBlob);
      if (!deps.storeDocumentSnapshot) return;

      const parsed = parseYjsDocKey(data.documentName);
      if (data.lastContext && data.lastContext.session.userId !== parsed.userId) {
        throw new Error('Forbidden: mismatched tenant context during document store');
      }
      const stateVector = Y.encodeStateVector(data.document);
      await deps.storeDocumentSnapshot({
        userId: parsed.userId,
        notebookId: parsed.notebookId,
        pageId: parsed.kind === 'page' ? parsed.pageId : null,
        docKey: data.documentName,
        stateVector,
        snapshotBlob,
      });
    },

    async onDisconnect(data) {
      recheckRegistry.unregister(data.socketId, data.documentName);
    },

    async onDestroy() {
      recheckRegistry.clearAll();
    },
  };

  const server = new Server<HocuspocusAuthContext>({
    port: deps.port,
    address: deps.address,
    quiet: deps.quiet ?? true,
    maxUnauthenticatedQueueSize: MAX_YJS_UPDATE_BYTES,
    websocketOptions: {
      maxPayload: MAX_YJS_UPDATE_BYTES,
    },
    onAuthenticate: hooks.onAuthenticate,
    connected: hooks.connected,
    beforeHandleMessage: hooks.beforeHandleMessage,
    onLoadDocument: hooks.onLoadDocument,
    onStoreDocument: hooks.onStoreDocument,
    onDisconnect: hooks.onDisconnect,
    onDestroy: hooks.onDestroy,
  });

  return {
    server,
    hooks,
    recheckRegistry,
    validateMessageSize: assertYjsUpdateSize,
    validateSnapshotSize: assertYjsSnapshotSize,
    async stop(): Promise<void> {
      recheckRegistry.clearAll();
      await server.destroy();
    },
  };
}
