import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, ExternalLink, Globe, Loader2, Search } from 'lucide-react';
import type { WebReferenceResult, WorkspaceFile } from '../types';
import { formatBytes } from '../utils/fileEngine';
import { FileMediaThumb } from './FileMediaThumb';

interface WebReferencesViewProps {
  files: WorkspaceFile[];
  selectedFileId: string | null;
  onSelectFile: (id: string) => void;
  onSearchWeb: (file: WorkspaceFile, customQuery: string) => Promise<void>;
  onApplyWebSuggestion: (file: WorkspaceFile, result: WebReferenceResult) => Promise<void> | void;
  isSearching: boolean;
  error: string | null;
  resultsByFileId: Record<string, WebReferenceResult>;
}

export function WebReferencesView({
  files,
  selectedFileId,
  onSelectFile,
  onSearchWeb,
  onApplyWebSuggestion,
  isSearching,
  error,
  resultsByFileId,
}: WebReferencesViewProps) {
  const mediaFiles = useMemo(
    () =>
      files.filter(
        (f) => !f.trashedAt && ['Imágenes', 'Videos', 'Audio', 'Documentos', 'Instaladores'].includes(f.category)
      ),
    [files]
  );

  const activeFile = useMemo(
    () => mediaFiles.find((f) => f.id === selectedFileId) ?? mediaFiles[0] ?? null,
    [mediaFiles, selectedFileId]
  );

  const [queryDraft, setQueryDraft] = useState('');

  useEffect(() => {
    if (!activeFile) return;
    const defaultQuery =
      activeFile.aiInfo?.webSearchQuery ||
      [activeFile.mediaMeta?.artist, activeFile.mediaMeta?.title, activeFile.mediaMeta?.album]
        .filter(Boolean)
        .join(' ') ||
      activeFile.note ||
      activeFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    setQueryDraft(defaultQuery);
  }, [activeFile?.id]);

  const activeResult = activeFile ? resultsByFileId[activeFile.id] : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFile || !queryDraft.trim()) return;
    await onSearchWeb(activeFile, queryDraft.trim());
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5">
      {/* Multimedia File Picker */}
      <aside className="bg-surface border border-line rounded-lg overflow-hidden self-start">
        <div className="px-4 py-3 border-b border-line">
          <h3 className="text-sm font-semibold text-ink">Archivos multimedia</h3>
          <p className="text-xs text-ink-subtle mt-0.5">
            Selecciona un archivo para buscar referencias en la web
          </p>
        </div>
        <div className="max-h-[540px] overflow-y-auto divide-y divide-line-soft">
          {mediaFiles.map((file) => {
            const isActive = activeFile?.id === file.id;
            const hasRef = Boolean(resultsByFileId[file.id]);
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => onSelectFile(file.id)}
                className={`w-full px-3.5 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                  isActive ? 'bg-accent-soft' : 'hover:bg-surface-hover'
                }`}
              >
                <FileMediaThumb file={file} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-ink truncate">{file.name}</div>
                  <div className="text-[11px] text-ink-subtle truncate">
                    {file.category} · {formatBytes(file.sizeBytes)}
                    {hasRef ? ' · Referenciado' : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Search & Grounded References Result */}
      <div className="flex flex-col gap-5">
        {activeFile ? (
          <div className="bg-surface border border-line rounded-lg p-5">
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div className="w-full sm:w-44 shrink-0">
                <FileMediaThumb file={activeFile} size="md" />
              </div>
              <div className="flex-1 min-w-0 w-full">
                <p className="text-xs text-ink-subtle">
                  {activeFile.category} · {formatBytes(activeFile.sizeBytes)}
                  {activeFile.width && activeFile.height ? ` · ${activeFile.width}×${activeFile.height}` : ''}
                </p>
                <h2 className="mt-1 text-lg font-display font-semibold text-ink break-all">
                  {activeFile.name}
                </h2>
                {activeFile.note && (
                  <p className="mt-1 text-xs text-ink-muted">{activeFile.note}</p>
                )}

                <form onSubmit={handleSubmit} className="mt-4 flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <label htmlFor="web-ref-query" className="sr-only">
                      Consulta de búsqueda en internet
                    </label>
                    <input
                      id="web-ref-query"
                      type="text"
                      value={queryDraft}
                      onChange={(e) => setQueryDraft(e.target.value)}
                      placeholder="Título, autor, monumento, canción o pistas del archivo…"
                      className="w-full h-10 pl-9 pr-3 bg-surface border border-line rounded-md text-sm text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSearching || !queryDraft.trim()}
                    className="h-10 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Globe className="w-4 h-4" />
                    )}
                    {isSearching ? 'Buscando en internet…' : 'Buscar referencias'}
                  </button>
                </form>
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-border rounded-md p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </div>
        ) : null}

        {/* Grounded Response Panel */}
        {isSearching ? (
          <div className="bg-surface border border-line rounded-lg p-6 space-y-3 animate-pulse">
            <div className="h-4 bg-surface-subtle rounded w-1/3" />
            <div className="h-3 bg-surface-subtle rounded w-full" />
            <div className="h-3 bg-surface-subtle rounded w-5/6" />
            <div className="h-3 bg-surface-subtle rounded w-2/3" />
          </div>
        ) : activeResult && activeFile ? (
          <section className="bg-surface border border-line rounded-lg p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
              <h3 className="text-sm font-display font-semibold text-ink">
                Referencias encontradas en internet
              </h3>
              <span className="text-xs text-ink-subtle tabular-nums">
                Consultado: {new Date(activeResult.fetchedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>

            {(activeResult.suggestedFilename || activeResult.suggestedFolder) && (
              <div className="bg-accent-soft border border-line rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-accent">
                    Sugerencia de nombre y carpeta desde la referencia web
                  </div>
                  {activeResult.suggestedTitle && (
                    <div className="text-sm font-semibold text-ink mt-0.5">
                      {activeResult.suggestedTitle}
                    </div>
                  )}
                  <div className="text-xs font-mono text-ink-muted mt-1 break-all">
                    {activeResult.suggestedFolder || activeFile.folder || 'Raíz'} / {activeResult.suggestedFilename || activeFile.name}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyWebSuggestion(activeFile, activeResult)}
                  className="px-3.5 py-2 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Aplicar nombre y carpeta
                </button>
              </div>
            )}

            <div className="text-sm text-ink-muted leading-relaxed whitespace-pre-wrap">
              {activeResult.summary}
            </div>

            {activeResult.sources.length > 0 && (
              <div className="border-t border-line pt-4">
                <h4 className="text-xs font-semibold text-ink mb-2.5">
                  Fuentes citadas ({activeResult.sources.length})
                </h4>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeResult.sources.map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-start justify-between gap-2 p-3 border border-line hover:border-accent hover:bg-surface-hover rounded-md transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-accent truncate">
                            {src.title}
                          </div>
                          <div className="text-[11px] font-mono text-ink-subtle truncate mt-0.5">
                            {src.url}
                          </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-ink-subtle shrink-0 mt-0.5" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ) : (
          <div className="bg-surface border border-line rounded-lg px-6 py-12 text-center">
            <Globe className="w-9 h-9 text-ink-subtle mx-auto mb-3 opacity-60" strokeWidth={1.5} />
            <p className="text-sm font-semibold text-ink">
              Busca referencias reales en la web para cualquier archivo
            </p>
            <p className="text-xs text-ink-subtle mt-1 max-w-md mx-auto">
              Usamos búsqueda en internet y análisis visual con IA para identificar canciones, películas, monumentos, fotos e instaladores, y aplicar el nombre y carpeta sugeridos al instante.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
