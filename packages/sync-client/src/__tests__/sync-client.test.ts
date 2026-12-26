import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { buildYjsPageDocKey } from '@cianotes/shared-types';
import {
  COMPACT_EVERY_N_UPDATES,
  DexieYjsStore,
  OpfsBlobVault,
  STROKE_BYTES_PER_SAMPLE,
  WebSocketStatus,
  decodeStrokePoints,
  decodeStrokePointsFromB64,
  deriveSyncStatus,
  encodeStrokePoints,
  encodeStrokePointsToB64,
  getOpfsBlobPath,
  getUserDatabaseName,
  syncStatusLabel,
  wipeUserLocalData,
  type StrokeSamplePoint,
} from '../index.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const NOTEBOOK_A = '33333333-3333-4333-8333-333333333333';
const PAGE_A = '44444444-4444-4444-8444-444444444444';
const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

afterEach(async () => {
  await wipeUserLocalData(USER_A);
  await wipeUserLocalData(USER_B);
});

describe('strokeCodec', () => {
  it('round-trips 100 samples compactly with <= 0.01pt coordinate error and no drift', () => {
    const samples: StrokeSamplePoint[] = Array.from({ length: 100 }, (_, i) => ({
      x: 120.5 + i * 2.345,
      y: 240.25 + Math.sin(i * 0.2) * 18.75,
      pressure: 0.2 + (i % 50) / 62.5,
      tiltX: Math.round(Math.sin(i * 0.1) * 45) || 0,
      tiltY: Math.round(Math.cos(i * 0.1) * 30) || 0,
      dt: 8 + (i % 5),
    }));

    const encoded = encodeStrokePoints(samples);
    // Header: f32 (4) + f32 (4) + varuint(100) (1) = 9 bytes; Body: 100 * 8 = 800 bytes
    expect(STROKE_BYTES_PER_SAMPLE).toBe(8);
    expect(encoded.byteLength).toBe(9 + 100 * STROKE_BYTES_PER_SAMPLE);
    expect(encoded.byteLength).toBeLessThan(JSON.stringify(samples).length / 6);

    const decoded = decodeStrokePoints(encoded);
    expect(decoded).toHaveLength(100);
    for (let i = 0; i < samples.length; i++) {
      const orig = samples[i]!;
      const got = decoded[i]!;
      expect(Math.abs(got.x - orig.x)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(got.y - orig.y)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(got.pressure - orig.pressure)).toBeLessThanOrEqual(1 / 255 + 1e-6);
      expect(got.tiltX).toBe(orig.tiltX);
      expect(got.tiltY).toBe(orig.tiltY);
      expect(got.dt).toBe(orig.dt);
    }

    const b64 = encodeStrokePointsToB64(samples);
    const fromB64 = decodeStrokePointsFromB64(b64);
    expect(fromB64).toEqual(decoded);
  });

  it('clamps out-of-range pressure, tilt, dt, and delta values safely', () => {
    const samples: StrokeSamplePoint[] = [
      { x: 10, y: 20, pressure: -0.5, tiltX: -120, tiltY: 140, dt: -10 },
      { x: 1000, y: -1000, pressure: 2.5, tiltX: 95, tiltY: -95, dt: 999 },
    ];
    const decoded = decodeStrokePoints(encodeStrokePoints(samples));
    expect(decoded[0]?.pressure).toBe(0);
    expect(decoded[0]?.tiltX).toBe(-90);
    expect(decoded[0]?.tiltY).toBe(90);
    expect(decoded[0]?.dt).toBe(0);
    expect(decoded[1]?.pressure).toBe(1);
    expect(decoded[1]?.tiltX).toBe(90);
    expect(decoded[1]?.tiltY).toBe(-90);
    expect(decoded[1]?.dt).toBe(255);
    // Clamped i16 centipt step = +/- 327.67pt
    expect(Math.abs((decoded[1]?.x ?? 0) - (10 + 327.67))).toBeLessThan(0.01);
    expect(Math.abs((decoded[1]?.y ?? 0) - (20 - 327.68))).toBeLessThan(0.01);
  });
});

describe('DexieYjsStore', () => {
  it('uses per-user DB name, persists across reloads, and auto-compacts on the 50th update', async () => {
    expect(getUserDatabaseName(USER_A)).toBe(`cianotes_${USER_A}`);
    expect(COMPACT_EVERY_N_UPDATES).toBe(50);

    const docKey = buildYjsPageDocKey(USER_A, NOTEBOOK_A, PAGE_A);
    const store = new DexieYjsStore(USER_A);
    const liveDoc = new Y.Doc();
    const elements = liveDoc.getMap<string>('elements');

    const capturedUpdates: Uint8Array[] = [];
    liveDoc.on('update', (u: Uint8Array) => capturedUpdates.push(u));

    for (let i = 0; i < 49; i++) {
      elements.set(`stroke-${i}`, `data-${i}`);
      const update = capturedUpdates.pop()!;
      const res = await store.appendUpdate(docKey, update);
      expect(res.compacted).toBe(false);
    }

    expect(await store.getPendingUpdateCount(docKey)).toBe(49);
    expect(await store.hasSnapshot(docKey)).toBe(false);

    // 50th update triggers automatic Y.mergeUpdates() compaction
    elements.set('stroke-49', 'data-49');
    const finalUpdate = capturedUpdates.pop()!;
    const res50 = await store.appendUpdate(docKey, finalUpdate);
    expect(res50.compacted).toBe(true);
    expect(await store.getPendingUpdateCount(docKey)).toBe(0);
    expect(await store.hasSnapshot(docKey)).toBe(true);

    store.close();

    // Reload from a fresh store instance & verify zero data loss
    const reloadedStore = new DexieYjsStore(USER_A);
    const reloadedDoc = await reloadedStore.loadDoc(docKey);
    const reloadedElements = reloadedDoc.getMap<string>('elements');
    expect(reloadedElements.size).toBe(50);
    for (let i = 0; i < 50; i++) {
      expect(reloadedElements.get(`stroke-${i}`)).toBe(`data-${i}`);
    }

    await reloadedStore.deleteDoc(docKey);
    expect(await reloadedStore.hasSnapshot(docKey)).toBe(false);
    reloadedStore.close();
  });

  it('rejects cross-tenant doc keys locally', async () => {
    const store = new DexieYjsStore(USER_A);
    const otherUserDocKey = buildYjsPageDocKey(USER_B, NOTEBOOK_A, PAGE_A);
    await expect(store.loadDoc(otherUserDocKey)).rejects.toThrow(/cross-tenant/i);
    await expect(store.appendUpdate(otherUserDocKey, new Uint8Array([1, 2]))).rejects.toThrow(
      /cross-tenant/i,
    );
    store.close();
  });
});

