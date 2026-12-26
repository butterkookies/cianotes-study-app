import { exportFlattenedPdf } from './exportPipeline.js';
import type {
  ExportWorkerRequest,
  ExportWorkerResponse,
} from './exportWatchdog.js';

interface WorkerScopeLike {
  postMessage(message: ExportWorkerResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<ExportWorkerRequest>) => void,
  ): void;
}

const workerScope = globalThis as unknown as WorkerScopeLike;

function postResponse(message: ExportWorkerResponse, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    workerScope.postMessage(message, transfer);
  } else {
    workerScope.postMessage(message);
  }
}

workerScope.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'export') {
    return;
  }

  const { id, payload } = data;

  void (async () => {
    try {
      const bytes = await exportFlattenedPdf({
        ...payload,
        onProgress: (percent, stage) => {
          postResponse({ id, type: 'progress', percent, stage });
        },
      });

      const isFullBuffer =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
      if (isFullBuffer && bytes.buffer instanceof ArrayBuffer) {
        postResponse({ id, type: 'done', bytes }, [bytes.buffer]);
      } else {
        postResponse({ id, type: 'done', bytes });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      postResponse({ id, type: 'error', message });
    }
  })();
});
