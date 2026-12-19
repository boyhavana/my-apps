import { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  CheckCircle2,
  Clock,
  Eye,
  RotateCcw,
  ShieldAlert,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DuplicateGroup,
  DuplicateMode,
  KeeperStrategy,
  QuarantineRetentionPolicy,
  WorkspaceFile,
} from '../types';
import { formatBytes, formatDuration } from '../utils/fileEngine';
import {
  DEFAULT_QUARANTINE_RETENTION,
  getQuarantineDaysRemaining,
} from '../utils/quarantineRetention';
import { FileMediaThumb } from './FileMediaThumb';

interface DuplicatesViewProps {
  groups: DuplicateGroup[];
  quarantinedFiles: WorkspaceFile[];
  keeperStrategy: KeeperStrategy;
  onChangeKeeperStrategy: (s: KeeperStrategy) => void;
  visualThreshold: number;
  onChangeVisualThreshold: (v: number) => void;
  onSetGroupKeeper: (groupId: string, keeperId: string) => void;
  onQuarantineDuplicates: (fileIds: string[], description: string) => Promise<void> | void;
  onRestoreFromQuarantine: (fileIds: string[]) => Promise<void> | void;
  onPurgeQuarantine: (fileIds: string[]) => Promise<void> | void;
  hasDiskHandle?: boolean;
  retentionPolicy?: QuarantineRetentionPolicy;
  onChangeRetentionPolicy?: (next: QuarantineRetentionPolicy) => void;
  expiredQuarantineCount?: number;
  onPurgeExpiredQuarantine?: () => Promise<void> | void;
}

const MATCH_LABEL: Record<DuplicateGroup['matchType'], string> = {
  exact: 'Exacto (SHA-256)',
  visual: 'Similar visual',
  name: 'Nombre similar',
};

const ZOOM_LEVELS = [100, 150, 200, 300] as const;

