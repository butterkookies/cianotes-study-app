import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
  WebSocketStatus,
  type HocuspocusProviderWebsocketConfiguration,
} from '@hocuspocus/provider';
import type * as Y from 'yjs';
import { UuidSchema, YjsDocKeySchema, parseYjsDocKey } from '@cianotes/shared-types';

export type SyncStatus = 'saved' | 'offline' | 'syncing';

export const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
  saved: 'Saved',
  offline: 'Offline · Saved locally',
  syncing: 'Syncing',
};

export function syncStatusLabel(status: SyncStatus): string {
  return SYNC_STATUS_LABELS[status];
}

export interface SyncStateSnapshot {
  socketStatus: WebSocketStatus;
  attachedDocCount: number;
  syncedDocCount: number;
  totalUnsyncedChanges: number;
}

/**
 * Pure status reducer mapping multiplexed Hocuspocus socket + doc states to the
 * calm 3-state stationery indicator (`saved` | `offline` | `syncing`).
 */
export function deriveSyncStatus(snapshot: SyncStateSnapshot): SyncStatus {
  if (snapshot.socketStatus === WebSocketStatus.Disconnected) {
    return 'offline';
  }
  if (snapshot.socketStatus === WebSocketStatus.Connecting) {
    return 'syncing';
  }
  if (snapshot.totalUnsyncedChanges > 0) {
    return 'syncing';
  }
  if (snapshot.attachedDocCount > 0 && snapshot.syncedDocCount < snapshot.attachedDocCount) {
    return 'syncing';
  }
  return 'saved';
}

export interface MultiplexedSyncClientOptions {
  userId: string;
  url: string;
  websocketOptions?: Omit<Partial<HocuspocusProviderWebsocketConfiguration>, 'url'>;
  onAuthenticationFailed?: (docKey: string, reason: string) => void;
}

export interface AttachDocParams {
  docKey: string;
  doc: Y.Doc;
  token: string | (() => string) | (() => Promise<string>);
}

interface AttachedEntry {
  provider: HocuspocusProvider;
  isSynced: boolean;
  unsyncedChanges: number;
}

/**
 * Multiplexed `@hocuspocus/provider@^4.11.0` wrapper sharing a single WebSocket across
 * a user's `NotebookMetaDoc` and currently visible `PageCanvasDoc` rooms.
 */
export class MultiplexedSyncClient {
  readonly userId: string;
  readonly socket: HocuspocusProviderWebsocket;

  private readonly entries = new Map<string, AttachedEntry>();
  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private socketStatus: WebSocketStatus = WebSocketStatus.Disconnected;
  private currentStatus: SyncStatus = 'offline';

  constructor(options: MultiplexedSyncClientOptions) {
    this.userId = UuidSchema.parse(options.userId);
    this.socket = new HocuspocusProviderWebsocket({
      url: options.url,
      ...options.websocketOptions,
      onStatus: ({ status }) => {
        this.socketStatus = status;
        this.emitIfChanged();
        options.websocketOptions?.onStatus?.({ status });
      },
      onDisconnect: (event) => {
        this.socketStatus = WebSocketStatus.Disconnected;
        this.emitIfChanged();
        options.websocketOptions?.onDisconnect?.(event);
      },
    });
    this.onAuthenticationFailed = options.onAuthenticationFailed;
  }

  private readonly onAuthenticationFailed?: (docKey: string, reason: string) => void;

  private emitIfChanged(): void {
    let syncedDocCount = 0;
    let totalUnsyncedChanges = 0;
    for (const entry of this.entries.values()) {
      if (entry.isSynced) syncedDocCount += 1;
      totalUnsyncedChanges += entry.unsyncedChanges;
    }

    const next = deriveSyncStatus({
      socketStatus: this.socketStatus,
      attachedDocCount: this.entries.size,
      syncedDocCount,
      totalUnsyncedChanges,
    });

    if (next !== this.currentStatus) {
      this.currentStatus = next;
      for (const listener of this.listeners) {
        listener(next);
      }
    }
  }

  attachDoc(params: AttachDocParams): HocuspocusProvider {
    const validKey = YjsDocKeySchema.parse(params.docKey);
    const parsed = parseYjsDocKey(validKey);
    if (parsed.userId !== this.userId) {
      throw new Error(
        `Refusing to subscribe to cross-tenant room "${validKey}" for user "${this.userId}"`,
      );
    }

    const existing = this.entries.get(validKey);
    if (existing) {
      return existing.provider;
    }

    const entry: AttachedEntry = {
      provider: undefined as unknown as HocuspocusProvider,
      isSynced: false,
      unsyncedChanges: 0,
    };

    const provider = new HocuspocusProvider({
      name: validKey,
      document: params.doc,
      websocketProvider: this.socket,
      token: params.token,
      onSynced: ({ state }) => {
        entry.isSynced = state;
        this.emitIfChanged();
      },
      onUnsyncedChanges: ({ number }) => {
        entry.unsyncedChanges = number;
        this.emitIfChanged();
      },
      onStatus: ({ status }) => {
        this.socketStatus = status;
        this.emitIfChanged();
      },
      onDisconnect: () => {
        entry.isSynced = false;
        this.socketStatus = WebSocketStatus.Disconnected;
        this.emitIfChanged();
      },
      onAuthenticationFailed: ({ reason }) => {
        entry.isSynced = false;
        this.emitIfChanged();
        this.onAuthenticationFailed?.(validKey, reason);
      },
    });

    entry.provider = provider;
    this.entries.set(validKey, entry);
    this.emitIfChanged();
    return provider;
  }

  detachDoc(docKey: string): void {
    const entry = this.entries.get(docKey);
    if (!entry) return;
    this.entries.delete(docKey);
    entry.provider.destroy();
    this.emitIfChanged();
  }

  getDocProvider(docKey: string): HocuspocusProvider | undefined {
    return this.entries.get(docKey)?.provider;
  }

  getStatus(): SyncStatus {
    return this.currentStatus;
  }

  onStatusChange(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  destroy(): void {
    for (const entry of this.entries.values()) {
      entry.provider.destroy();
    }
    this.entries.clear();
    this.socket.destroy();
    this.listeners.clear();
    this.socketStatus = WebSocketStatus.Disconnected;
    this.currentStatus = 'offline';
  }
}

export { WebSocketStatus };
