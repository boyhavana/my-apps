import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  FolderMinus,
  FolderSync,
  GitMerge,
  Image as ImageIcon,
  Loader2,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AutoRule,
  CanonicalNamingPreference,
  ConsolidationGroup,
  OrganizationPlanItem,
  OrganizationStrategy,
  QualityProfile,
  WorkspaceFile,
} from '../types';
import {
  describeQualityWinner,
  evaluateAutoRules,
  formatBytes,
  isCrypticFilename,
} from '../utils/fileEngine';
import { FileMediaThumb } from './FileMediaThumb';

interface OrganizerViewProps {
  files: WorkspaceFile[];
  planItems: OrganizationPlanItem[];
  planSummary: string;
  strategy: OrganizationStrategy;
  onChangeStrategy: (s: OrganizationStrategy) => void;
  renamePattern: string;
  onChangeRenamePattern: (p: string) => void;
  onGenerateRulePlan: () => void;
  onGenerateAiPlan: () => Promise<void>;
  onBatchVisualIdentify: () => Promise<void>;
  batchProgress: { done: number; total: number } | null;
  isGeneratingAi: boolean;
  aiError: string | null;
  onTogglePlanItem: (id: string) => void;
  onUpdatePlanItemField: (id: string, field: 'suggestedFilename' | 'suggestedFolder', value: string) => void;
  onApplyPlan: () => Promise<void> | void;
  onDeleteJunk: (fileIds: string[]) => Promise<void> | void;
  autoRules: AutoRule[];
  onAddAutoRule: (rule: Omit<AutoRule, 'id'>) => void;
  onToggleAutoRule: (ruleId: string) => void;
  onDeleteAutoRule: (ruleId: string) => void;
  onApplyAutoRules: () => Promise<void> | void;
  // Auto-consolidate props
  consolidationGroups: ConsolidationGroup[];
  consolidationSummary: string;
  consolidationError: string | null;
  consolidationNotice: string | null;
  isConsolidating: boolean;
  namingPreference: CanonicalNamingPreference;
  onChangeNamingPreference: (pref: CanonicalNamingPreference) => void;
  groupBySeason: boolean;
  onChangeGroupBySeason: (v: boolean) => void;
  autoApplyConsolidation: boolean;
  onChangeAutoApplyConsolidation: (v: boolean) => void;
  qualityProfiles: QualityProfile[];
  activeQualityProfileId: string;
  onSelectQualityProfile: (id: string) => void;
  onUpdateQualityProfile: (profile: QualityProfile) => void;
  onCreateQualityProfile: (name: string) => void;
  onDeleteQualityProfile: (id: string) => void;
  onRunLocalConsolidation: () => Promise<void> | void;
  onAnalyzeConsolidation: () => Promise<void>;
  onUpdateConsolidationTargetFolder: (groupId: string, folder: string) => void;
  onSwapConsolidationKeeper: (groupId: string, itemIdx: number, newKeeperId: string) => void;
  onApplyConsolidation: () => Promise<void>;
  emptyFolders: string[];
  onCleanEmptyFolders: (folders: string[]) => Promise<void> | void;
  hasDiskHandle?: boolean;
  activeSubTab?: 'auto' | 'plan' | 'rules' | 'cleanup';
  onChangeSubTab?: (tab: 'auto' | 'plan' | 'rules' | 'cleanup') => void;
  onOpenDecisionTriage?: () => void;
}

const MATCH_TYPE_LABELS: Record<AutoRule['matchType'], string> = {
  extension: 'Extensión (ej. exe,msi)',
  category: 'Categoría',
  name_contains: 'Nombre contiene',
  min_size_mb: 'Tamaño mínimo (MB)',
  junk: 'Archivo temporal / basura',
};