export function DuplicatesView({
  groups,
  quarantinedFiles,
  keeperStrategy,
  onChangeKeeperStrategy,
  visualThreshold,
  onChangeVisualThreshold,
  onSetGroupKeeper,
  onQuarantineDuplicates,
  onRestoreFromQuarantine,
  onPurgeQuarantine,
  hasDiskHandle = false,
  retentionPolicy = DEFAULT_QUARANTINE_RETENTION,
  onChangeRetentionPolicy,
  expiredQuarantineCount = 0,
  onPurgeExpiredQuarantine,
}: DuplicatesViewProps) {
  const [subTab, setSubTab] = useState<'duplicates' | 'quarantine'>('duplicates');
  const [mode, setMode] = useState<DuplicateMode>('all');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [compareGroup, setCompareGroup] = useState<DuplicateGroup | null>(null);
  const [compareZoom, setCompareZoom] = useState<number>(100);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [purgeTargetIds, setPurgeTargetIds] = useState<string[] | null>(null);

  const visibleGroups = useMemo(() => {
    if (mode === 'all') return groups;
    return groups.filter((g) => g.matchType === mode);
  }, [groups, mode]);

  const toQuarantineFiles = useMemo(() => {
    const out: WorkspaceFile[] = [];
    for (const g of visibleGroups) {
      for (const f of g.files) {
        if (f.id !== g.keeperId && !excludedIds.has(f.id)) {
          out.push(f);
        }
      }
    }
    return out;
  }, [visibleGroups, excludedIds]);

  const totalReclaimable = useMemo(
    () => toQuarantineFiles.reduce((sum, f) => sum + f.sizeBytes, 0),
    [toQuarantineFiles]
  );

  const totalQuarantineBytes = useMemo(
    () => quarantinedFiles.reduce((sum, f) => sum + f.sizeBytes, 0),
    [quarantinedFiles]
  );

  const toggleExclude = (fileId: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const handleConfirmQuarantine = async () => {
    if (toQuarantineFiles.length === 0) return;
    await onQuarantineDuplicates(
      toQuarantineFiles.map((f) => f.id),
      `${toQuarantineFiles.length} duplicado${toQuarantineFiles.length === 1 ? '' : 's'} movido${toQuarantineFiles.length === 1 ? '' : 's'} a cuarentena`
    );
    setConfirmOpen(false);
    setExcludedIds(new Set());
  };

  const handleConfirmPurge = async () => {
    if (!purgeTargetIds || purgeTargetIds.length === 0) return;
    await onPurgeQuarantine(purgeTargetIds);
    setPurgeTargetIds(null);
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-tabs */}
      <div className="flex items-center gap-6 border-b border-line">
        <button
          type="button"
          onClick={() => setSubTab('duplicates')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'duplicates'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Duplicados detectados ({groups.reduce((s, g) => s + Math.max(0, g.fileIds.length - 1), 0)})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('quarantine')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            subTab === 'quarantine'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Cuarentena ({quarantinedFiles.length})
        </button>
      </div>

      {subTab === 'duplicates' ? (
        <>
          {/* Controls Bar */}
          <div className="bg-surface border border-line rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center bg-surface-subtle p-1 rounded-md border border-line">
                {(
                  [
                    ['all', 'Todos'],
                    ['exact', 'Exactos'],
                    ['visual', 'Similares'],
                    ['name', 'Nombres'],
                  ] as Array<[DuplicateMode, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMode(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      mode === key
                        ? 'bg-surface text-ink shadow-xs'
                        : 'text-ink-subtle hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="keeper-strategy" className="text-xs text-ink-subtle whitespace-nowrap">
                  Conservar:
                </label>
                <select
                  id="keeper-strategy"
                  value={keeperStrategy}
                  onChange={(e) => onChangeKeeperStrategy(e.target.value as KeeperStrategy)}
                  className="h-9 px-2.5 bg-surface border border-line rounded-md text-xs font-medium text-ink outline-none focus:border-accent"
                >
                  <option value="highest_quality">Mayor resolución y tamaño</option>
                  <option value="oldest">Más antiguo (original)</option>
                  <option value="cleanest_name">Nombre más limpio</option>
                  <option value="deepest_path">Ya organizado en carpeta</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="visual-threshold" className="text-xs text-ink-subtle whitespace-nowrap">
                  Similitud visual:
                </label>
                <input
                  id="visual-threshold"
                  type="range"
                  min={70}
                  max={98}
                  value={visualThreshold}
                  onChange={(e) => onChangeVisualThreshold(Number(e.target.value))}
                  className="w-24 accent-[#0067C0]"
                />
                <span className="text-xs font-mono tabular-nums text-ink w-9">
                  {visualThreshold}%
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={toQuarantineFiles.length === 0}
              className="h-10 px-4 bg-[#B91C1C] hover:bg-[#991B1B] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-md transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Mover {toQuarantineFiles.length} a cuarentena ({formatBytes(totalReclaimable)})
            </button>
          </div>

          {/* Empty State */}
          {visibleGroups.length === 0 ? (
            <div className="bg-surface border border-line rounded-lg px-6 py-16 text-center">
              <CheckCircle2 className="w-10 h-10 text-ok mx-auto mb-3" strokeWidth={1.6} />
              <h3 className="text-base font-display font-semibold text-ink">
                No hay duplicados en esta vista
              </h3>
              <p className="text-xs text-ink-subtle mt-1 max-w-md mx-auto">
                Todos tus archivos están libres de copias repetidas con los filtros actuales. Puedes reducir el umbral de similitud visual o conectar otra carpeta de Windows.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {visibleGroups.map((group) => (
                <section
                  key={group.id}
                  className="bg-surface border border-line rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-surface-hover border-b border-line flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-ink-muted flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">
                        {MATCH_LABEL[group.matchType]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{group.matchReason}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-ok">
                        Recuperable: {formatBytes(group.reclaimableBytes)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCompareZoom(100);
                        setCompareGroup(group);
                      }}
                      className="text-xs font-medium text-accent hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Comparar lado a lado
                    </button>
                  </div>

                  <div className="divide-y divide-line-soft">
                    {group.files.map((file) => {
                      const isKeeper = file.id === group.keeperId;
                      const willQuarantine = !isKeeper && !excludedIds.has(file.id);
                      const dateStr = new Date(file.lastModified).toLocaleDateString('es-ES');

                      return (
                        <div
                          key={file.id}
                          className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${
                            willQuarantine ? 'bg-danger-soft' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            {!isKeeper ? (
                              <input
                                type="checkbox"
                                checked={willQuarantine}
                                onChange={() => toggleExclude(file.id)}
                                aria-label={`Marcar para cuarentena ${file.name}`}
                                className="w-4 h-4 accent-[#B91C1C] shrink-0"
                              />
                            ) : (
                              <div className="w-4 h-4 shrink-0" aria-hidden="true" />
                            )}
                            <FileMediaThumb file={file} size="sm" />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-ink truncate">
                                {file.name}
                              </div>
                              <div className="text-xs font-mono text-ink-subtle truncate">
                                {file.folder || 'Raíz'} · {formatBytes(file.sizeBytes)}
                                {file.width && file.height ? ` · ${file.width}×${file.height}` : ''}
                                {' · '}
                                {dateStr}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 shrink-0 pl-7 sm:pl-0">
                            {isKeeper ? (
                              <span className="text-xs font-semibold text-ok">
                                Original a conservar
                              </span>
                            ) : (
                              <>
                                <span className="text-xs font-medium text-danger">
                                  {willQuarantine ? 'A cuarentena' : 'Omitido'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onSetGroupKeeper(group.id, file.id)}
                                  className="text-xs font-medium text-accent hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  Conservar este
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Quarantine Tab */
        <div className="flex flex-col gap-4">
          <div className="bg-surface border border-line rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  Carpeta de cuarentena ({quarantinedFiles.length} archivos · {formatBytes(totalQuarantineBytes)})
                </h3>
                <p className="text-xs text-ink-subtle mt-0.5">
                  {hasDiskHandle
                    ? 'Los archivos se mueven a _Cuarentena_OrdenaIA en tu carpeta real de Windows. Puedes restaurarlos o eliminarlos definitivamente.'
                    : 'Vista previa segura: los archivos apartados se conservan aquí hasta que decidas restaurarlos o purgarlos.'}
                </p>
              </div>
              {quarantinedFiles.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestoreFromQuarantine(quarantinedFiles.map((f) => f.id))}
                    className="px-3.5 py-2 text-xs font-medium text-ink bg-surface hover:bg-surface-hover border border-line rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5 text-accent" />
                    Restaurar todo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPurgeTargetIds(quarantinedFiles.map((f) => f.id))}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar definitivamente
                  </button>
                </div>
              )}
            </div>

            {onChangeRetentionPolicy && (
              <div className="pt-3 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                    <input
                      id="quarantine-auto-cleanup-toggle"
                      type="checkbox"
                      checked={retentionPolicy.enabled}
                      onChange={(e) =>
                        onChangeRetentionPolicy({
                          ...retentionPolicy,
                          enabled: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#0067C0]"
                    />
                    <Clock className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Auto-limpieza programada</span>
                  </label>
                  <div className="flex items-center gap-1.5 text-xs text-ink-subtle">
                    <label htmlFor="quarantine-retention-days">Purgar tras:</label>
                    <select
                      id="quarantine-retention-days"
                      value={retentionPolicy.retentionDays}
                      onChange={(e) =>
                        onChangeRetentionPolicy({
                          ...retentionPolicy,
                          retentionDays: Number(e.target.value),
                        })
                      }
                      className="h-8 px-2 bg-surface border border-line rounded-md text-xs font-mono text-ink outline-none focus:border-accent"
                    >
                      {[7, 15, 30, 60, 90].map((d) => (
                        <option key={d} value={d}>
                          {d} días
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-ink-subtle">
                  <span>
                    {retentionPolicy.enabled
                      ? `Activa: purga archivos con +${retentionPolicy.retentionDays} días`
                      : 'Desactivada (retención manual)'}
                  </span>
                  {expiredQuarantineCount > 0 && onPurgeExpiredQuarantine && (
                    <button
                      type="button"
                      onClick={() => void onPurgeExpiredQuarantine()}
                      className="px-2.5 py-1 text-xs font-semibold text-danger bg-danger-soft border border-danger-border rounded-md hover:opacity-90 whitespace-nowrap cursor-pointer"
                    >
                      Purgar vencidos ({expiredQuarantineCount})
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {quarantinedFiles.length === 0 ? (
            <div className="bg-surface border border-line rounded-lg px-6 py-16 text-center">
              <CheckCircle2 className="w-10 h-10 text-ok mx-auto mb-3" strokeWidth={1.6} />
              <p className="text-sm font-semibold text-ink">La cuarentena está vacía</p>
              <p className="text-xs text-ink-subtle mt-1">
                Los duplicados, temporales o archivos que envíes a cuarentena aparecerán aquí antes de borrarse definitivamente.
              </p>
            </div>
          ) : (
            <div className="bg-surface border border-line rounded-lg overflow-hidden divide-y divide-line-soft">
              {quarantinedFiles.map((file) => {
                const daysRemaining =
                  retentionPolicy.enabled && file.trashedAt
                    ? getQuarantineDaysRemaining(file.trashedAt, retentionPolicy.retentionDays)
                    : null;

                return (
                  <div
                    key={file.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileMediaThumb file={file} size="sm" />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">{file.name}</div>
                        <div className="text-xs text-ink-subtle truncate">
                          Origen: <span className="font-mono">{file.originalFolderBeforeQuarantine || 'Raíz'}</span>
                          {' · '}
                          <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                          {file.trashedAt
                            ? ` · ${new Date(file.trashedAt).toLocaleString('es-ES', {
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}`
                            : ''}
                          {daysRemaining !== null && (
                            <>
                              {' · '}
                              <span
                                className={
                                  daysRemaining <= 0 ? 'text-danger font-semibold' : 'text-ink-muted'
                                }
                              >
                                {daysRemaining <= 0
                                  ? 'Vencido para purga'
                                  : `Expira en ${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'}`}
                              </span>
                            </>
                          )}
                        </div>
                        {file.trashReason && (
                          <div className="text-[11px] text-ink-subtle truncate mt-0.5">{file.trashReason}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 pl-12 sm:pl-0">
                      <button
                        type="button"
                        onClick={() => onRestoreFromQuarantine([file.id])}
                        className="px-3 py-1.5 text-xs font-medium text-accent bg-accent-soft hover:opacity-90 rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        Restaurar
                      </button>
                      <button
                        type="button"
                        onClick={() => setPurgeTargetIds([file.id])}
                        aria-label={`Eliminar definitivamente ${file.name}`}
                        className="px-3 py-1.5 text-xs font-medium text-danger bg-danger-soft border border-danger-border rounded-md hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Borrar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Side-by-Side Comparison Modal with Zoom & Technical Matrix */}
      {compareGroup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line rounded-lg w-full max-w-5xl max-h-[88vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-line">
              <div>
                <h3 id="compare-title" className="text-base font-display font-semibold text-ink">
                  Comparación técnica lado a lado
                </h3>
                <p className="text-xs text-ink-subtle mt-0.5">{compareGroup.matchReason}</p>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2">
                <div
                  className="flex items-center bg-surface-subtle p-1 rounded-md border border-line"
                  role="group"
                  aria-label="Nivel de zoom de comparación"
                >
                  <button
                    type="button"
                    onClick={() => {
                      const idx = ZOOM_LEVELS.indexOf(compareZoom as (typeof ZOOM_LEVELS)[number]);
                      if (idx > 0) setCompareZoom(ZOOM_LEVELS[idx - 1]);
                    }}
                    disabled={compareZoom <= 100}
                    aria-label="Reducir zoom"
                    className="p-1 text-ink-subtle hover:text-ink disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  {ZOOM_LEVELS.map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setCompareZoom(z)}
                      aria-pressed={compareZoom === z}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded whitespace-nowrap cursor-pointer ${
                        compareZoom === z
                          ? 'bg-surface text-ink font-semibold shadow-xs'
                          : 'text-ink-subtle hover:text-ink'
                      }`}
                    >
                      {z}%
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const idx = ZOOM_LEVELS.indexOf(compareZoom as (typeof ZOOM_LEVELS)[number]);
                      if (idx >= 0 && idx < ZOOM_LEVELS.length - 1) setCompareZoom(ZOOM_LEVELS[idx + 1]);
                    }}
                    disabled={compareZoom >= 300}
                    aria-label="Ampliar zoom"
                    className="p-1 text-ink-subtle hover:text-ink disabled:opacity-40 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  {compareZoom !== 100 && (
                    <button
                      type="button"
                      onClick={() => setCompareZoom(100)}
                      aria-label="Restablecer zoom"
                      className="p-1 text-accent hover:opacity-80 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setCompareGroup(null)}
                  aria-label="Cerrar comparación"
                  className="p-1.5 text-ink-subtle hover:text-ink rounded cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5">
              {compareGroup.files.map((file) => {
                const isKeeper = file.id === compareGroup.keeperId;
                const megapixels =
                  file.width && file.height
                    ? ((file.width * file.height) / 1_000_000).toFixed(1)
                    : null;
                const metaText = [
                  file.mediaMeta?.cameraMake,
                  file.mediaMeta?.cameraModel,
                  file.mediaMeta?.dateTaken?.slice(0, 10),
                  file.mediaMeta?.artist,
                  file.mediaMeta?.album,
                  file.mediaMeta?.year,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={file.id}
                    className={`border rounded-lg p-4 flex flex-col gap-3 ${
                      isKeeper ? 'border-ok bg-ok-soft' : 'border-line bg-surface'
                    }`}
                  >
                    {file.thumbnailUrl ? (
                      <div className="w-full h-56 rounded-md border border-line bg-surface-subtle overflow-auto">
                        <img
                          src={file.thumbnailUrl}
                          alt={file.name}
                          style={{ width: `${compareZoom}%`, maxWidth: 'none' }}
                          className={
                            compareZoom === 100
                              ? 'w-full h-full object-contain'
                              : 'block h-auto min-h-full object-contain'
                          }
                        />
                      </div>
                    ) : (
                      <FileMediaThumb file={file} size="lg" />
                    )}

                    <div className="text-sm font-semibold text-ink break-all">{file.name}</div>
                    <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 gap-x-2 text-xs">
                      <dt className="text-ink-subtle">Carpeta</dt>
                      <dd className="font-mono text-ink break-all">
                        {file.folder || 'Raíz'}
                        {file.sourceRoot === 'secondary' && (
                          <span className="ml-1.5 text-[11px] font-sans text-accent">
                            (Carpeta B{file.sourceFolderName ? `: ${file.sourceFolderName}` : ''})
                          </span>
                        )}
                      </dd>
                      <dt className="text-ink-subtle">Tamaño</dt>
                      <dd className="font-mono tabular-nums text-ink">{formatBytes(file.sizeBytes)}</dd>
                      <dt className="text-ink-subtle">Resolución</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {file.width && file.height
                          ? `${file.width} × ${file.height}${megapixels ? ` (${megapixels} MP)` : ''}`
                          : 'No aplica'}
                      </dd>
                      <dt className="text-ink-subtle">Nitidez</dt>
                      <dd className="font-mono tabular-nums text-ink">
                        {file.visualQuality ? (
                          <span
                            className={
                              file.visualQuality.isBlurry
                                ? 'text-warn font-semibold'
                                : file.visualQuality.isScreenshot
                                  ? 'text-accent font-semibold'
                                  : 'text-ok font-semibold'
                            }
                          >
                            {file.visualQuality.sharpnessScore}/100 ·{' '}
                            {file.visualQuality.isBlurry
                              ? 'Borrosa'
                              : file.visualQuality.isScreenshot
                                ? 'Captura'
                                : 'Nítida'}
                          </span>
                        ) : (
                          'Sin análisis visual'
                        )}
                      </dd>
                      {file.durationSec !== undefined && (
                        <>
                          <dt className="text-ink-subtle">Duración</dt>
                          <dd className="font-mono tabular-nums text-ink">
                            {formatDuration(file.durationSec)}
                          </dd>
                        </>
                      )}
                      <dt className="text-ink-subtle">EXIF / ID3</dt>
                      <dd className="text-ink truncate" title={metaText || undefined}>
                        {metaText || 'Sin etiquetas incrustadas'}
                      </dd>
                      <dt className="text-ink-subtle">SHA-256</dt>
                      <dd className="font-mono text-[11px] text-ink-muted truncate" title={file.sha256}>
                        {file.sha256}
                      </dd>
                    </dl>
                    <div className="pt-2 mt-auto">
                      {isKeeper ? (
                        <span className="text-xs font-semibold text-ok">
                          Seleccionado para conservar
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onSetGroupKeeper(compareGroup.id, file.id);
                            setCompareGroup({ ...compareGroup, keeperId: file.id });
                          }}
                          className="w-full py-2 text-xs font-medium bg-[#0067C0] hover:bg-[#00559E] text-white rounded-md transition-colors cursor-pointer"
                        >
                          Elegir como original
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Move to Quarantine Confirmation Dialog */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-del-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line rounded-lg w-full max-w-md p-6">
            <h3 id="confirm-del-title" className="text-base font-display font-semibold text-ink">
              Mover duplicados a cuarentena
            </h3>
            <p className="text-sm text-ink-muted mt-2 leading-relaxed">
              Se moverán <strong className="text-ink tabular-nums">{toQuarantineFiles.length} archivos</strong> duplicados a{' '}
              <code className="text-xs font-mono bg-surface-subtle px-1 py-0.5 rounded">_Cuarentena_OrdenaIA</code>{' '}
              liberando <strong className="text-ok tabular-nums">{formatBytes(totalReclaimable)}</strong>. Podrás restaurarlos cuando quieras desde la pestaña Cuarentena o el Historial.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-xs font-medium text-ink-muted border border-line rounded-md hover:bg-surface-hover cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmQuarantine}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer"
              >
                Sí, mover a cuarentena
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Purge Confirmation Dialog */}
      {purgeTargetIds && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-purge-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-danger-border rounded-lg w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <div>
                <h3 id="confirm-purge-title" className="text-base font-display font-semibold text-ink">
                  Eliminar definitivamente
                </h3>
                <p className="text-sm text-ink-muted mt-2 leading-relaxed">
                  Vas a eliminar permanentemente <strong className="text-ink tabular-nums">{purgeTargetIds.length} {purgeTargetIds.length === 1 ? 'archivo' : 'archivos'}</strong> de la cuarentena.
                  {hasDiskHandle
                    ? ' Esta acción borrará los archivos del disco y no se puede deshacer.'
                    : ' Esta acción los quitará de la vista y no se puede deshacer.'}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurgeTargetIds(null)}
                className="px-4 py-2 text-xs font-medium text-ink-muted border border-line rounded-md hover:bg-surface-hover cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmPurge}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-md cursor-pointer"
              >
                Eliminar para siempre
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
