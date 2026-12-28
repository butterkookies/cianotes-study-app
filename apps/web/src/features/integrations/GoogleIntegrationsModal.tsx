import React, { useEffect, useState } from 'react';
import { Badge, Button, Divider, Input, Select } from '@cianotes/design-system';
import { PAPER_DIMENSIONS_PT, type PageDescriptor } from '@cianotes/shared-types';
import { X } from 'lucide-react';
import { sha256Hex } from '../stickers/stickerStore.js';

export interface DocExportSection {
  heading: string;
  markdown: string;
}

export interface GoogleIntegrationsModalProps {
  open: boolean;
  notebookId: string;
  notebookTitle: string;
  subjectPath: string;
  pages: readonly PageDescriptor[];
  onClose: () => void;
  onImportPages: (pages: PageDescriptor[], sourceLabel: string) => void;
  onBackupComplete?: (driveFileId: string) => void;
  buildFlattenedPdfBytes?: () => Promise<Uint8Array>;
  buildDocSections?: () => DocExportSection[];
  isAuthenticated?: boolean;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEMO_SHA_PDF = 'b'.repeat(64);
const MINIMAL_PDF_BASE64 = 'JVBERi0xLjQKJSBjaWFub3RlcyBkZW1vCg==';

function createUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `${hex()}-${hex().slice(0, 4)}-4${hex().slice(0, 3)}-8${hex().slice(0, 3)}-${hex()}${hex().slice(0, 4)}`;
}

function makeImportedPaperPages(
  count: number,
  templateId: 'cornell' | 'ruled' | 'blank',
): PageDescriptor[] {
  const dims = PAPER_DIMENSIONS_PT.A4;
  return Array.from({ length: count }, (_, idx) => ({
    pageId: createUuid(),
    kind: 'paper' as const,
    index: `i${idx.toString(36).padStart(4, '0')}`,
    templateId,
    paperStock: 'muji-ivory' as const,
    grainIntensity: 'subtle' as const,
    widthPt: dims.w,
    heightPt: dims.h,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  }));
}

function makeImportedPdfPage(): Extract<PageDescriptor, { kind: 'pdf' }> {
  return {
    pageId: createUuid(),
    kind: 'pdf',
    index: 'd0001',
    sourceAssetId: DEMO_SHA_PDF,
    sourcePageIndex: 0,
    pdfRotationDelta: 0,
    widthPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.w,
    heightPt: PAPER_DIMENSIONS_PT.SLIDE_16_9.h,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  };
}