describe('OpfsBlobVault & wipeUserLocalData', () => {
  it('supports put/get/has/delete and isolates user A from user B on wipe', async () => {
    expect(getOpfsBlobPath(USER_A, SHA_A)).toBe(`/opfs/users/${USER_A}/blobs/${SHA_A}`);

    const vaultA = new OpfsBlobVault(USER_A);
    const vaultB = new OpfsBlobVault(USER_B);
    const storeA = new DexieYjsStore(USER_A);
    const storeB = new DexieYjsStore(USER_B);

    const bytesA = new Uint8Array([1, 2, 3, 4]);
    const bytesB = new Uint8Array([9, 8, 7, 6]);

    await vaultA.put(SHA_A, bytesA);
    await vaultB.put(SHA_B, bytesB);
    expect(await vaultA.has(SHA_A)).toBe(true);
    expect(await vaultA.has(SHA_B)).toBe(false);
    expect(await vaultA.get(SHA_A)).toEqual(bytesA);

    const docA = new Y.Doc();
    docA.getMap('m').set('owner', 'A');
    const docKeyA = buildYjsPageDocKey(USER_A, NOTEBOOK_A, PAGE_A);
    await storeA.appendUpdate(docKeyA, Y.encodeStateAsUpdate(docA));

    const docB = new Y.Doc();
    docB.getMap('m').set('owner', 'B');
    const docKeyB = buildYjsPageDocKey(USER_B, NOTEBOOK_A, PAGE_A);
    await storeB.appendUpdate(docKeyB, Y.encodeStateAsUpdate(docB));

    vaultA.close();
    storeA.close();
    await wipeUserLocalData(USER_A);

    const vaultAAfter = new OpfsBlobVault(USER_A);
    const storeAAfter = new DexieYjsStore(USER_A);
    expect(await vaultAAfter.has(SHA_A)).toBe(false);
    expect((await storeAAfter.loadDoc(docKeyA)).getMap('m').size).toBe(0);

    // User B data remains intact
    expect(await vaultB.has(SHA_B)).toBe(true);
    expect(await vaultB.get(SHA_B)).toEqual(bytesB);
    expect((await storeB.loadDoc(docKeyB)).getMap('m').get('owner')).toBe('B');

    await vaultB.delete(SHA_B);
    expect(await vaultB.has(SHA_B)).toBe(false);

    vaultAAfter.close();
    storeAAfter.close();
    vaultB.close();
    storeB.close();
  });
});

describe('syncStatusLabel & deriveSyncStatus', () => {
  it('maps SyncStatus to calm stationery UI labels', () => {
    expect(syncStatusLabel('saved')).toBe('Saved');
    expect(syncStatusLabel('offline')).toBe('Offline · Saved locally');
    expect(syncStatusLabel('syncing')).toBe('Syncing');
  });

  it('derives offline, syncing, and saved states cleanly', () => {
    expect(
      deriveSyncStatus({
        socketStatus: WebSocketStatus.Disconnected,
        attachedDocCount: 1,
        syncedDocCount: 1,
        totalUnsyncedChanges: 0,
      }),
    ).toBe('offline');
    expect(
      deriveSyncStatus({
        socketStatus: WebSocketStatus.Connecting,
        attachedDocCount: 1,
        syncedDocCount: 0,
        totalUnsyncedChanges: 0,
      }),
    ).toBe('syncing');
    expect(
      deriveSyncStatus({
        socketStatus: WebSocketStatus.Connected,
        attachedDocCount: 2,
        syncedDocCount: 1,
        totalUnsyncedChanges: 0,
      }),
    ).toBe('syncing');
    expect(
      deriveSyncStatus({
        socketStatus: WebSocketStatus.Connected,
        attachedDocCount: 2,
        syncedDocCount: 2,
        totalUnsyncedChanges: 1,
      }),
    ).toBe('syncing');
    expect(
      deriveSyncStatus({
        socketStatus: WebSocketStatus.Connected,
        attachedDocCount: 2,
        syncedDocCount: 2,
        totalUnsyncedChanges: 0,
      }),
    ).toBe('saved');
  });
});
