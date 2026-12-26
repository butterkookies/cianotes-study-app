import type { FlattenedPdfExportInput } from './exportPipeline.js';

export const DEFAULT_EXPORT_WATCHDOG_TIMEOUT_MS = 30_000;

export interface ExportWorkerRequest {
  readonly id: number;
  readonly type: 'export';
  readonly payload: Omit<FlattenedPdfExportInput, 'onProgress'>;
}

export type ExportWorkerResponse =
  | {
      readonly id: number;
      readonly type: 'progress';
      readonly percent: number;
      readonly stage: string;
    }
  | {
      readonly id: number;
      readonly type: 'done';
      readonly bytes: Uint8Array;
    }
  | {
      readonly id: number;
      readonly type: 'error';
      readonly message: string;
    };

export interface WorkerLike {
  onmessage: ((event: { data: ExportWorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  postMessage(message: ExportWorkerRequest, transfer?: Transferable[]): void;
  terminate(): void;
}

let nextExportRequestId = 1;

/**
 * Executes a flattened PDF export inside a dedicated Web Worker guarded by a
 * hard watchdog timer (`30,000 ms` default). Terminates the worker on timeout,
 * error, or completion to mitigate `CWE-409` decompression bombs and idle RAM leaks.
 */
export function runExportWithWatchdog(
  createWorker: () => WorkerLike,
  payload: FlattenedPdfExportInput,
  timeoutMs: number = DEFAULT_EXPORT_WATCHDOG_TIMEOUT_MS,
): Promise<Uint8Array> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(
      new RangeError(`timeoutMs must be a positive finite number (received ${String(timeoutMs)})`),
    );
  }

  const requestId = nextExportRequestId++;
  const { onProgress, ...cloneablePayload } = payload;

  return new Promise<Uint8Array>((resolve, reject) => {
    const worker = createWorker();
    let settled = false;

    const finish = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.onmessage = null;
      worker.onerror = null;
      try {
        worker.terminate();
      } catch {
        // Ignore terminate errors after settlement.
      }
      outcome();
    };

    const timer = setTimeout(() => {
      finish(() => {
        reject(new Error(`PDF export timed out after ${timeoutMs}ms`));
      });
    }, timeoutMs);

    worker.onmessage = (event) => {
      const msg = event.data;
      if (!msg || msg.id !== requestId) {
        return;
      }

      if (msg.type === 'progress') {
        onProgress?.(msg.percent, msg.stage);
        return;
      }

      if (msg.type === 'done') {
        finish(() => {
          resolve(msg.bytes);
        });
        return;
      }

      if (msg.type === 'error') {
        finish(() => {
          reject(new Error(msg.message));
        });
      }
    };

    worker.onerror = (event) => {
      finish(() => {
        reject(new Error(event.message || 'PDF export worker encountered an unexpected error'));
      });
    };

    try {
      worker.postMessage({
        id: requestId,
        type: 'export',
        payload: cloneablePayload,
      });
    } catch (err) {
      finish(() => {
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    }
  });
}