export function OrganizerView({
  files,
  planItems,
  planSummary,
  strategy,
  onChangeStrategy,
  renamePattern,
  onChangeRenamePattern,
  onGenerateRulePlan,
  onGenerateAiPlan,
  onBatchVisualIdentify,
  batchProgress,
  isGeneratingAi,
  aiError,
  onTogglePlanItem,
  onUpdatePlanItemField,
  onApplyPlan,
  onDeleteJunk,
  autoRules,
  onAddAutoRule,
  onToggleAutoRule,
  onDeleteAutoRule,
  onApplyAutoRules,
  consolidationGroups,
  consolidationSummary,
  consolidationError,
  consolidationNotice,
  isConsolidating,
  namingPreference,
  onChangeNamingPreference,
  groupBySeason,
  onChangeGroupBySeason,
  autoApplyConsolidation,
  onChangeAutoApplyConsolidation,
  qualityProfiles,
  activeQualityProfileId,
  onSelectQualityProfile,
  onUpdateQualityProfile,
  onCreateQualityProfile,
  onDeleteQualityProfile,
  onRunLocalConsolidation,
  onAnalyzeConsolidation,
  onUpdateConsolidationTargetFolder,
  onSwapConsolidationKeeper,
  onApplyConsolidation,
  emptyFolders,
  onCleanEmptyFolders,
  hasDiskHandle = false,
  activeSubTab,
  onChangeSubTab,
  onOpenDecisionTriage,
}: OrganizerViewProps) {
  const [internalSubTab, setInternalSubTab] = useState<'auto' | 'plan' | 'rules' | 'cleanup'>('auto');
  const subTab = activeSubTab ?? internalSubTab;
  const setSubTab = (tab: 'auto' | 'plan' | 'rules' | 'cleanup') => {
    setInternalSubTab(tab);
    onChangeSubTab?.(tab);
  };
  const [showProfileEditor, setShowProfileEditor] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [confirmCleanEmpty, setConfirmCleanEmpty] = useState(false);

  // New rule form state
  const [ruleName, setRuleName] = useState('');
  const [ruleMatchType, setRuleMatchType] = useState<AutoRule['matchType']>('extension');
  const [rulePattern, setRulePattern] = useState('pdf,docx');
  const [ruleAction, setRuleAction] = useState<AutoRule['action']>('move');
  const [ruleTargetFolder, setRuleTargetFolder] = useState('Documentos/{AAAA}');

  const activeProfile = useMemo(
    () => qualityProfiles.find((p) => p.id === activeQualityProfileId) ?? qualityProfiles[0],
    [qualityProfiles, activeQualityProfileId]
  );

  const activeFiles = useMemo(() => files.filter((f) => !f.trashedAt), [files]);
  const fileMap = useMemo(() => new Map(files.map((f) => [f.id, f])), [files]);
  const junkFiles = useMemo(() => activeFiles.filter((f) => f.isJunk), [activeFiles]);
  const largeFiles = useMemo(
    () =>
      activeFiles
        .filter((f) => f.sizeBytes >= 30 * 1024 * 1024)
        .sort((a, b) => b.sizeBytes - a.sizeBytes),
    [activeFiles]
  );

  const crypticVisualCount = useMemo(
    () =>
      activeFiles.filter(
        (f) =>
          (f.category === 'Imágenes' || f.category === 'Videos') &&
          Boolean(f.thumbnailUrl) &&
          !f.aiInfo &&
          isCrypticFilename(f.name)
      ).length,
    [activeFiles]
  );

  const ruleMatches = useMemo(
    () => evaluateAutoRules(activeFiles, autoRules),
    [activeFiles, autoRules]
  );

  const consolidationStats = useMemo(() => {
    let duplicates = 0;
    let bytesToReclaim = 0;
    let keepers = 0;
    let sidecars = 0;
    for (const g of consolidationGroups) {
      for (const item of g.items) {
        keepers += 1;
        sidecars += item.sidecarFileIds?.length ?? 0;
        for (const dId of item.duplicateIds) {
          duplicates += 1;
          bytesToReclaim += fileMap.get(dId)?.sizeBytes ?? 0;
        }
      }
    }
    return { duplicates, bytesToReclaim, keepers, sidecars };
  }, [consolidationGroups, fileMap]);

  const selectedCount = planItems.filter((i) => i.selected).length;

  const moveFormat = (
    listKey: 'videoFormatOrder' | 'audioFormatOrder' | 'imageFormatOrder',
    idx: number,
    delta: -1 | 1
  ) => {
    if (!activeProfile) return;
    const nextList = [...activeProfile[listKey]];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= nextList.length) return;
    const tmp = nextList[idx];
    nextList[idx] = nextList[targetIdx];
    nextList[targetIdx] = tmp;
    onUpdateQualityProfile({ ...activeProfile, [listKey]: nextList });
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) return;
    if (ruleMatchType !== 'junk' && !rulePattern.trim()) return;
    if (ruleAction === 'move' && !ruleTargetFolder.trim()) return;
    onAddAutoRule({
      name: ruleName.trim(),
      enabled: true,
      matchType: ruleMatchType,
      pattern: ruleMatchType === 'junk' ? '' : rulePattern.trim(),
      action: ruleAction,
      targetFolder: ruleAction === 'quarantine' ? '_Cuarentena_OrdenaIA' : ruleTargetFolder.trim(),
    });
    setRuleName('');
    setRulePattern('');
  };

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    onCreateQualityProfile(newProfileName.trim());
    setNewProfileName('');
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-6 border-b border-line overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubTab('auto')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'auto'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Gestión automática ({consolidationGroups.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('plan')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'plan'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Organización y renombrado ({planItems.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('rules')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'rules'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Reglas automáticas ({autoRules.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('cleanup')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            subTab === 'cleanup'
              ? 'border-accent text-ink'
              : 'border-transparent text-ink-subtle hover:text-ink'
          }`}
        >
          Temporales y grandes ({junkFiles.length + largeFiles.length})
        </button>
      </div>

      {subTab === 'auto' ? (
        <div className="flex flex-col gap-5">
          {/* Empty folders cleanup banner */}
          {emptyFolders.length > 0 && (
            <section className="bg-surface border border-line rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <FolderMinus className="w-5 h-5 text-warn shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-ink">
                    {emptyFolders.length} {emptyFolders.length === 1 ? 'carpeta vacía detectada' : 'carpetas vacías detectadas'} tras unificar
                  </div>
                  <div className="text-xs font-mono text-ink-muted truncate mt-0.5">
                    {emptyFolders.join(' · ')}
                  </div>
                </div>
              </div>
              {confirmCleanEmpty ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void onCleanEmptyFolders(emptyFolders);
                      setConfirmCleanEmpty(false);
                    }}
                    className="h-9 px-3.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
                  >
                    Confirmar limpieza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCleanEmpty(false)}
                    className="h-9 px-3 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmCleanEmpty(true)}
                  className="h-9 px-3.5 bg-surface hover:bg-danger-soft border border-danger-border text-danger text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Eliminar {emptyFolders.length} {emptyFolders.length === 1 ? 'carpeta vacía' : 'carpetas vacías'}
                </button>
              )}
            </section>
          )}

          {/* Cross-language & Cross-format Consolidation Panel */}
          <section className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-4">
            <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-base font-display font-semibold text-ink flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-accent shrink-0" />
                  Consolidación inteligente multi-idioma y multi-formato
                </h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Unifica carpetas y archivos de la misma obra aunque tengan distinto idioma (ej. <strong className="text-ink">&ldquo;Lejos de mi&rdquo;</strong> y <strong className="text-ink">&ldquo;Uzak Şehir&rdquo;</strong>) o formato (<code className="font-mono">.mkv</code>, <code className="font-mono">.mp4</code>, <code className="font-mono">.avi</code>). Conserva el <strong className="text-ink">nombre original del mejor archivo</strong> y mueve sus subtítulos <code className="font-mono">.srt/.ass</code> junto al video ganador.
                </p>
              </div>
              {hasDiskHandle && (
                <span className="text-xs font-medium text-ok whitespace-nowrap shrink-0">
                  Listo para aplicar en disco
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div>
                <label htmlFor="naming-pref" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Nombre único para carpetas unificadas
                </label>
                <select
                  id="naming-pref"
                  value={namingPreference}
                  onChange={(e) => onChangeNamingPreference(e.target.value as CanonicalNamingPreference)}
                  className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm text-ink outline-none focus:border-accent"
                >
                  <option value="spanish">Nombre en español (ej. Lejos de mi)</option>
                  <option value="original">Título original (ej. Uzak Sehir)</option>
                  <option value="both">Español + original (ej. Lejos de mi (Uzak Sehir))</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="quality-profile" className="text-xs font-medium text-ink-muted">
                    Perfil de calidad
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowProfileEditor((v) => !v)}
                    className="text-[11px] font-medium text-accent hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    {showProfileEditor ? 'Ocultar editor' : 'Editar perfil'}
                  </button>
                </div>
                <select
                  id="quality-profile"
                  value={activeQualityProfileId}
                  onChange={(e) => onSelectQualityProfile(e.target.value)}
                  className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm text-ink outline-none focus:border-accent"
                >
                  {qualityProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Collapsible Quality Profile Editor */}
            {showProfileEditor && activeProfile && (
              <div className="bg-surface-hover border border-line rounded-md p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      Orden de formatos: {activeProfile.name}
                    </div>
                    <p className="text-[11px] text-ink-subtle mt-0.5">
                      Usa las flechas para priorizar qué extensión conservar cuando hay varias copias.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeProfile.preferSpanishOrSubs}
                        onChange={(e) =>
                          onUpdateQualityProfile({
                            ...activeProfile,
                            preferSpanishOrSubs: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#0067C0]"
                      />
                      <span>Priorizar español o subtítulos</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={activeProfile.preferResolution}
                        onChange={(e) =>
                          onUpdateQualityProfile({
                            ...activeProfile,
                            preferResolution: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#0067C0]"
                      />
                      <span>Priorizar resolución</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {(
                    [
                      ['videoFormatOrder', 'Video'],
                      ['audioFormatOrder', 'Audio'],
                      ['imageFormatOrder', 'Imágenes'],
                    ] as const
                  ).map(([listKey, label]) => (
                    <div key={listKey} className="bg-surface border border-line rounded-md p-3">
                      <div className="text-[11px] font-semibold text-ink-muted mb-2">{label}</div>
                      <div className="flex flex-col gap-1">
                        {activeProfile[listKey].slice(0, 6).map((ext, idx) => (
                          <div
                            key={ext}
                            className="flex items-center justify-between text-xs font-mono px-2 py-1 rounded bg-surface-hover"
                          >
                            <span className="text-ink">
                              {idx + 1}. .{ext.toUpperCase()}
                            </span>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveFormat(listKey, idx, -1)}
                                aria-label={`Subir .${ext}`}
                                className="p-0.5 text-ink-subtle hover:text-ink disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeProfile[listKey].slice(0, 6).length - 1}
                                onClick={() => moveFormat(listKey, idx, 1)}
                                aria-label={`Bajar .${ext}`}
                                className="p-0.5 text-ink-subtle hover:text-ink disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleAddProfile} className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      placeholder="Nombre del nuevo perfil…"
                      className="h-8 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent min-w-[240px]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Crear perfil
                    </button>
                  </div>
                  {!activeProfile.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => onDeleteQualityProfile(activeProfile.id)}
                      className="text-xs text-danger hover:underline cursor-pointer"
                    >
                      Eliminar este perfil
                    </button>
                  )}
                </form>
              </div>
            )}

            {/* Options row */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-muted">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={groupBySeason}
                  onChange={(e) => onChangeGroupBySeason(e.target.checked)}
                  className="w-4 h-4 accent-[#0067C0]"
                />
                <span>Agrupar por temporada (<code className="font-mono">Temporada 01</code>, <code className="font-mono">Temporada 02</code>)</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApplyConsolidation}
                  onChange={(e) => onChangeAutoApplyConsolidation(e.target.checked)}
                  className="w-4 h-4 accent-[#0067C0]"
                />
                <span>Ejecutar cambios automáticamente al finalizar</span>
              </label>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                <button
                  type="button"
                  onClick={() => {
                    void onRunLocalConsolidation();
                  }}
                  disabled={isConsolidating || activeFiles.length === 0}
                  className="min-h-10 px-4 py-2 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-2 max-w-full text-left cursor-pointer"
                >
                  <Zap className="w-4 h-4 shrink-0" />
                  <span>Consolidación rápida local</span>
                </button>

                <button
                  type="button"
                  onClick={onAnalyzeConsolidation}
                  disabled={isConsolidating || activeFiles.length === 0}
                  className="min-h-10 px-4 py-2 bg-surface hover:bg-surface-hover disabled:opacity-60 border border-line text-ink text-xs font-semibold rounded-md transition-colors flex items-center gap-2 max-w-full text-left cursor-pointer"
                >
                  {isConsolidating ? (
                    <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-accent shrink-0" />
                  )}
                  <span>
                    {isConsolidating
                      ? 'Analizando con motor híbrido…'
                      : 'Analizar con motor híbrido (Local + IA)'}
                  </span>
                </button>
              </div>

              {consolidationGroups.length > 0 && (
                <button
                  type="button"
                  onClick={onApplyConsolidation}
                  className="min-h-10 px-4 py-2 bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-2 max-w-full text-left cursor-pointer"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    Aplicar todo ({consolidationStats.keepers} mejores · {consolidationStats.duplicates} a cuarentena
                    {consolidationStats.sidecars > 0 ? ` · ${consolidationStats.sidecars} sub` : ''} · {formatBytes(consolidationStats.bytesToReclaim)})
                  </span>
                </button>
              )}
            </div>

            {consolidationNotice && (
              <div className="flex items-start gap-2 text-xs text-warn bg-surface-hover border border-line rounded-md p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{consolidationNotice}</span>
              </div>
            )}

            {consolidationError && (
              <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-border rounded-md p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{consolidationError}</span>
              </div>
            )}

            {consolidationSummary && (
              <p className="text-xs text-ink-muted bg-surface-hover border border-line rounded-md px-3 py-2.5 leading-relaxed">
                {consolidationSummary}
              </p>
            )}
          </section>

          {/* Consolidated Groups Preview / Result */}
          {consolidationGroups.length === 0 ? (
            <div className="bg-surface border border-line rounded-lg px-6 py-14 text-center">
              <GitMerge className="w-9 h-9 text-ink-subtle opacity-60 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-sm font-semibold text-ink">
                Elige &ldquo;Consolidación rápida local&rdquo; o el motor híbrido (Local + IA)
              </p>
              <p className="text-xs text-ink-subtle mt-1 max-w-lg mx-auto">
                En el ejemplo incluido encontrarás <strong className="text-ink">Lejos de mi</strong> y <strong className="text-ink">Uzak Sehir</strong> con episodios repetidos en <code className="font-mono">.mp4</code>, <code className="font-mono">.mkv</code>, <code className="font-mono">.avi</code> y subtítulos <code className="font-mono">.srt</code> listos para unificar.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {consolidationGroups.map((group) => (
                <section key={group.id} className="bg-surface border border-line rounded-lg overflow-hidden">
                  <div className="p-4 bg-surface-hover border-b border-line flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <h3 className="text-sm font-display font-semibold text-ink">
                          {group.canonicalTitle}
                        </h3>
                        <span className="text-xs text-ink-subtle">· {group.mediaType}</span>
                        <span className="text-xs text-ok font-medium">· {group.confidence}</span>
                        <span className="text-xs font-mono text-ink-subtle">
                          · {group.engine === 'ai' ? 'IA' : group.engine === 'hybrid' ? 'Híbrido' : 'Motor local'}
                        </span>
                      </div>
                      {group.detectedAliases.length > 0 && (
                        <div className="text-xs text-ink-subtle mt-0.5">
                          Nombres/carpetas equivalentes: {group.detectedAliases.join(' · ')}
                        </div>
                      )}
                      {group.explanation && (
                        <p className="text-xs text-ink-muted mt-1">{group.explanation}</p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 min-w-[260px]">
                      <label
                        htmlFor={`target-${group.id}`}
                        className="text-[11px] font-medium text-ink-subtle"
                      >
                        Carpeta única destino
                      </label>
                      <input
                        id={`target-${group.id}`}
                        type="text"
                        value={group.targetFolder}
                        onChange={(e) => onUpdateConsolidationTargetFolder(group.id, e.target.value)}
                        className="h-9 px-2.5 bg-surface border border-line rounded-md text-xs font-mono text-ink outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                  <div className="divide-y divide-line-soft">
                    {group.items.map((item, idx) => {
                      const keeper = fileMap.get(item.keeperId);
                      const duplicates = item.duplicateIds
                        .map((id) => fileMap.get(id))
                        .filter((f): f is WorkspaceFile => Boolean(f));
                      const sidecars = (item.sidecarFileIds ?? [])
                        .map((id) => fileMap.get(id))
                        .filter((f): f is WorkspaceFile => Boolean(f));
                      if (!keeper) return null;

                      const destPath = item.targetSubfolder
                        ? `${group.targetFolder}/${item.targetSubfolder}`
                        : group.targetFolder;

                      return (
                        <div key={`${group.id}-${idx}`} className="p-4 flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-ink">
                              {item.itemLabel}
                              {item.targetSubfolder ? (
                                <span className="text-ink-subtle font-normal"> · {item.targetSubfolder}</span>
                              ) : null}
                            </span>
                            <span className="text-[11px] text-ink-subtle">{item.reason}</span>
                          </div>

                          {/* Winning best-quality file */}
                          <div className="p-3 rounded-md bg-ok-soft border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <FileMediaThumb file={keeper} size="sm" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-ink truncate">
                                  {keeper.name}
                                </div>
                                <div className="text-[11px] font-mono text-ink-muted truncate">
                                  {keeper.folder || 'Raíz'} → {destPath}/{keeper.name}
                                </div>
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-ok whitespace-nowrap shrink-0 pl-12 sm:pl-0">
                              {describeQualityWinner(keeper, duplicates, activeProfile, sidecars.length > 0)}
                            </span>
                          </div>

                          {/* Linked sidecar subtitle files */}
                          {sidecars.length > 0 && (
                            <div className="pl-3 flex flex-col gap-1">
                              {sidecars.map((sub) => (
                                <div
                                  key={sub.id}
                                  className="flex items-center gap-2 text-[11px] text-ink-muted font-mono"
                                >
                                  <Subtitles className="w-3.5 h-3.5 text-accent shrink-0" />
                                  <span className="truncate">
                                    {sub.name} → {destPath}/{sub.name}
                                  </span>
                                  <span className="text-ok font-sans font-medium shrink-0">
                                    Se conserva junto al video
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Lower-quality duplicate files to Quarantine */}
                          {duplicates.map((dup) => (
                            <div
                              key={dup.id}
                              className="p-3 rounded-md bg-danger-soft border border-danger-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <FileMediaThumb file={dup} size="sm" />
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-ink truncate">
                                    {dup.name}
                                  </div>
                                  <div className="text-[11px] font-mono text-ink-subtle truncate">
                                    {dup.folder || 'Raíz'} · .{dup.extension.toUpperCase()}
                                    {dup.width && dup.height ? ` · ${dup.width}×${dup.height}` : ''}
                                    {' · '}
                                    {formatBytes(dup.sizeBytes)}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0 pl-12 sm:pl-0">
                                <span className="text-xs font-medium text-danger whitespace-nowrap">
                                  A cuarentena
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onSwapConsolidationKeeper(group.id, idx, dup.id)}
                                  className="text-xs font-medium text-accent hover:underline whitespace-nowrap cursor-pointer"
                                >
                                  Conservar esta
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      ) : subTab === 'plan' ? (
        <>
          {/* Strategy & Action Panel */}
          <div className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="org-strategy" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Regla de organización
                </label>
                <select
                  id="org-strategy"
                  value={strategy}
                  onChange={(e) => onChangeStrategy(e.target.value as OrganizationStrategy)}
                  className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm text-ink outline-none focus:border-accent"
                >
                  <option value="ai_smart">Inteligente por IA (reconoce aunque tengan nombres distintos)</option>
                  <option value="by_category">Por categoría (Imágenes, Videos, Audio, Documentos)</option>
                  <option value="by_date">Cronológica (AAAA / MM)</option>
                  <option value="by_extension">Por extensión (.jpg, .mp4, .pdf…)</option>
                  <option value="by_size">Por tamaño (Ligeros, Grandes, +100 MB)</option>
                </select>
              </div>
              <div>
                <label htmlFor="rename-pattern" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Patrón de renombrado limpio
                </label>
                <input
                  id="rename-pattern"
                  type="text"
                  value={renamePattern}
                  onChange={(e) => onChangeRenamePattern(e.target.value)}
                  className="w-full h-10 px-3 bg-surface border border-line rounded-md text-sm font-mono text-ink outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onGenerateAiPlan}
                  disabled={isGeneratingAi || activeFiles.length === 0}
                  className="h-10 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {isGeneratingAi ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {isGeneratingAi ? 'Analizando carpeta con IA…' : 'Generar plan con IA'}
                </button>

                <button
                  type="button"
                  onClick={onBatchVisualIdentify}
                  disabled={Boolean(batchProgress) || crypticVisualCount === 0}
                  className="h-10 px-4 bg-surface hover:bg-surface-hover disabled:opacity-50 border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  {batchProgress ? (
                    <Loader2 className="w-4 h-4 animate-spin text-accent" />
                  ) : (
                    <ImageIcon className="w-4 h-4 text-accent" />
                  )}
                  {batchProgress
                    ? `Analizando fotos (${batchProgress.done}/${batchProgress.total})…`
                    : `Análisis visual por lotes (${crypticVisualCount})`}
                </button>

                <button
                  type="button"
                  onClick={onGenerateRulePlan}
                  disabled={activeFiles.length === 0}
                  className="h-10 px-4 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <FolderSync className="w-4 h-4 text-ink-muted" />
                  Vista previa por reglas
                </button>

                {onOpenDecisionTriage && (
                  <button
                    type="button"
                    onClick={onOpenDecisionTriage}
                    disabled={activeFiles.length === 0}
                    className="h-10 px-4 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <CheckSquare className="w-4 h-4 text-accent" />
                    Triaje Decision 2
                  </button>
                )}
              </div>

              {planItems.length > 0 && (
                <button
                  type="button"
                  onClick={onApplyPlan}
                  disabled={selectedCount === 0}
                  className="h-10 px-4 bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Aplicar organización ({selectedCount})
                </button>
              )}
            </div>

            {aiError && (
              <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-border rounded-md p-3">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{aiError}</span>
              </div>
            )}

            {planSummary && (
              <p className="text-xs text-ink-muted bg-surface-hover border border-line rounded-md px-3 py-2.5 leading-relaxed">
                {planSummary}
              </p>
            )}
          </div>

          {/* Plan Table */}
          {planItems.length === 0 ? (
            <div className="bg-surface border border-line rounded-lg px-6 py-14 text-center">
              <Sparkles className="w-9 h-9 text-ink-subtle opacity-60 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-sm font-semibold text-ink">
                Aún no has generado un plan de organización
              </p>
              <p className="text-xs text-ink-subtle mt-1 max-w-md mx-auto">
                Usa <strong className="text-ink">Generar plan con IA</strong> o <strong className="text-ink">Análisis visual por lotes</strong> para identificar y renombrar fotos con nombres genéricos (<code>IMG_*</code>, <code>DSC_*</code>, <code>WA*</code>).
              </p>
            </div>
          ) : (
            <div className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-surface-hover text-[12px] font-medium text-ink-subtle">
                      <th className="py-2.5 pl-4 pr-2 w-10">
                        <span className="sr-only">Seleccionar</span>
                      </th>
                      <th className="py-2.5 px-3 font-medium">Actual</th>
                      <th className="py-2.5 px-3 font-medium">Nombre sugerido</th>
                      <th className="py-2.5 px-3 font-medium">Carpeta destino</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium hidden lg:table-cell">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {planItems.map((item) => (
                      <tr key={item.id} className={item.selected ? 'bg-surface' : 'bg-surface-hover opacity-60'}>
                        <td className="py-2.5 pl-4 pr-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={() => onTogglePlanItem(item.id)}
                            aria-label={`Incluir ${item.currentName}`}
                            className="w-4 h-4 accent-[#0067C0]"
                          />
                        </td>
                        <td className="py-2.5 px-3 max-w-[210px]">
                          <div className="text-xs font-medium text-ink truncate" title={item.currentName}>
                            {item.currentName}
                          </div>
                          <div className="text-[11px] font-mono text-ink-subtle truncate">
                            {item.currentFolder || 'Raíz'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <input
                            type="text"
                            value={item.suggestedFilename}
                            onChange={(e) =>
                              onUpdatePlanItemField(item.id, 'suggestedFilename', e.target.value)
                            }
                            aria-label={`Nombre sugerido para ${item.currentName}`}
                            className="w-full h-8 px-2 bg-surface-hover focus:bg-surface border border-line focus:border-accent rounded text-xs font-mono text-ink outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-3 min-w-[180px]">
                          <input
                            type="text"
                            value={item.suggestedFolder}
                            onChange={(e) =>
                              onUpdatePlanItemField(item.id, 'suggestedFolder', e.target.value)
                            }
                            aria-label={`Carpeta destino para ${item.currentName}`}
                            className="w-full h-8 px-2 bg-surface-hover focus:bg-surface border border-line focus:border-accent rounded text-xs font-mono text-ink outline-none"
                          />
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-xs text-ink-muted hidden lg:table-cell max-w-[240px]">
                          {item.isJunkCandidate ? (
                            <span className="text-warn font-medium">Temporal · </span>
                          ) : null}
                          {item.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : subTab === 'rules' ? (
        <div className="flex flex-col gap-5">
          {/* Active rules bar */}
          <div className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">Reglas automáticas guardadas</h3>
                <p className="text-xs text-ink-subtle mt-0.5">
                  Usa variables <code className="font-mono">{'{AAAA}'}</code>, <code className="font-mono">{'{MM}'}</code> y <code className="font-mono">{'{CATEGORIA}'}</code> en la carpeta destino.
                </p>
              </div>
              <button
                type="button"
                onClick={onApplyAutoRules}
                disabled={ruleMatches.length === 0}
                className="h-9 px-4 bg-[#15803D] hover:bg-[#166534] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-md flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Aplicar reglas ahora ({ruleMatches.length} coincidencias)
              </button>
            </div>

            {autoRules.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-ink-subtle">
                No tienes reglas creadas todavía. Agrega una abajo para automatizar tu carpeta.
              </div>
            ) : (
              <div className="divide-y divide-line-soft">
                {autoRules.map((rule) => (
                  <div
                    key={rule.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <label className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={() => onToggleAutoRule(rule.id)}
                        className="mt-1 w-4 h-4 accent-[#0067C0] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className={`text-sm font-medium ${rule.enabled ? 'text-ink' : 'text-ink-subtle'}`}>
                          {rule.name}
                        </div>
                        <div className="text-xs text-ink-subtle mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span>{MATCH_TYPE_LABELS[rule.matchType]}</span>
                          {rule.pattern && <code className="font-mono text-ink-muted">{rule.pattern}</code>}
                          <span aria-hidden="true">→</span>
                          <span className={rule.action === 'quarantine' ? 'text-danger font-medium' : 'font-mono text-accent'}>
                            {rule.action === 'quarantine' ? 'Mover a cuarentena' : rule.targetFolder}
                          </span>
                        </div>
                      </div>
                    </label>
                    <button
                      type="button"
                      onClick={() => onDeleteAutoRule(rule.id)}
                      aria-label={`Eliminar regla ${rule.name}`}
                      className="p-1.5 text-ink-subtle hover:text-danger rounded self-end sm:self-center cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* New rule form */}
          <form onSubmit={handleCreateRule} className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <h3 className="text-sm font-semibold text-ink">Crear nueva regla</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div className="lg:col-span-2">
                <label htmlFor="new-rule-name" className="block text-xs font-medium text-ink-muted mb-1">
                  Nombre de la regla
                </label>
                <input
                  id="new-rule-name"
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Ej. Archivar PDFs por año"
                  className="w-full h-9 px-3 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="new-rule-type" className="block text-xs font-medium text-ink-muted mb-1">
                  Condición
                </label>
                <select
                  id="new-rule-type"
                  value={ruleMatchType}
                  onChange={(e) => setRuleMatchType(e.target.value as AutoRule['matchType'])}
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                >
                  <option value="extension">Extensión</option>
                  <option value="category">Categoría</option>
                  <option value="name_contains">Nombre contiene</option>
                  <option value="min_size_mb">Tamaño mínimo (MB)</option>
                  <option value="junk">Archivo temporal</option>
                </select>
              </div>

              <div>
                <label htmlFor="new-rule-pattern" className="block text-xs font-medium text-ink-muted mb-1">
                  Valor
                </label>
                {ruleMatchType === 'category' ? (
                  <select
                    id="new-rule-pattern"
                    value={rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                  >
                    <option value="Imágenes">Imágenes</option>
                    <option value="Videos">Videos</option>
                    <option value="Audio">Audio</option>
                    <option value="Documentos">Documentos</option>
                    <option value="Instaladores">Instaladores</option>
                    <option value="Comprimidos">Comprimidos</option>
                    <option value="Otros">Otros</option>
                  </select>
                ) : (
                  <input
                    id="new-rule-pattern"
                    type="text"
                    disabled={ruleMatchType === 'junk'}
                    value={ruleMatchType === 'junk' ? '' : rulePattern}
                    onChange={(e) => setRulePattern(e.target.value)}
                    placeholder={
                      ruleMatchType === 'extension'
                        ? 'pdf,docx'
                        : ruleMatchType === 'min_size_mb'
                          ? '50'
                          : 'factura'
                    }
                    className="w-full h-9 px-3 bg-surface disabled:opacity-50 border border-line rounded-md text-xs font-mono text-ink outline-none focus:border-accent"
                  />
                )}
              </div>

              <div>
                <label htmlFor="new-rule-action" className="block text-xs font-medium text-ink-muted mb-1">
                  Acción
                </label>
                <select
                  id="new-rule-action"
                  value={ruleAction}
                  onChange={(e) => setRuleAction(e.target.value as AutoRule['action'])}
                  className="w-full h-9 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
                >
                  <option value="move">Mover a carpeta</option>
                  <option value="quarantine">Enviar a cuarentena</option>
                </select>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1 max-w-md">
                {ruleAction === 'move' && (
                  <>
                    <label htmlFor="new-rule-target" className="block text-xs font-medium text-ink-muted mb-1">
                      Carpeta destino
                    </label>
                    <input
                      id="new-rule-target"
                      type="text"
                      value={ruleTargetFolder}
                      onChange={(e) => setRuleTargetFolder(e.target.value)}
                      placeholder="Documentos/{AAAA}/{MM}"
                      className="w-full h-9 px-3 bg-surface border border-line rounded-md text-xs font-mono text-ink outline-none focus:border-accent"
                    />
                  </>
                )}
              </div>
              <button
                type="submit"
                className="h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Guardar regla
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Junk / Temp files */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3.5 border-b border-line flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">Archivos temporales y basura</h3>
                <p className="text-xs text-ink-subtle">
                  Thumbs.db, descargas interrumpidas y bloqueos de Office
                </p>
              </div>
              {junkFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => onDeleteJunk(junkFiles.map((f) => f.id))}
                  className="px-3 py-1.5 bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  A cuarentena
                </button>
              )}
            </div>
            {junkFiles.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-ink-subtle">
                No se detectaron archivos temporales ni basura de sistema.
              </div>
            ) : (
              <ul className="divide-y divide-line-soft">
                {junkFiles.map((file) => (
                  <li key={file.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileMediaThumb file={file} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">{file.name}</div>
                        <div className="text-[11px] text-ink-subtle truncate">
                          {file.note || 'Archivo temporal'} · {formatBytes(file.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteJunk([file.id])}
                      aria-label={`Enviar temporal ${file.name} a cuarentena`}
                      className="p-1.5 text-danger hover:bg-danger-soft rounded shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Large files */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3.5 border-b border-line">
              <h3 className="text-sm font-semibold text-ink">Archivos más pesados (&gt;30 MB)</h3>
              <p className="text-xs text-ink-subtle">
                Revisa videos, instaladores y copias comprimidas que ocupan más disco
              </p>
            </div>
            {largeFiles.length === 0 ? (
              <div className="px-5 py-10 text-center text-xs text-ink-subtle">
                No hay archivos mayores a 30 MB en esta carpeta.
              </div>
            ) : (
              <ul className="divide-y divide-line-soft">
                {largeFiles.map((file) => (
                  <li key={file.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileMediaThumb file={file} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">{file.name}</div>
                        <div className="text-[11px] text-ink-subtle truncate">
                          {file.category} · {file.folder || 'Raíz'}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold tabular-nums text-ink shrink-0">
                      {formatBytes(file.sizeBytes)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