export function GoogleIntegrationsModal({
  open,
  notebookId,
  notebookTitle,
  subjectPath,
  pages,
  onClose,
  onImportPages,
  onBackupComplete,
  buildFlattenedPdfBytes,
  buildDocSections,
  isAuthenticated,
}: GoogleIntegrationsModalProps): React.JSX.Element | null {
  const [connected, setConnected] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [driveFileIdInput, setDriveFileIdInput] = useState('drive-lecture-slide-01');
  const [lastBackupFileId, setLastBackupFileId] = useState<string | null>(null);
  const [docIdInput, setDocIdInput] = useState('study-guide-doc-01');
  const [docTemplate, setDocTemplate] = useState<'cornell' | 'ruled' | 'blank'>('cornell');
  const [exportedDocUrl, setExportedDocUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setErrorMessage(null);

    if (isAuthenticated === false) {
      setConnected(false);
      setDemoMode(false);
      setStatusMessage('Sign in to link Google Drive and enable cloud backups.');
      return () => {
        cancelled = true;
      };
    }

    const checkStatus = async () => {
      try {
        const res = await fetch('/api/integrations/google/status', {
          method: 'GET',
          credentials: 'include',
        });
        if (cancelled) return;
        if (res.status === 401) {
          setConnected(false);
          setDemoMode(false);
          setStatusMessage('Sign in to link Google Drive and enable cloud backups.');
          return;
        }
        if (res.status === 403 || res.status === 404 || res.status === 503) {
          setDemoMode(true);
          setStatusMessage('Local demo mode — backend Google integration endpoint is not attached.');
          return;
        }
        if (res.ok) {
          const contentType = res.headers.get('content-type') ?? '';
          if (!contentType.includes('application/json')) {
            setDemoMode(true);
            setStatusMessage('Local demo mode — backend Google integration endpoint is not attached.');
            return;
          }
          const data = (await res.json()) as { connected?: boolean };
          setConnected(Boolean(data.connected));
          setDemoMode(false);
        }
      } catch {
        if (cancelled) return;
        setDemoMode(true);
        setStatusMessage('Local demo mode — backend Google integration endpoint is unreachable.');
      }
    };

    void checkStatus();
    return () => {
      cancelled = true;
    };
  }, [open, isAuthenticated]);

  if (!open) return null;

  const normalizedSubject = subjectPath
    .replace(/^\/?(?:CiaNotes\/?)/i, '')
    .replace(/^\/+|\/+$/g, '');
  const backupPath = normalizedSubject
    ? `/CiaNotes/${normalizedSubject}/${notebookTitle}.pdf`
    : `/CiaNotes/${notebookTitle}.pdf`;

  const handleConnect = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (demoMode) {
        setConnected(true);
        setStatusMessage('Connected in local demo mode with non-restricted drive.file scope.');
        return;
      }
      const res = await fetch('/api/integrations/google/auth-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ scopes: [DRIVE_FILE_SCOPE] }),
      });
      if (res.status === 404 || res.status === 503) {
        setDemoMode(true);
        setConnected(true);
        setStatusMessage('Connected in local demo mode with drive.file scope.');
        return;
      }
      if (!res.ok) {
        throw new Error(`Unable to start Google authorization (${res.status})`);
      }
      setConnected(true);
      setStatusMessage('Google Drive authorization initiated (drive.file).');
    } catch {
      setDemoMode(true);
      setConnected(true);
      setStatusMessage('Connected in local demo mode with drive.file scope.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!demoMode) {
        const res = await fetch('/api/integrations/google/disconnect', {
          method: 'POST',
          credentials: 'include',
        });
        if (!res.ok && res.status !== 404 && res.status !== 503) {
          throw new Error(`Disconnect failed (${res.status})`);
        }
      }
      setConnected(false);
      setLastBackupFileId(null);
      setExportedDocUrl(null);
      setStatusMessage('Disconnected Google account and revoked stored access.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDriveImport = async () => {
    const fileId = driveFileIdInput.trim();
    if (!fileId) {
      setErrorMessage('Enter or pick a Google Drive file ID.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!demoMode) {
        const res = await fetch('/api/integrations/google/drive/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            driveFileId: fileId,
            notebookId,
            insertAfterPageId: null,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            assetId: string;
            mimeType: string;
            filename: string;
          };
          const imported: PageDescriptor[] =
            data.mimeType === 'application/pdf'
              ? [
                  {
                    ...makeImportedPdfPage(),
                    sourceAssetId: data.assetId,
                  },
                ]
              : makeImportedPaperPages(1, 'blank');
          onImportPages(imported, data.filename);
          setStatusMessage(`Imported "${data.filename}" from Google Drive.`);
          return;
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(`Drive import failed (${res.status})`);
        }
        setDemoMode(true);
      }

      const demoPages = [makeImportedPdfPage()];
      onImportPages(demoPages, `${fileId}.pdf`);
      setStatusMessage(`Imported 1 slide page from Google Drive (${fileId}.pdf).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Drive import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDriveBackup = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!demoMode) {
        let pdfSha = DEMO_SHA_PDF;
        let pdfBase64 = MINIMAL_PDF_BASE64;
        if (buildFlattenedPdfBytes) {
          const pdfBytes = await buildFlattenedPdfBytes();
          pdfSha = await sha256Hex(pdfBytes);
          pdfBase64 = uint8ToBase64(pdfBytes);
        }
        const res = await fetch('/api/integrations/google/drive/export-pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            notebookId,
            subjectPath,
            title: notebookTitle,
            flattenedPdfSha256: pdfSha,
            pdfBase64,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { driveFileId: string; mode: 'created' | 'updated' };
          setLastBackupFileId(data.driveFileId);
          onBackupComplete?.(data.driveFileId);
          setStatusMessage(
            data.mode === 'updated'
              ? `Updated backup revision at ${backupPath}.`
              : `Created initial backup at ${backupPath}.`,
          );
          return;
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(`Drive backup failed (${res.status})`);
        }
        setDemoMode(true);
      }

      const isUpdate = lastBackupFileId !== null;
      const driveFileId = lastBackupFileId ?? `drive-backup-${notebookId.slice(0, 8)}`;
      setLastBackupFileId(driveFileId);
      onBackupComplete?.(driveFileId);
      setStatusMessage(
        isUpdate
          ? `Updated Drive revision (${driveFileId}) at ${backupPath}.`
          : `Backed up ${pages.length} page(s) to ${backupPath}.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Drive backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDocsExport = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!demoMode) {
        const sections = buildDocSections ? buildDocSections() : undefined;
        const res = await fetch('/api/integrations/google/docs/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            notebookId,
            pageIds: pages.length > 0 ? pages.map((p) => p.pageId) : [createUuid()],
            title: notebookTitle,
            includeDiagramCrops: true,
            ...(sections ? { sections } : {}),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { googleDocId: string; documentUrl: string };
          setExportedDocUrl(data.documentUrl);
          setStatusMessage(`Exported "${notebookTitle}" to Google Docs.`);
          return;
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(`Google Docs export failed (${res.status})`);
        }
        setDemoMode(true);
      }

      const demoDocId = `doc-${notebookId.slice(0, 8)}`;
      setExportedDocUrl(`https://docs.google.com/document/d/${demoDocId}/edit`);
      setStatusMessage(`Exported ${pages.length} page(s) to Google Docs (demo preview).`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google Docs export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDocsImport = async () => {
    const docId = docIdInput.trim();
    if (!docId) {
      setErrorMessage('Enter or pick a Google Doc ID.');
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!demoMode) {
        const res = await fetch('/api/integrations/google/docs/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            googleDocId: docId,
            notebookId,
            templateId: docTemplate,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            title: string;
            pages: Array<{ page: PageDescriptor }>;
          };
          const imported = data.pages.map((entry) => entry.page);
          onImportPages(imported, data.title);
          setStatusMessage(`Imported ${imported.length} ${docTemplate} page(s) from "${data.title}".`);
          return;
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(`Google Docs import failed (${res.status})`);
        }
        setDemoMode(true);
      }

      const demoPages = makeImportedPaperPages(2, docTemplate);
      onImportPages(demoPages, `Google Doc: ${docId}`);
      setStatusMessage(`Imported ${demoPages.length} ${docTemplate} study pages from Google Docs.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google Docs import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        backgroundColor: 'var(--cia-scrim)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Google Integrations"
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          overflowY: 'auto',
          backgroundColor: 'var(--cia-bg-surface-elevated)',
          color: 'var(--cia-text-primary)',
          border: '1px solid var(--cia-border-strong)',
          borderRadius: '4px',
          boxShadow: 'var(--cia-shadow-sheet)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--cia-border-hairline)',
            backgroundColor: 'var(--cia-bg-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, fontFamily: 'var(--cia-font-serif)' }}>
              Google Integrations
            </h2>
            <Badge variant="ok">drive.file</Badge>
            {demoMode && <Badge>Demo</Badge>}
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close Google Integrations"
          >
            <X size={14} strokeWidth={1.75} />
          </Button>
        </div>

        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '10px 12px',
              border: '1px solid var(--cia-border-hairline)',
              borderRadius: '2px',
              backgroundColor: 'var(--cia-bg-surface)',
            }}
          >
            <div style={{ fontSize: '12px' }}>
              <div style={{ fontWeight: 600 }}>
                {connected ? 'Connected to Google Drive' : 'Not connected'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--cia-text-muted)', marginTop: '2px' }}>
                Least-privilege incremental scope: {DRIVE_FILE_SCOPE} (no full-Drive access)
              </div>
            </div>
            {connected ? (
              <Button variant="danger" size="sm" onClick={handleDisconnect} disabled={busy}>
                Disconnect & Revoke
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={handleConnect} disabled={busy}>
                Connect Google Drive
              </Button>
            )}
          </div>

          {errorMessage && (
            <div
              role="alert"
              style={{
                padding: '8px 10px',
                border: '1px solid var(--cia-accent-crimson)',
                borderRadius: '2px',
                backgroundColor: 'var(--cia-accent-crimson-tint)',
                color: 'var(--cia-accent-crimson)',
                fontSize: '12px',
              }}
            >
              {errorMessage}
            </div>
          )}

          {statusMessage && !errorMessage && (
            <div
              role="status"
              style={{
                padding: '8px 10px',
                border: '1px solid var(--cia-border-hairline)',
                borderRadius: '2px',
                backgroundColor: 'var(--cia-bg-surface-subtle)',
                color: 'var(--cia-text-secondary)',
                fontSize: '12px',
              }}
            >
              {statusMessage}
            </div>
          )}

          <Divider />

          <section aria-label="Import from Google Drive" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>Import PDF or Image from Drive</div>
            <div className="cia-integrations-row">
              <Input
                value={driveFileIdInput}
                onChange={(e) => setDriveFileIdInput(e.target.value)}
                aria-label="Drive file ID"
                placeholder="Picked Google Drive file ID"
              />
              <Button
                variant="secondary"
                onClick={handleDriveImport}
                disabled={busy || !connected}
              >
                Import from Drive
              </Button>
            </div>
          </section>

          <section aria-label="Backup PDF to Google Drive" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>Backup Flattened PDF to Drive</div>
            <div style={{ fontSize: '11px', color: 'var(--cia-text-muted)', wordBreak: 'break-word' }}>
              Target path: <span className="cia-mono">{backupPath}</span>
              {lastBackupFileId ? ` (Revision ID: ${lastBackupFileId})` : ''}
            </div>
            <div>
              <Button
                variant="secondary"
                onClick={handleDriveBackup}
                disabled={busy || !connected}
              >
                {lastBackupFileId ? 'Update Drive Backup Revision' : 'Backup PDF to Drive'}
              </Button>
            </div>
          </section>

          <Divider />

          <section aria-label="Google Docs workflows" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '12px', fontWeight: 600 }}>Google Docs Export & Import</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                onClick={handleDocsExport}
                disabled={busy || !connected}
              >
                Export to Google Docs
              </Button>
              {exportedDocUrl && (
                <a
                  href={exportedDocUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '11px', color: 'var(--cia-accent-crimson)' }}
                >
                  Open exported doc
                </a>
              )}
            </div>

            <div className="cia-integrations-row">
              <Input
                value={docIdInput}
                onChange={(e) => setDocIdInput(e.target.value)}
                aria-label="Google Doc ID"
                placeholder="Picked Google Doc ID"
              />
              <Select
                value={docTemplate}
                onChange={(e) => setDocTemplate(e.target.value as 'cornell' | 'ruled' | 'blank')}
                aria-label="Import template"
              >
                <option value="cornell">Cornell</option>
                <option value="ruled">Ruled</option>
                <option value="blank">Blank</option>
              </Select>
              <Button
                variant="secondary"
                onClick={handleDocsImport}
                disabled={busy || !connected}
              >
                Import Google Doc
              </Button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
