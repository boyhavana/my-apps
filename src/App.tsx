import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Cpu,
  FolderOpen,
  Globe,
  History,
  Layers,
  Menu,
  Monitor,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  AiIdentification,
  AppTab,
  AutoRule,
  CanonicalNamingPreference,
  ConsolidationGroup,
  KeeperStrategy,
  NotificationPermissionState,
  NotificationPreferences,
  OperationHistoryEntry,
  OrganizationPlanItem,
  OrganizationStrategy,
  QualityProfile,
  QuarantineRetentionPolicy,
  SavedFolderHandleMeta,
  ScanProgress,
  SemanticSearchMatch,
  ThemeMode,
  WebReferenceResult,
  WorkspaceFile,
} from './types';
import { createDemoFiles, DEFAULT_AUTO_RULES, DEMO_ROOT_PATH } from './data/demoWorkspace';
import {
  buildLocalConsolidationPlan,
  buildRuleBasedPlan,
  DEFAULT_QUALITY_PROFILES,
  evaluateAutoRules,
  findDuplicateGroups,
  findEmptyFoldersAfterMoves,
  findSidecarFiles,
  formatBytes,
  isCrypticFilename,
  normalizeWindowsFolder,
  sanitizeWindowsFilename,
  selectBestQualityFile,
} from './utils/fileEngine';
import {
  decodeAudioUrlToMono16k,
  deleteFilePermanentlyOnDisk,
  type FileSystemDirectoryHandleLike,
  fingerprintDirectoryHandle,
  imageUrlToCompressedBase64,
  moveFileAcrossRoots,
  moveFileOnDisk,
  pickWindowsDirectory,
  processFileToWorkspaceItem,
  quarantineFileOnDisk,
  removeDirectoryIfEmptyOnDisk,
  scanExistingDirectoryHandle,
} from './utils/browserFs';
import {
  DEFAULT_QUARANTINE_RETENTION,
  findExpiredQuarantineFiles,
  normalizeQuarantineRetention,
} from './utils/quarantineRetention';
import {
  deleteSavedFolderHandle,
  getSavedFolderHandle,
  listSavedFolderHandles,
  reconnectDirectoryHandle,
  saveFolderHandle,
} from './utils/handleStore';
import {
  buildConsolidationNotificationPayload,
  buildQuarantineNotificationPayload,
  buildTestNotificationPayload,
  DEFAULT_NOTIFICATION_PREFS,
  dispatchWindowsToast,
  getNotificationPermissionState,
  normalizeNotificationPrefs,
  requestWindowsNotificationPermission,
  shouldSendNotification,
} from './utils/windowsNotifications';
import { ExplorerView } from './components/ExplorerView';
import { DuplicatesView } from './components/DuplicatesView';
import { OrganizerView } from './components/OrganizerView';
import { WebReferencesView } from './components/WebReferencesView';
import { WindowsIntegrationView } from './components/WindowsIntegrationView';
import { HistoryView } from './components/HistoryView';
import { GeminiStudioView, type StudioSubTab } from './components/GeminiStudioView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { LocalAiPanel, type LocalAiMessage } from './components/LocalAiPanel';
import { useOpenSourceModel } from './hooks/useOpenSourceModel';
import {
  normalizePromptText,
  runLocalAiInstruction,
  scoreFilesLocally,
  type LocalAiAction,
} from './utils/localAiAgent';
import {
  buildAiIdentificationFromClip,
  buildSmolLmMessages,
  buildTranscriptSnippet,
  CLIP_PHOTO_LABELS,
  parseSmolLmReply,
} from './utils/openSourceAi';
import type { MetadataFilterCriteria } from './utils/metadataFilter';

const STORAGE_KEY_HISTORY = 'ordenaia_history_v1';
const STORAGE_KEY_ROOT = 'ordenaia_root_v1';
const STORAGE_KEY_THEME = 'ordenaia_theme_v1';
const STORAGE_KEY_RULES = 'ordenaia_rules_v1';
const STORAGE_KEY_PROFILES = 'ordenaia_quality_profiles_v1';
const STORAGE_KEY_ACTIVE_PROFILE = 'ordenaia_active_quality_profile_v1';
const STORAGE_KEY_NOTIF_PREFS = 'ordenaia_notification_prefs_v1';
const STORAGE_KEY_RETENTION = 'ordenaia_quarantine_retention_v1';

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof FolderOpen }> = [
  { id: 'explorer', label: 'Explorador', icon: FolderOpen },
  { id: 'duplicates', label: 'Duplicados', icon: Copy },
  { id: 'organizer', label: 'Organizador IA', icon: Sparkles },
  { id: 'references', label: 'Referencias Web', icon: Globe },
  { id: 'studio', label: 'Estudio Gemini', icon: Layers },
  { id: 'windows', label: 'Integración Windows', icon: Monitor },
  { id: 'history', label: 'Historial', icon: History },
];

const TAB_TITLES: Record<AppTab, string> = {
  explorer: 'Explorador de archivos',
  duplicates: 'Duplicados y cuarentena',
  organizer: 'Organizador inteligente IA',
  references: 'Referencias multimedia en internet',
  studio: 'Estudio Gemini (Decisiones, Docs, Voz y Live)',
  windows: 'Integración con Windows',
  history: 'Historial y recuperación',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('tab');
      if (
        param === 'explorer' ||
        param === 'duplicates' ||
        param === 'organizer' ||
        param === 'references' ||
        param === 'studio' ||
        param === 'windows' ||
        param === 'history'
      ) {
        return param;
      }
    } catch {
      // ignore URL errors
    }
    return 'explorer';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_THEME);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore storage errors
    }
    return 'system';
  });

  const [files, setFiles] = useState<WorkspaceFile[]>(() => createDemoFiles());
  const [rootPath, setRootPath] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_ROOT) || DEMO_ROOT_PATH;
    } catch {
      return DEMO_ROOT_PATH;
    }
  });
  const [dataSourceLabel, setDataSourceLabel] = useState<'demo' | 'local'>('demo');
  const [hasDiskHandle, setHasDiskHandle] = useState(false);
  const dirHandleRef = useRef<FileSystemDirectoryHandleLike | null>(null);
  const secondaryDirHandleRef = useRef<FileSystemDirectoryHandleLike | null>(null);
  const [secondaryRootPath, setSecondaryRootPath] = useState<string | null>(null);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);

  const [keeperStrategy, setKeeperStrategy] = useState<KeeperStrategy>('highest_quality');
  const [visualThreshold, setVisualThreshold] = useState<number>(85);
  const [keeperOverrides, setKeeperOverrides] = useState<Record<string, string>>({});

  const [orgStrategy, setOrgStrategy] = useState<OrganizationStrategy>('ai_smart');
  const [renamePattern, setRenamePattern] = useState<string>('AAAA-MM-DD_nombre-limpio.ext');
  const [planItems, setPlanItems] = useState<OrganizationPlanItem[]>([]);
  const [planSummary, setPlanSummary] = useState<string>('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [consolidationGroups, setConsolidationGroups] = useState<ConsolidationGroup[]>([]);
  const [consolidationSummary, setConsolidationSummary] = useState<string>('');
  const [consolidationError, setConsolidationError] = useState<string | null>(null);
  const [consolidationNotice, setConsolidationNotice] = useState<string | null>(null);
  const [isConsolidating, setIsConsolidating] = useState(false);
  const [namingPreference, setNamingPreference] = useState<CanonicalNamingPreference>('spanish');
  const [groupBySeason, setGroupBySeason] = useState(false);
  const [autoApplyConsolidation, setAutoApplyConsolidation] = useState(false);
  const [emptyFolders, setEmptyFolders] = useState<string[]>([]);

  const [qualityProfiles, setQualityProfiles] = useState<QualityProfile[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_PROFILES);
      if (saved) {
        const parsed = JSON.parse(saved) as QualityProfile[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_QUALITY_PROFILES;
  });

  const [activeQualityProfileId, setActiveQualityProfileId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_ACTIVE_PROFILE) || DEFAULT_QUALITY_PROFILES[0].id;
    } catch {
      return DEFAULT_QUALITY_PROFILES[0].id;
    }
  });

  const [savedFolders, setSavedFolders] = useState<SavedFolderHandleMeta[]>([]);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [isWatchingFolder, setIsWatchingFolder] = useState(false);
  const watchFingerprintRef = useRef<string>('');

  const [notificationPermission, setNotificationPermission] = useState<NotificationPermissionState>(
    () => getNotificationPermissionState()
  );
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_NOTIF_PREFS);
      if (saved) return normalizeNotificationPrefs(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
    return DEFAULT_NOTIFICATION_PREFS;
  });

  const [autoRules, setAutoRules] = useState<AutoRule[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_RULES);
      if (saved) {
        const parsed = JSON.parse(saved) as AutoRule[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_AUTO_RULES;
  });

  const [identifyingFileId, setIdentifyingFileId] = useState<string | null>(null);
  const [isTranscribingFileId, setIsTranscribingFileId] = useState<string | null>(null);
  const [isTranscribingGeminiFileId, setIsTranscribingGeminiFileId] = useState<string | null>(null);
  const [isEmbeddingFileId, setIsEmbeddingFileId] = useState<string | null>(null);
  const [studioSubTab, setStudioSubTab] = useState<StudioSubTab>('decision');
  const [identifyError, setIdentifyError] = useState<string | null>(null);

  const [retentionPolicy, setRetentionPolicy] = useState<QuarantineRetentionPolicy>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_RETENTION);
      if (saved) return normalizeQuarantineRetention(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
    return DEFAULT_QUARANTINE_RETENTION;
  });

  const [semanticMatches, setSemanticMatches] = useState<SemanticSearchMatch[] | null>(null);
  const [isSemanticSearching, setIsSemanticSearching] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  const [webRefResults, setWebRefResults] = useState<Record<string, WebReferenceResult>>({});
  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [webRefError, setWebRefError] = useState<string | null>(null);

  const [history, setHistory] = useState<OperationHistoryEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_HISTORY);
      return saved ? (JSON.parse(saved) as OperationHistoryEntry[]) : [];
    } catch {
      return [];
    }
  });

  const [toast, setToast] = useState<{ message: string; undoEntryId?: string } | null>(null);
  const [isLoadingFolder, setIsLoadingFolder] = useState(false);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const secondaryFolderInputRef = useRef<HTMLInputElement | null>(null);

  const [localAiOpen, setLocalAiOpen] = useState(false);
  const [localAiAutoExecute, setLocalAiAutoExecute] = useState(false);
  const [localAiMessages, setLocalAiMessages] = useState<LocalAiMessage[]>([]);
  const [isLocalAiThinking, setIsLocalAiThinking] = useState(false);
  const openSourceModel = useOpenSourceModel();
  const lastMatchedIdsRef = useRef<string[]>([]);
  const [organizerSubTab, setOrganizerSubTab] = useState<'auto' | 'plan' | 'rules' | 'cleanup'>('auto');
  const [explorerExternalCmd, setExplorerExternalCmd] = useState<{
    seq: number;
    clearFilters?: boolean;
    search?: string;
    category?: 'Todos' | WorkspaceFile['category'];
    activeFolder?: string | null;
    metadataFilter?: MetadataFilterCriteria;
    openMetadataPanel?: boolean;
  } | null>(null);

  // Sync Windows dark/light mode preference with documentElement .dark class
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const shouldBeDark = themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', shouldBeDark);
    };
    apply();
    try {
      localStorage.setItem(STORAGE_KEY_THEME, themeMode);
    } catch {
      // ignore storage errors
    }
    if (themeMode === 'system') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [themeMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(history.slice(0, 40)));
    } catch {
      // ignore storage errors
    }
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ROOT, rootPath);
    } catch {
      // ignore storage errors
    }
  }, [rootPath]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_RULES, JSON.stringify(autoRules));
    } catch {
      // ignore storage errors
    }
  }, [autoRules]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(qualityProfiles));
    } catch {
      // ignore storage errors
    }
  }, [qualityProfiles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE_PROFILE, activeQualityProfileId);
    } catch {
      // ignore storage errors
    }
  }, [activeQualityProfileId]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NOTIF_PREFS, JSON.stringify(notificationPrefs));
    } catch {
      // ignore storage errors
    }
  }, [notificationPrefs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_RETENTION, JSON.stringify(retentionPolicy));
    } catch {
      // ignore storage errors
    }
  }, [retentionPolicy]);

  // Keep notification permission in sync if user changes browser/Windows settings
  useEffect(() => {
    const syncPerm = () => setNotificationPermission(getNotificationPermissionState());
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
    };
  }, []);

  // Listen for Service Worker notification clicks so clicking a Windows Toast opens the right tab
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; tab?: AppTab } | null;
      if (data?.type === 'ORDENAIA_OPEN_TAB' && data.tab) {
        setActiveTab(data.tab);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onMessage);
    };
  }, []);

  useEffect(() => {
    void listSavedFolderHandles().then(setSavedFolders);
  }, []);

  // Global Ctrl+K shortcut to toggle Local AI Assistant
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLocalAiOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeQualityProfile = useMemo(
    () => qualityProfiles.find((p) => p.id === activeQualityProfileId) ?? qualityProfiles[0],
    [qualityProfiles, activeQualityProfileId]
  );

  // Refs so the background folder watcher always reads fresh settings without restarting its timer
  const watcherSettingsRef = useRef({
    autoApplyConsolidation,
    namingPreference,
    groupBySeason,
    activeQualityProfile,
    notificationPrefs,
    notificationPermission,
  });
  useEffect(() => {
    watcherSettingsRef.current = {
      autoApplyConsolidation,
      namingPreference,
      groupBySeason,
      activeQualityProfile,
      notificationPrefs,
      notificationPermission,
    };
  }, [
    autoApplyConsolidation,
    namingPreference,
    groupBySeason,
    activeQualityProfile,
    notificationPrefs,
    notificationPermission,
  ]);

  const executeConsolidationRef = useRef<
    | ((
        groupsToApply: ConsolidationGroup[],
        options?: { sourceFilesOverride?: WorkspaceFile[]; folderName?: string }
      ) => Promise<void>)
    | null
  >(null);

  const emitWindowsToast = (
    eventType: 'quarantine' | 'consolidation' | 'test',
    payload: Parameters<typeof dispatchWindowsToast>[0]
  ) => {
    const isDocumentHidden =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const allowed = shouldSendNotification({
      prefs: notificationPrefs,
      permission: notificationPermission,
      eventType,
      isDocumentHidden,
    });
    if (!allowed) return;
    void dispatchWindowsToast(payload, setActiveTab);
  };

  // Automatic folder watcher polling every 12s (also runs in background for native Windows Toast alerts)
  useEffect(() => {
    if (!isWatchingFolder || !hasDiskHandle) return;
    let cancelled = false;
    const check = async () => {
      if (cancelled) return;
      const handle = dirHandleRef.current;
      if (!handle) return;
      try {
        const nextFp = await fingerprintDirectoryHandle(handle);
        if (!watchFingerprintRef.current) {
          watchFingerprintRef.current = nextFp;
          return;
        }
        if (nextFp !== watchFingerprintRef.current) {
          watchFingerprintRef.current = nextFp;
          const rescanned = await scanExistingDirectoryHandle(handle, setScanProgress);
          if (cancelled) return;
          setFiles(rescanned.files);
          setScanProgress(null);

          const settings = watcherSettingsRef.current;
          if (settings.autoApplyConsolidation && executeConsolidationRef.current) {
            const localPlan = buildLocalConsolidationPlan(rescanned.files, {
              namingPreference: settings.namingPreference,
              groupBySeason: settings.groupBySeason,
              qualityProfile: settings.activeQualityProfile,
            });
            if (localPlan.groups.length > 0) {
              await executeConsolidationRef.current(localPlan.groups, {
                sourceFilesOverride: rescanned.files,
                folderName: rescanned.folderName,
              });
              // Refresh fingerprint after background reorganization to prevent self-triggering
              watchFingerprintRef.current = await fingerprintDirectoryHandle(handle);
              return;
            }
          }

          setToast({
            message: `Cambios detectados en "${rescanned.folderName}": ${rescanned.files.length} archivos sincronizados.`,
          });
        }
      } catch {
        // ignore transient read errors while OS finishes writing a file
      }
    };
    void check();
    const timer = setInterval(() => void check(), 12000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isWatchingFolder, hasDiskHandle]);

  const showToast = (message: string, undoEntryId?: string) => {
    setToast({ message, undoEntryId });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  const duplicateGroups = useMemo(() => {
    const raw = findDuplicateGroups(files, { visualThreshold, keeperStrategy });
    return raw.map((g) => {
      const override = keeperOverrides[g.id];
      if (!override || !g.fileIds.includes(override)) return g;
      const reclaimable = g.files
        .filter((f) => f.id !== override)
        .reduce((s, f) => s + f.sizeBytes, 0);
      return { ...g, keeperId: override, reclaimableBytes: reclaimable };
    });
  }, [files, visualThreshold, keeperStrategy, keeperOverrides]);

  const quarantinedFiles = useMemo(
    () =>
      files
        .filter((f) => Boolean(f.trashedAt))
        .sort((a, b) => (Date.parse(b.trashedAt || '') || 0) - (Date.parse(a.trashedAt || '') || 0)),
    [files]
  );

  const dupBadgeCount = useMemo(
    () => duplicateGroups.reduce((s, g) => s + Math.max(0, g.fileIds.length - 1), 0),
    [duplicateGroups]
  );

  const expiredQuarantineFiles = useMemo(
    () => findExpiredQuarantineFiles(files, retentionPolicy),
    [files, retentionPolicy]
  );

  const getHandleForFile = (file: WorkspaceFile): FileSystemDirectoryHandleLike | null =>
    file.sourceRoot === 'secondary' ? secondaryDirHandleRef.current : dirHandleRef.current;

  const pushHistory = (entry: Omit<OperationHistoryEntry, 'id' | 'timestamp'>): string => {
    const id = `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setHistory((prev) => [{ ...entry, id, timestamp: new Date().toISOString() }, ...prev]);
    return id;
  };

  const handleConnectWindowsFolder = async () => {
    setIsLoadingFolder(true);
    setScanProgress({ scanned: 0, currentName: 'Esperando selección de carpeta…' });
    try {
      const result = await pickWindowsDirectory((p) => setScanProgress(p), { sourceRoot: 'primary' });
      if (result.files.length === 0) {
        showToast('La carpeta seleccionada no contiene archivos legibles.');
        return;
      }
      const nextRoot = `C:\\${result.folderName}`;
      dirHandleRef.current = result.handle;
      secondaryDirHandleRef.current = null;
      setSecondaryRootPath(null);
      setHasDiskHandle(true);
      setFiles(result.files);
      setRootPath(nextRoot);
      setDataSourceLabel('local');
      setSelectedFileId(result.files[0]?.id ?? null);
      setPlanItems([]);
      setPlanSummary('');
      setConsolidationGroups([]);
      setEmptyFolders([]);
      setKeeperOverrides({});
      setSemanticMatches(null);
      watchFingerprintRef.current = await fingerprintDirectoryHandle(result.handle).catch(() => '');
      await saveFolderHandle(result.handle, nextRoot);
      setSavedFolders(await listSavedFolderHandles());
      showToast(
        `Carpeta "${result.folderName}" conectada con acceso real: ${result.files.length} archivos.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('aborted') || msg.includes('cancel')) {
        return;
      }
      folderInputRef.current?.click();
    } finally {
      setIsLoadingFolder(false);
      setScanProgress(null);
    }
  };

  const handleReconnectFolder = async (id: string) => {
    const rec = await getSavedFolderHandle(id);
    if (!rec) {
      showToast('No se pudo recuperar el acceso guardado. Vuelve a elegir la carpeta.');
      setSavedFolders(await listSavedFolderHandles());
      return;
    }
    const granted = await reconnectDirectoryHandle(rec.handle);
    if (!granted) {
      showToast(`Permiso denegado para "${rec.name}".`);
      return;
    }
    setIsLoadingFolder(true);
    setScanProgress({ scanned: 0, currentName: `Abriendo ${rec.name}…` });
    try {
      const result = await scanExistingDirectoryHandle(rec.handle, (p) => setScanProgress(p), undefined, {
        sourceRoot: 'primary',
      });
      dirHandleRef.current = result.handle;
      secondaryDirHandleRef.current = null;
      setSecondaryRootPath(null);
      setHasDiskHandle(true);
      setFiles(result.files);
      setRootPath(rec.rootPath || `C:\\${result.folderName}`);
      setDataSourceLabel('local');
      setSelectedFileId(result.files[0]?.id ?? null);
      setPlanItems([]);
      setConsolidationGroups([]);
      setEmptyFolders([]);
      setKeeperOverrides({});
      setSemanticMatches(null);
      watchFingerprintRef.current = await fingerprintDirectoryHandle(result.handle).catch(() => '');
      await saveFolderHandle(result.handle, rec.rootPath);
      setSavedFolders(await listSavedFolderHandles());
      showToast(`Carpeta "${result.folderName}" reanudada (${result.files.length} archivos).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al reanudar la carpeta.');
    } finally {
      setIsLoadingFolder(false);
      setScanProgress(null);
    }
  };

  const handleRemoveSavedFolder = async (id: string) => {
    await deleteSavedFolderHandle(id);
    setSavedFolders(await listSavedFolderHandles());
    showToast('Carpeta eliminada de accesos recordados.');
  };

  const handleFallbackFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    await ingestFileList(fileList, true);
    e.target.value = '';
  };

  const handleFallbackSecondaryFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    await ingestFileList(fileList, false, 'secondary');
    e.target.value = '';
  };

  const handleConnectSecondaryFolder = async () => {
    setIsLoadingFolder(true);
    setScanProgress({ scanned: 0, currentName: 'Seleccionando 2ª carpeta de Windows…' });
    try {
      const result = await pickWindowsDirectory((p) => setScanProgress(p), { sourceRoot: 'secondary' });
      if (result.files.length === 0) {
        showToast('La segunda carpeta no contiene archivos legibles.');
        return;
      }
      const nextSecondaryRoot = `C:\\${result.folderName}`;
      secondaryDirHandleRef.current = result.handle;
      setSecondaryRootPath(nextSecondaryRoot);
      setFiles((prev) => [
        ...prev.filter((f) => f.sourceRoot !== 'secondary'),
        ...result.files,
      ]);
      setDataSourceLabel('local');
      setConsolidationGroups([]);
      setPlanItems([]);
      showToast(
        `2ª carpeta "${result.folderName}" unificada con "${rootPath}": ${result.files.length} archivos combinados.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('aborted') || msg.includes('cancel')) {
        return;
      }
      secondaryFolderInputRef.current?.click();
    } finally {
      setIsLoadingFolder(false);
      setScanProgress(null);
    }
  };

  const handleDisconnectSecondaryFolder = () => {
    secondaryDirHandleRef.current = null;
    setSecondaryRootPath(null);
    setFiles((prev) => prev.filter((f) => f.sourceRoot !== 'secondary'));
    setConsolidationGroups([]);
    setPlanItems([]);
    showToast('Segunda carpeta desconectada de la vista unificada.');
  };

  const ingestFileList = async (
    fileList: FileList,
    replaceExisting: boolean,
    sourceRoot: 'primary' | 'secondary' = 'primary'
  ) => {
    setIsLoadingFolder(true);
    try {
      const arr = Array.from(fileList).slice(0, 5000);
      const processed: WorkspaceFile[] = [];
      let detectedFolderName = sourceRoot === 'secondary' ? 'Carpeta_B' : 'Carpeta_Windows';
      for (let i = 0; i < arr.length; i++) {
        const f = arr[i];
        const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        if (i === 0 && rel.includes('/')) {
          detectedFolderName = rel.split('/')[0];
        }
        if (i === 0 || i === arr.length - 1 || (i + 1) % 3 === 0) {
          setScanProgress({ scanned: i + 1, total: arr.length, currentName: f.name });
        }
        processed.push(
          await processFileToWorkspaceItem(f, rel, 'upload', i, {
            sourceRoot,
            sourceFolderName: detectedFolderName,
          })
        );
      }
      if (replaceExisting && sourceRoot === 'primary') {
        dirHandleRef.current = null;
        secondaryDirHandleRef.current = null;
        setSecondaryRootPath(null);
        setHasDiskHandle(false);
        setIsWatchingFolder(false);
        setFiles(processed);
        setRootPath(`C:\\${detectedFolderName}`);
        setDataSourceLabel('local');
        setPlanItems([]);
        setPlanSummary('');
        setConsolidationGroups([]);
        setEmptyFolders([]);
        setKeeperOverrides({});
        setSemanticMatches(null);
      } else if (sourceRoot === 'secondary') {
        secondaryDirHandleRef.current = null;
        setSecondaryRootPath(`C:\\${detectedFolderName}`);
        setFiles((prev) => [
          ...prev.filter((f) => f.sourceRoot !== 'secondary'),
          ...processed,
        ]);
        setDataSourceLabel('local');
      } else {
        setFiles((prev) => [...processed, ...prev]);
      }
      setSelectedFileId(processed[0]?.id ?? null);
      showToast(
        `${processed.length} archivo${processed.length === 1 ? '' : 's'} analizado${processed.length === 1 ? '' : 's'} con EXIF/ID3/FLAC/PDF, SHA-256 y nitidez visual.`
      );
    } finally {
      setIsLoadingFolder(false);
      setScanProgress(null);
    }
  };

  const handleRestoreDemo = () => {
    dirHandleRef.current = null;
    secondaryDirHandleRef.current = null;
    setSecondaryRootPath(null);
    setHasDiskHandle(false);
    setIsWatchingFolder(false);
    setFiles(createDemoFiles());
    setRootPath(DEMO_ROOT_PATH);
    setDataSourceLabel('demo');
    setSelectedFileId(null);
    setPlanItems([]);
    setPlanSummary('');
    setConsolidationGroups([]);
    setConsolidationSummary('');
    setConsolidationNotice(null);
    setEmptyFolders([]);
    setKeeperOverrides({});
    setSemanticMatches(null);
    showToast('Carpeta de ejemplo restaurada.');
  };

  const handleQuarantineFiles = async (
    fileIds: string[],
    type: OperationHistoryEntry['type'],
    description: string,
    options?: { suppressNotification?: boolean; sourceFilesOverride?: WorkspaceFile[] }
  ) => {
    if (fileIds.length === 0) return;
    const idSet = new Set(fileIds);
    const now = new Date().toISOString();
    const baseFiles = options?.sourceFilesOverride ?? files;

    const updatedDiskPaths = new Map<string, string>();
    const failedIds = new Set<string>();
    let firstError: string | null = null;

    for (const f of baseFiles) {
      if (!idSet.has(f.id) || f.trashedAt || f.source !== 'windows_fs') continue;
      const handle = getHandleForFile(f);
      if (!handle) continue;
      try {
        const qPath = await quarantineFileOnDisk(handle, f.relativePath);
        updatedDiskPaths.set(f.id, qPath);
      } catch (err) {
        failedIds.add(f.id);
        if (!firstError) {
          firstError = err instanceof Error ? err.message : 'Error al mover a cuarentena en disco.';
        }
      }
    }

    if (firstError) {
      showToast(`No se pudieron mover algunos archivos en disco: ${firstError}`);
    }

    let freed = 0;
    const movedIds: string[] = [];
    for (const f of baseFiles) {
      if (!idSet.has(f.id) || f.trashedAt || failedIds.has(f.id)) continue;
      freed += f.sizeBytes;
      movedIds.push(f.id);
    }

    if (movedIds.length === 0) return;
    const movedIdSet = new Set(movedIds);
    setFiles((prev) =>
      prev.map((f) => {
        if (!movedIdSet.has(f.id) || f.trashedAt) return f;
        return {
          ...f,
          trashedAt: now,
          trashReason: description,
          originalFolderBeforeQuarantine: f.folder,
          originalRelativePathBeforeQuarantine: f.relativePath,
          quarantineRelativePath: updatedDiskPaths.get(f.id),
        };
      })
    );

    if (selectedFileId && movedIds.includes(selectedFileId)) {
      setSelectedFileId(null);
    }

    const opId = pushHistory({
      type,
      description,
      affectedCount: movedIds.length,
      bytesFreed: freed,
      appliedToDisk: updatedDiskPaths.size > 0,
      undoPayload: { kind: 'trash', fileIds: movedIds },
    });
    showToast(`${description} (${formatBytes(freed)}).`, opId);

    if (!options?.suppressNotification) {
      emitWindowsToast(
        'quarantine',
        buildQuarantineNotificationPayload({
          count: movedIds.length,
          bytesText: formatBytes(freed),
          reason: description,
        })
      );
    }
  };

  const handleRestoreFromQuarantine = async (fileIds: string[]) => {
    if (fileIds.length === 0) return;
    const idSet = new Set(fileIds);
    const failedIds = new Set<string>();
    let appliedDisk = false;
    let firstError: string | null = null;

    for (const f of files) {
      if (!idSet.has(f.id) || !f.trashedAt || f.source !== 'windows_fs') continue;
      if (!f.quarantineRelativePath) continue;
      const handle = getHandleForFile(f);
      if (!handle) continue;
      try {
        const dstFolder = f.originalFolderBeforeQuarantine ?? f.folder;
        await moveFileOnDisk(handle, f.quarantineRelativePath, dstFolder, f.name);
        appliedDisk = true;
      } catch (err) {
        failedIds.add(f.id);
        if (!firstError) {
          firstError = err instanceof Error ? err.message : 'Error al restaurar desde cuarentena.';
        }
      }
    }

    if (firstError) {
      showToast(`Error al restaurar en disco: ${firstError}`);
    }

    let restoredCount = 0;
    setFiles((prev) =>
      prev.map((f) => {
        if (!idSet.has(f.id) || !f.trashedAt || failedIds.has(f.id)) return f;
        restoredCount++;
        return {
          ...f,
          trashedAt: undefined,
          trashReason: undefined,
          quarantineRelativePath: undefined,
        };
      })
    );

    if (restoredCount > 0) {
      pushHistory({
        type: 'restore',
        description: `Restaurados ${restoredCount} ${restoredCount === 1 ? 'archivo' : 'archivos'} desde cuarentena`,
        affectedCount: restoredCount,
        bytesFreed: 0,
        appliedToDisk: appliedDisk,
      });
      showToast(`${restoredCount} ${restoredCount === 1 ? 'archivo restaurado' : 'archivos restaurados'} desde cuarentena.`);
    }
  };

  const handlePurgeQuarantine = async (fileIds: string[], reasonLabel?: string) => {
    if (fileIds.length === 0) return;
    const idSet = new Set(fileIds);
    const failedIds = new Set<string>();
    let appliedDisk = false;
    let firstError: string | null = null;

    for (const f of files) {
      if (!idSet.has(f.id) || !f.trashedAt || f.source !== 'windows_fs') continue;
      const handle = getHandleForFile(f);
      if (!handle) continue;
      const targetPath = f.quarantineRelativePath || f.relativePath;
      try {
        await deleteFilePermanentlyOnDisk(handle, targetPath);
        appliedDisk = true;
      } catch (err) {
        failedIds.add(f.id);
        if (!firstError) {
          firstError = err instanceof Error ? err.message : 'Error al eliminar definitivamente.';
        }
      }
    }

    if (firstError) {
      showToast(`Error al borrar en disco: ${firstError}`);
    }

    const purgeBytes = files
      .filter((f) => idSet.has(f.id) && !failedIds.has(f.id))
      .reduce((s, f) => s + f.sizeBytes, 0);
    const purgedCount = files.filter((f) => idSet.has(f.id) && !failedIds.has(f.id)).length;

    setFiles((prev) => prev.filter((f) => !idSet.has(f.id) || failedIds.has(f.id)));
    if (purgedCount > 0) {
      pushHistory({
        type: 'purge_quarantine',
        description:
          reasonLabel ||
          `Eliminados definitivamente ${purgedCount} ${purgedCount === 1 ? 'archivo' : 'archivos'} de cuarentena`,
        affectedCount: purgedCount,
        bytesFreed: purgeBytes,
        appliedToDisk: appliedDisk,
      });
      showToast(
        reasonLabel
          ? `${reasonLabel} (${formatBytes(purgeBytes)}).`
          : `Eliminados definitivamente ${purgedCount} archivos (${formatBytes(purgeBytes)}).`
      );
    }
  };

  // Automatic scheduled quarantine sweep when retention policy is active
  const lastAutoPurgeKeyRef = useRef<string>('');
  useEffect(() => {
    if (!retentionPolicy.enabled || expiredQuarantineFiles.length === 0) return;
    const sweepKey = expiredQuarantineFiles.map((f) => f.id).sort().join(',');
    if (lastAutoPurgeKeyRef.current === sweepKey) return;
    lastAutoPurgeKeyRef.current = sweepKey;
    void handlePurgeQuarantine(
      expiredQuarantineFiles.map((f) => f.id),
      `Auto-limpieza programada (+${retentionPolicy.retentionDays} días): ${expiredQuarantineFiles.length} ${expiredQuarantineFiles.length === 1 ? 'archivo purgado' : 'archivos purgados'}`
    );
  }, [retentionPolicy.enabled, retentionPolicy.retentionDays, expiredQuarantineFiles]);

  const handleRenameFile = async (fileId: string, newName: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    const safeName = sanitizeWindowsFilename(newName, target.extension);
    if (safeName === target.name) return;

    const handle = getHandleForFile(target);
    let newRel = target.folder ? `${target.folder}/${safeName}` : safeName;
    let appliedDisk = false;
    if (handle && target.source === 'windows_fs') {
      try {
        newRel = await moveFileOnDisk(handle, target.relativePath, target.folder, safeName);
        appliedDisk = true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'No se pudo renombrar en disco.');
        return;
      }
    }

    const prevState = {
      id: target.id,
      name: target.name,
      folder: target.folder,
      relativePath: target.relativePath,
    };
    setFiles((prev) =>
      prev.map((f) => (f.id === fileId ? { ...f, name: safeName, relativePath: newRel } : f))
    );
    const opId = pushHistory({
      type: 'rename',
      description: `Renombrado "${target.name}" a "${safeName}"`,
      affectedCount: 1,
      bytesFreed: 0,
      appliedToDisk: appliedDisk,
      undoPayload: { kind: 'move', previousStates: [prevState] },
    });
    showToast(`Archivo renombrado a "${safeName}".`, opId);
  };

  const handleBulkTagRename = async (renames: Array<{ fileId: string; newName: string }>) => {
    if (renames.length === 0) return;
    const renameMap = new Map(renames.map((r) => [r.fileId, r.newName]));
    const prevStates: Array<{ id: string; name: string; folder: string; relativePath: string }> = [];
    const nextMap = new Map<string, { name: string; relativePath: string }>();
    let appliedDisk = false;

    for (const f of files) {
      const requested = renameMap.get(f.id);
      if (!requested || f.trashedAt) continue;
      const safeName = sanitizeWindowsFilename(requested, f.extension);
      if (safeName === f.name) continue;
      let newRel = f.folder ? `${f.folder}/${safeName}` : safeName;
      const handle = getHandleForFile(f);
      if (handle && f.source === 'windows_fs') {
        try {
          newRel = await moveFileOnDisk(handle, f.relativePath, f.folder, safeName);
          appliedDisk = true;
        } catch {
          continue;
        }
      }
      prevStates.push({ id: f.id, name: f.name, folder: f.folder, relativePath: f.relativePath });
      nextMap.set(f.id, { name: safeName, relativePath: newRel });
    }

    if (prevStates.length === 0) {
      showToast('No hubo cambios de nombre que aplicar.');
      return;
    }

    setFiles((prev) =>
      prev.map((f) => {
        const next = nextMap.get(f.id);
        return next ? { ...f, ...next } : f;
      })
    );
    const opId = pushHistory({
      type: 'rename',
      description: `Renombrado por plantilla: ${prevStates.length} ${prevStates.length === 1 ? 'archivo' : 'archivos'}`,
      affectedCount: prevStates.length,
      bytesFreed: 0,
      appliedToDisk: appliedDisk,
      undoPayload: { kind: 'move', previousStates: prevStates },
    });
    showToast(`Renombrados ${prevStates.length} archivos con plantilla de etiquetas.`, opId);
  };

  const handleBulkMove = async (fileIds: string[], targetFolder: string) => {
    const safeFolder = normalizeWindowsFolder(targetFolder);
    const idSet = new Set(fileIds);
    const prevStates: Array<{ id: string; name: string; folder: string; relativePath: string }> = [];
    const newRelMap = new Map<string, string>();
    let appliedDisk = false;

    for (const f of files) {
      if (!idSet.has(f.id) || f.trashedAt) continue;
      const handle = getHandleForFile(f);
      if (handle && f.source === 'windows_fs') {
        try {
          const newRel = await moveFileOnDisk(handle, f.relativePath, safeFolder, f.name);
          newRelMap.set(f.id, newRel);
          appliedDisk = true;
        } catch (err) {
          showToast(err instanceof Error ? err.message : `No se pudo mover ${f.name} en disco.`);
          continue;
        }
      } else {
        newRelMap.set(f.id, safeFolder ? `${safeFolder}/${f.name}` : f.name);
      }
      prevStates.push({
        id: f.id,
        name: f.name,
        folder: f.folder,
        relativePath: f.relativePath,
      });
    }

    if (prevStates.length === 0) return;

    setFiles((prev) =>
      prev.map((f) => {
        const rel = newRelMap.get(f.id);
        return rel ? { ...f, folder: safeFolder, relativePath: rel } : f;
      })
    );

    const opId = pushHistory({
      type: 'organize',
      description: `Movidos ${prevStates.length} archivos a "${safeFolder || 'Raíz'}"`,
      affectedCount: prevStates.length,
      bytesFreed: 0,
      appliedToDisk: appliedDisk,
      undoPayload: { kind: 'move', previousStates: prevStates },
    });
    showToast(`Movidos ${prevStates.length} archivos a ${safeFolder || 'Raíz'}.`, opId);
  };

  const identifySingleFileRequest = async (file: WorkspaceFile): Promise<AiIdentification> => {
    let imageBase64: string | undefined;
    let imageMimeType: string | undefined;
    if ((file.category === 'Imágenes' || file.category === 'Videos') && file.thumbnailUrl) {
      const encoded = await imageUrlToCompressedBase64(file.thumbnailUrl);
      if (encoded) {
        imageBase64 = encoded.base64;
        imageMimeType = encoded.mimeType;
      }
    }

    const metaHint = file.mediaMeta
      ? Object.entries(file.mediaMeta)
          .filter(([, v]) => Boolean(v))
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')
      : '';

    const res = await fetch('/api/ai/identify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: file.name,
        relativePath: file.relativePath,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        width: file.width,
        height: file.height,
        durationSec: file.durationSec,
        lastModified: file.lastModified,
        textSnippet: [file.textSnippet || file.note, metaHint].filter(Boolean).join(' | '),
        imageBase64,
        imageMimeType,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Error al identificar el archivo.');
    }
    return data.result as AiIdentification;
  };

  const handleIdentifyFile = async (file: WorkspaceFile) => {
    setIdentifyingFileId(file.id);
    setIdentifyError(null);
    try {
      const aiInfo = await identifySingleFileRequest(file);
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, aiInfo } : f)));
      showToast(`IA identificó: ${aiInfo.identifiedTitle}`);
    } catch (err) {
      setIdentifyError(err instanceof Error ? err.message : 'No se pudo conectar con la IA.');
    } finally {
      setIdentifyingFileId(null);
    }
  };

  const handleLocalVisualIdentify = async (file: WorkspaceFile) => {
    if (!file.thumbnailUrl) {
      showToast('Este archivo no tiene imagen previa para analizar con CLIP local.');
      return;
    }
    setIdentifyingFileId(file.id);
    setIdentifyError(null);
    try {
      if (openSourceModel.loadedModelId !== 'clip' || openSourceModel.status !== 'ready') {
        showToast('Cargando CLIP ViT-B/32 en el navegador (~90 MB)…');
        const ok = await openSourceModel.loadModel('clip');
        if (!ok) {
          throw new Error(
            openSourceModel.errorMessage || 'No se pudo inicializar el modelo visual CLIP local.'
          );
        }
      }
      const scores = await openSourceModel.classifyImageWithClip(
        file.thumbnailUrl,
        CLIP_PHOTO_LABELS.map((l) => l.prompt)
      );
      const aiInfo = buildAiIdentificationFromClip(file, scores);
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, aiInfo } : f)));
      showToast(`CLIP local etiquetó: ${aiInfo.identifiedTitle}`);
    } catch (err) {
      setIdentifyError(
        err instanceof Error ? err.message : 'Error al ejecutar CLIP ViT-B/32 en local.'
      );
    } finally {
      setIdentifyingFileId(null);
    }
  };

  const handleTranscribeAudio = async (file: WorkspaceFile) => {
    if (!file.mediaUrl) {
      showToast(
        'Conecta una carpeta de Windows o arrastra un audio real (MP3, WAV, M4A) para transcribirlo con Whisper en local.'
      );
      return;
    }
    setIsTranscribingFileId(file.id);
    try {
      if (openSourceModel.loadedModelId !== 'whisper' || openSourceModel.status !== 'ready') {
        showToast('Cargando Whisper-Tiny en el navegador (~42 MB)…');
        const ok = await openSourceModel.loadModel('whisper');
        if (!ok) {
          throw new Error(
            openSourceModel.errorMessage || 'No se pudo inicializar Whisper-Tiny en local.'
          );
        }
      }
      const pcm = await decodeAudioUrlToMono16k(file.mediaUrl);
      const rawText = await openSourceModel.transcribeAudioWithWhisper(pcm);
      const transcript =
        buildTranscriptSnippet(rawText) || '(No se detectó voz hablada en esta pista de audio)';
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, transcript } : f)));
      showToast(`Transcripción local completada para "${file.name}".`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo transcribir el audio con Whisper local.'
      );
    } finally {
      setIsTranscribingFileId(null);
    }
  };

  const handleTranscribeGeminiAudio = async (file: WorkspaceFile) => {
    if (!file.mediaUrl) {
      setStudioSubTab('transcribe');
      setActiveTab('studio');
      showToast(
        'Conecta una carpeta o sube el archivo de audio directamente en Estudio Gemini > Transcripción.'
      );
      return;
    }
    setIsTranscribingGeminiFileId(file.id);
    try {
      const blobResp = await fetch(file.mediaUrl);
      const audioBlob = await blobResp.blob();
      const formData = new FormData();
      formData.append('file', audioBlob, file.name);
      const res = await fetch('/api/ai/transcribe-file', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo transcribir con Gemini 3.5.');
      }
      const transcript =
        data.transcript?.trim() || '(No se detectó voz hablada en esta pista de audio)';
      setFiles((prev) => prev.map((f) => (f.id === file.id ? { ...f, transcript } : f)));
      showToast(`Transcripción con Gemini 3.5 lista para "${file.name}".`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error transcribiendo audio con Gemini 3.5.'
      );
    } finally {
      setIsTranscribingGeminiFileId(null);
    }
  };

  const handleFindSimilarEmbedding = async (file: WorkspaceFile) => {
    setIsEmbeddingFileId(file.id);
    setSemanticError(null);
    try {
      const activeList = files.filter((f) => !f.trashedAt && f.id !== file.id).slice(0, 60);
      const buildSummaryText = (f: WorkspaceFile) =>
        [
          f.name,
          f.folder ? `Carpeta: ${f.folder}` : 'Raíz',
          `Categoría: ${f.category}`,
          f.aiInfo?.identifiedTitle,
          f.aiInfo?.summary,
          f.mediaMeta?.artist,
          f.mediaMeta?.album,
          f.mediaMeta?.title,
          f.mediaMeta?.genre,
          f.textSnippet,
          f.note,
        ]
          .filter(Boolean)
          .join(' · ');

      const queryMedia =
        file.thumbnailUrl && file.thumbnailUrl.startsWith('data:image/')
          ? {
              data: file.thumbnailUrl,
              mimeType: file.thumbnailUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
            }
          : undefined;

      const res = await fetch('/api/ai/embed-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: buildSummaryText(file),
          queryMedia,
          candidates: activeList.map((f) => ({
            id: f.id,
            text: buildSummaryText(f),
            media:
              f.thumbnailUrl && f.thumbnailUrl.startsWith('data:image/')
                ? {
                    data: f.thumbnailUrl,
                    mimeType: f.thumbnailUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
                  }
                : undefined,
          })),
          topK: 10,
          minScore: 0.25,
        }),
      });
      const data = (await res.json()) as {
        matches?: Array<{ id: string; score: number }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo buscar similares con Embedding 2.');
      }
      const list = data.matches ?? [];
      setSemanticMatches(
        list.map((m) => ({
          id: m.id,
          reason: `Similitud vectorial Embedding 2: ${Math.round(m.score * 100)}%`,
        }))
      );
      showToast(
        list.length > 0
          ? `${list.length} archivo(s) similares encontrados con Gemini Embedding 2.`
          : 'No se encontraron archivos con alta similitud.'
      );
    } catch (err) {
      setSemanticError(
        err instanceof Error ? err.message : 'Error ejecutando Embedding 2.'
      );
    } finally {
      setIsEmbeddingFileId(null);
    }
  };

  const handleBulkIdentifyFiles = async (fileIds: string[]) => {
    const targets = files.filter((f) => fileIds.includes(f.id) && !f.trashedAt);
    if (targets.length === 0) return;
    setIdentifyError(null);
    setBatchProgress({ done: 0, total: targets.length });
    let ok = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const f = targets[i];
        try {
          const aiInfo = await identifySingleFileRequest(f);
          setFiles((prev) => prev.map((item) => (item.id === f.id ? { ...item, aiInfo } : item)));
          ok++;
        } catch (err) {
          setIdentifyError(err instanceof Error ? err.message : 'Error identificando archivo.');
        }
        setBatchProgress({ done: i + 1, total: targets.length });
      }
      showToast(`Identificados ${ok} de ${targets.length} archivos con IA.`);
    } finally {
      setBatchProgress(null);
    }
  };

  const handleBatchVisualIdentify = async () => {
    const targets = files.filter(
      (f) =>
        !f.trashedAt &&
        (f.category === 'Imágenes' || f.category === 'Videos') &&
        Boolean(f.thumbnailUrl) &&
        !f.aiInfo &&
        isCrypticFilename(f.name)
    );
    if (targets.length === 0) {
      showToast('No hay fotos o fotogramas pendientes con nombres genéricos.');
      return;
    }
    setAiError(null);
    setBatchProgress({ done: 0, total: targets.length });
    let ok = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const f = targets[i];
        try {
          const aiInfo = await identifySingleFileRequest(f);
          setFiles((prev) => prev.map((item) => (item.id === f.id ? { ...item, aiInfo } : item)));
          ok++;
        } catch (err) {
          setAiError(err instanceof Error ? err.message : 'Error en análisis visual por lotes.');
          break;
        }
        setBatchProgress({ done: i + 1, total: targets.length });
      }
      if (ok > 0) {
        showToast(`Análisis visual completado en ${ok} archivo${ok === 1 ? '' : 's'}.`);
      }
    } finally {
      setBatchProgress(null);
    }
  };

  const applySingleMoveAndRename = async (
    file: WorkspaceFile,
    targetFilename: string,
    targetFolder: string,
    label: string
  ) => {
    const safeName = sanitizeWindowsFilename(targetFilename, file.extension);
    const safeFolder = normalizeWindowsFolder(targetFolder);
    const handle = getHandleForFile(file);
    let newRel = safeFolder ? `${safeFolder}/${safeName}` : safeName;
    let appliedDisk = false;

    if (handle && file.source === 'windows_fs') {
      try {
        newRel = await moveFileOnDisk(handle, file.relativePath, safeFolder, safeName);
        appliedDisk = true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'No se pudo mover el archivo en disco.');
        return;
      }
    }

    const prevState = {
      id: file.id,
      name: file.name,
      folder: file.folder,
      relativePath: file.relativePath,
    };

    setFiles((prev) =>
      prev.map((f) =>
        f.id === file.id
          ? {
              ...f,
              name: safeName,
              folder: safeFolder,
              relativePath: newRel,
            }
          : f
      )
    );

    const opId = pushHistory({
      type: 'organize',
      description: `${label}: "${file.name}" → ${safeFolder || 'Raíz'}/${safeName}`,
      affectedCount: 1,
      bytesFreed: 0,
      appliedToDisk: appliedDisk,
      undoPayload: { kind: 'move', previousStates: [prevState] },
    });
    showToast(`Movido a ${safeFolder || 'Raíz'}/${safeName}.`, opId);
  };

  const handleApplyAiSuggestion = async (file: WorkspaceFile) => {
    if (!file.aiInfo) return;
    await applySingleMoveAndRename(
      file,
      file.aiInfo.suggestedFilename,
      file.aiInfo.suggestedFolder,
      'Sugerencia IA'
    );
  };

  const handleApplyWebSuggestion = async (file: WorkspaceFile, result: WebReferenceResult) => {
    if (!result.suggestedFilename && !result.suggestedFolder) return;
    await applySingleMoveAndRename(
      file,
      result.suggestedFilename || file.name,
      result.suggestedFolder || file.folder,
      'Referencia Web'
    );
  };

  const handleGenerateRulePlan = () => {
    const ruleStrategy = orgStrategy === 'ai_smart' ? 'by_category' : orgStrategy;
    const generated = buildRuleBasedPlan(files, ruleStrategy);
    setPlanItems(generated);
    setPlanSummary(
      `Vista previa generada por reglas locales para ${generated.length} archivos. Puedes editar nombres o carpetas antes de aplicar.`
    );
    setAiError(null);
  };

  const handleGenerateAiPlan = async () => {
    setIsGeneratingAi(true);
    setAiError(null);
    try {
      const active = files.filter((f) => !f.trashedAt);
      const payload = active.map((f) => ({
        id: f.id,
        name: f.name,
        relativePath: f.relativePath,
        category: f.category,
        extension: f.extension,
        sizeBytes: f.sizeBytes,
        lastModified: f.lastModified,
        width: f.width,
        height: f.height,
        durationSec: f.durationSec,
        note: [
          f.aiInfo?.identifiedTitle,
          f.mediaMeta?.artist,
          f.mediaMeta?.title,
          f.mediaMeta?.dateTaken,
          f.note || f.textSnippet?.slice(0, 140),
        ]
          .filter(Boolean)
          .join(' · '),
      }));

      const res = await fetch('/api/ai/batch-organize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: payload,
          strategy: orgStrategy,
          renamePattern,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo generar el plan con IA.');
      }

      const itemsMap = new Map<
        string,
        { suggestedFilename: string; suggestedFolder: string; reason: string; isJunkCandidate: boolean }
      >();
      for (const item of data.plan?.items ?? []) {
        itemsMap.set(item.id, item);
      }

      const merged: OrganizationPlanItem[] = active.map((f) => {
        const s = itemsMap.get(f.id);
        return {
          id: `plan-${f.id}`,
          fileId: f.id,
          currentName: f.name,
          currentFolder: f.folder || '/',
          suggestedFilename: sanitizeWindowsFilename(s?.suggestedFilename || f.name, f.extension),
          suggestedFolder: normalizeWindowsFolder(s?.suggestedFolder || f.category),
          reason: s?.reason || 'Clasificado por categoría',
          isJunkCandidate: Boolean(s?.isJunkCandidate ?? f.isJunk),
          selected: true,
        };
      });
      setPlanItems(merged);
      setPlanSummary(data.plan?.summary || 'Plan inteligente generado con éxito.');
      showToast('Plan de organización generado con IA.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'No se pudo conectar con la IA.');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const applyOrganizationPlanItems = async (itemsToApply: OrganizationPlanItem[]) => {
    const selected = itemsToApply.filter((p) => p.selected);
    if (selected.length === 0) return;

    const prevStates: Array<{ id: string; name: string; folder: string; relativePath: string }> = [];
    const byFileId = new Map(selected.map((item) => [item.fileId, item]));
    const newInfoMap = new Map<string, { name: string; folder: string; relativePath: string }>();
    let appliedDisk = false;

    for (const f of files) {
      const change = byFileId.get(f.id);
      if (!change || f.trashedAt) continue;
      const safeName = sanitizeWindowsFilename(change.suggestedFilename, f.extension);
      const safeFolder = normalizeWindowsFolder(change.suggestedFolder);
      let newRel = safeFolder ? `${safeFolder}/${safeName}` : safeName;

      const handle = getHandleForFile(f);
      if (handle && f.source === 'windows_fs') {
        try {
          newRel = await moveFileOnDisk(handle, f.relativePath, safeFolder, safeName);
          appliedDisk = true;
        } catch {
          continue;
        }
      }

      prevStates.push({
        id: f.id,
        name: f.name,
        folder: f.folder,
        relativePath: f.relativePath,
      });
      newInfoMap.set(f.id, { name: safeName, folder: safeFolder, relativePath: newRel });
    }

    setFiles((prev) =>
      prev.map((f) => {
        const next = newInfoMap.get(f.id);
        return next ? { ...f, ...next } : f;
      })
    );

    const opId = pushHistory({
      type: 'organize',
      description: `Organización aplicada a ${prevStates.length} archivos`,
      affectedCount: prevStates.length,
      bytesFreed: 0,
      appliedToDisk: appliedDisk,
      undoPayload: { kind: 'move', previousStates: prevStates },
    });
    setPlanItems([]);
    setPlanSummary('');
    showToast(`Se organizaron ${prevStates.length} archivos correctamente.`, opId);
    setActiveTab('explorer');
  };

  const handleApplyPlan = () => applyOrganizationPlanItems(planItems);

  const handleApplyAutoRules = async () => {
    const actions = evaluateAutoRules(files, autoRules);
    if (actions.length === 0) return;

    const toQuarantine = actions.filter((a) => a.rule.action === 'quarantine').map((a) => a.file.id);
    const toMove = actions.filter((a) => a.rule.action === 'move');

    if (toQuarantine.length > 0) {
      await handleQuarantineFiles(
        toQuarantine,
        'rule',
        `Reglas automáticas: ${toQuarantine.length} archivo${toQuarantine.length === 1 ? '' : 's'} a cuarentena`
      );
    }

    if (toMove.length > 0) {
      const prevStates: Array<{ id: string; name: string; folder: string; relativePath: string }> = [];
      const nextMap = new Map<string, { folder: string; relativePath: string }>();
      let appliedDisk = false;

      for (const action of toMove) {
        const f = action.file;
        let newRel = action.targetFolder ? `${action.targetFolder}/${f.name}` : f.name;
        const handle = getHandleForFile(f);
        if (handle && f.source === 'windows_fs') {
          try {
            newRel = await moveFileOnDisk(handle, f.relativePath, action.targetFolder, f.name);
            appliedDisk = true;
          } catch {
            continue;
          }
        }
        prevStates.push({
          id: f.id,
          name: f.name,
          folder: f.folder,
          relativePath: f.relativePath,
        });
        nextMap.set(f.id, { folder: action.targetFolder, relativePath: newRel });
      }

      if (prevStates.length > 0) {
        setFiles((prev) =>
          prev.map((f) => {
            const next = nextMap.get(f.id);
            return next ? { ...f, ...next } : f;
          })
        );
        const opId = pushHistory({
          type: 'rule',
          description: `Reglas automáticas: ${prevStates.length} archivo${prevStates.length === 1 ? '' : 's'} organizados`,
          affectedCount: prevStates.length,
          bytesFreed: 0,
          appliedToDisk: appliedDisk,
          undoPayload: { kind: 'move', previousStates: prevStates },
        });
        showToast(`Reglas aplicadas a ${prevStates.length} archivos.`, opId);
      }
    }
  };

  const executeConsolidation = async (
    groupsToApply: ConsolidationGroup[],
    options?: { sourceFilesOverride?: WorkspaceFile[]; folderName?: string }
  ) => {
    if (groupsToApply.length === 0) return;
    const primaryHandle = dirHandleRef.current;
    const baseFiles = options?.sourceFilesOverride ?? files;
    const currentFileMap = new Map(baseFiles.map((f) => [f.id, f]));

    const movedPrevStates: Array<{ id: string; name: string; folder: string; relativePath: string }> = [];
    const nextFileInfo = new Map<
      string,
      { name: string; folder: string; relativePath: string; sourceRoot?: 'primary' | 'secondary' }
    >();
    const plannedMovesForEmptyCheck: Array<{ fileId: string; targetFolder: string }> = [];
    const toQuarantineIds: string[] = [];
    let movedSidecarsCount = 0;
    let appliedDisk = false;

    for (const group of groupsToApply) {
      const baseTargetFolder = normalizeWindowsFolder(group.targetFolder);
      for (const item of group.items) {
        const destFolder = item.targetSubfolder
          ? normalizeWindowsFolder(`${baseTargetFolder}/${item.targetSubfolder}`)
          : baseTargetFolder;

        const keeper = currentFileMap.get(item.keeperId);
        if (keeper && !keeper.trashedAt) {
          // Preserve exact original filename of the winning best-quality file
          const safeName = keeper.name;
          if (
            destFolder !== keeper.folder ||
            safeName !== keeper.name ||
            keeper.sourceRoot === 'secondary'
          ) {
            let newRel = destFolder ? `${destFolder}/${safeName}` : safeName;
            const srcHandle = getHandleForFile(keeper);
            const dstHandle = primaryHandle ?? srcHandle;
            if (srcHandle && dstHandle && keeper.source === 'windows_fs') {
              try {
                newRel = await moveFileAcrossRoots(
                  srcHandle,
                  keeper.relativePath,
                  dstHandle,
                  destFolder,
                  safeName
                );
                appliedDisk = true;
              } catch {
                continue;
              }
            }
            movedPrevStates.push({
              id: keeper.id,
              name: keeper.name,
              folder: keeper.folder,
              relativePath: keeper.relativePath,
            });
            nextFileInfo.set(keeper.id, {
              name: safeName,
              folder: destFolder,
              relativePath: newRel,
              sourceRoot: dstHandle === primaryHandle && primaryHandle ? 'primary' : keeper.sourceRoot,
            });
            plannedMovesForEmptyCheck.push({ fileId: keeper.id, targetFolder: destFolder });
          }
        }

        // Preserve and move sidecar subtitles (.srt/.ass/.sub/.vtt/.idx/.nfo) alongside winner
        for (const sid of item.sidecarFileIds ?? []) {
          const sub = currentFileMap.get(sid);
          if (!sub || sub.trashedAt || nextFileInfo.has(sub.id)) continue;
          if (destFolder !== sub.folder || sub.sourceRoot === 'secondary') {
            let newRel = destFolder ? `${destFolder}/${sub.name}` : sub.name;
            const srcHandle = getHandleForFile(sub);
            const dstHandle = primaryHandle ?? srcHandle;
            if (srcHandle && dstHandle && sub.source === 'windows_fs') {
              try {
                newRel = await moveFileAcrossRoots(
                  srcHandle,
                  sub.relativePath,
                  dstHandle,
                  destFolder,
                  sub.name
                );
                appliedDisk = true;
              } catch {
                continue;
              }
            }
            movedPrevStates.push({
              id: sub.id,
              name: sub.name,
              folder: sub.folder,
              relativePath: sub.relativePath,
            });
            nextFileInfo.set(sub.id, {
              name: sub.name,
              folder: destFolder,
              relativePath: newRel,
              sourceRoot: dstHandle === primaryHandle && primaryHandle ? 'primary' : sub.sourceRoot,
            });
            plannedMovesForEmptyCheck.push({ fileId: sub.id, targetFolder: destFolder });
            movedSidecarsCount += 1;
          }
        }

        for (const dupId of item.duplicateIds) {
          const dupFile = currentFileMap.get(dupId);
          if (dupFile && !dupFile.trashedAt) {
            toQuarantineIds.push(dupId);
          }
        }
      }
    }

    const detectedEmpty = findEmptyFoldersAfterMoves(baseFiles, plannedMovesForEmptyCheck, toQuarantineIds);
    setEmptyFolders(detectedEmpty);

    if (nextFileInfo.size > 0) {
      setFiles((prev) =>
        prev.map((f) => {
          const updated = nextFileInfo.get(f.id);
          return updated ? { ...f, ...updated } : f;
        })
      );
      pushHistory({
        type: 'auto_consolidate',
        description: `Consolidación automática: ${nextFileInfo.size} archivos unificados${movedSidecarsCount > 0 ? ` (${movedSidecarsCount} subtítulos)` : ''}`,
        affectedCount: nextFileInfo.size,
        bytesFreed: 0,
        appliedToDisk: appliedDisk,
        undoPayload: { kind: 'move', previousStates: movedPrevStates },
      });
    }

    if (toQuarantineIds.length > 0) {
      await handleQuarantineFiles(
        toQuarantineIds,
        'auto_consolidate',
        `Consolidación automática: ${toQuarantineIds.length} versiones inferiores movidas a cuarentena`,
        { suppressNotification: true, sourceFilesOverride: baseFiles }
      );
    }

    setConsolidationGroups([]);
    setConsolidationNotice(null);
    setConsolidationSummary(
      `¡Listo! Se unificaron ${nextFileInfo.size} archivos (incluyendo ${movedSidecarsCount} ${movedSidecarsCount === 1 ? 'subtítulo' : 'subtítulos'}), se enviaron ${toQuarantineIds.length} ${toQuarantineIds.length === 1 ? 'versión inferior' : 'versiones inferiores'} a cuarentena${detectedEmpty.length > 0 ? (detectedEmpty.length === 1 ? ' y se detectó 1 carpeta vacía' : ` y se detectaron ${detectedEmpty.length} carpetas vacías`) : ''}.`
    );
    showToast(
      `Consolidación completada: ${nextFileInfo.size} organizados y ${toQuarantineIds.length} a cuarentena.`
    );

    emitWindowsToast(
      'consolidation',
      buildConsolidationNotificationPayload({
        unifiedCount: nextFileInfo.size,
        sidecarsCount: movedSidecarsCount,
        quarantinedCount: toQuarantineIds.length,
        emptyFoldersCount: detectedEmpty.length,
        folderName: options?.folderName,
      })
    );
  };
  executeConsolidationRef.current = executeConsolidation;

  const handleCleanEmptyFolders = async (folders: string[]) => {
    if (folders.length === 0) return;
    const handle = dirHandleRef.current;
    let removed = 0;
    if (handle) {
      for (const folder of folders) {
        const ok = await removeDirectoryIfEmptyOnDisk(handle, folder);
        if (ok) removed++;
      }
    } else {
      removed = folders.length;
    }
    setEmptyFolders([]);
    showToast(
      removed > 0
        ? `Limpieza completada: ${removed} ${removed === 1 ? 'carpeta vacía eliminada' : 'carpetas vacías eliminadas'}.`
        : 'No había carpetas vacías pendientes por eliminar en disco.'
    );
  };

  const handleRunLocalConsolidation = async () => {
    setConsolidationError(null);
    setConsolidationNotice(null);
    const localPlan = buildLocalConsolidationPlan(files, {
      namingPreference,
      groupBySeason,
      qualityProfile: activeQualityProfile,
    });
    setConsolidationGroups(localPlan.groups);
    setConsolidationSummary(localPlan.summary);
    if (autoApplyConsolidation && localPlan.groups.length > 0) {
      await executeConsolidation(localPlan.groups);
    }
  };

  const reEvaluateLocalGroupsIfNeeded = (
    nextPref: CanonicalNamingPreference,
    nextSeason: boolean,
    nextProfile: QualityProfile
  ) => {
    if (consolidationGroups.length === 0) return;
    const allLocal = consolidationGroups.every((g) => g.engine === 'local');
    if (allLocal) {
      const localPlan = buildLocalConsolidationPlan(files, {
        namingPreference: nextPref,
        groupBySeason: nextSeason,
        qualityProfile: nextProfile,
      });
      setConsolidationGroups(localPlan.groups);
      setConsolidationSummary(localPlan.summary);
    } else {
      // Re-rank winners inside AI/hybrid groups with the updated quality profile & season toggle
      const active = files.filter((f) => !f.trashedAt);
      const fMap = new Map(active.map((f) => [f.id, f]));
      setConsolidationGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((item) => {
            const candidates = item.fileIds
              .map((id) => fMap.get(id))
              .filter((f): f is WorkspaceFile => Boolean(f));
            if (candidates.length === 0) return item;
            const sidecarMap = new Map<string, string[]>();
            for (const c of candidates) {
              sidecarMap.set(c.id, findSidecarFiles(c, active).map((s) => s.id));
            }
            const keeper = selectBestQualityFile(candidates, nextProfile, sidecarMap);
            const seasonNum = item.season ?? (item.episode !== null ? 1 : null);
            return {
              ...item,
              keeperId: keeper.id,
              duplicateIds: candidates.filter((c) => c.id !== keeper.id).map((c) => c.id),
              targetFilename: keeper.name,
              targetSubfolder:
                nextSeason && seasonNum !== null
                  ? `Temporada ${String(seasonNum).padStart(2, '0')}`
                  : undefined,
            };
          }),
        }))
      );
    }
  };

  const handleAnalyzeConsolidation = async () => {
    setIsConsolidating(true);
    setConsolidationError(null);
    setConsolidationNotice(null);
    setConsolidationSummary('');
    try {
      const active = files.filter((f) => !f.trashedAt);
      const res = await fetch('/api/ai/auto-consolidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          namingPreference,
          files: active.map((f) => ({
            id: f.id,
            name: f.name,
            folder: f.folder,
            category: f.category,
            extension: f.extension,
            sizeBytes: f.sizeBytes,
            width: f.width,
            height: f.height,
            durationSec: f.durationSec,
            note: f.note || f.aiInfo?.identifiedTitle,
            mediaMeta: f.mediaMeta,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al analizar equivalencias multi-idioma.');
      }

      const fileMap = new Map(active.map((f) => [f.id, f]));
      const rawGroups = Array.isArray(data.groups) ? data.groups : [];
      const enriched: ConsolidationGroup[] = rawGroups.map((g: Record<string, unknown>) => {
        const rawItems = Array.isArray(g.items) ? (g.items as Array<Record<string, unknown>>) : [];
        const items = rawItems
          .map((item) => {
            const ids = Array.isArray(item.fileIds) ? (item.fileIds as string[]) : [];
            const candidates = ids
              .map((id) => fileMap.get(id))
              .filter((f): f is WorkspaceFile => Boolean(f));
            if (candidates.length === 0) return null;
            const sidecarMap = new Map<string, string[]>();
            const sidecarUnion = new Set<string>();
            for (const c of candidates) {
              const sids = findSidecarFiles(c, active).map((s) => s.id);
              sidecarMap.set(c.id, sids);
              sids.forEach((sid) => sidecarUnion.add(sid));
            }
            const keeper = selectBestQualityFile(candidates, activeQualityProfile, sidecarMap);
            const duplicateIds = candidates.filter((c) => c.id !== keeper.id).map((c) => c.id);
            return {
              itemLabel: String(item.itemLabel || keeper.name),
              targetFilename: keeper.name,
              targetSubfolder: groupBySeason ? 'Temporada 01' : undefined,
              keeperId: keeper.id,
              duplicateIds,
              sidecarFileIds: Array.from(sidecarUnion),
              season: 1,
              reason: String(item.reason || 'Se conserva el nombre original del mejor archivo'),
              fileIds: candidates.map((c) => c.id),
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        return {
          id: String(g.id || `cons-${Date.now()}`),
          canonicalTitle: String(g.canonicalTitle || 'Colección unificada'),
          detectedAliases: Array.isArray(g.detectedAliases) ? (g.detectedAliases as string[]) : [],
          sourceFolders: Array.isArray(g.sourceFolders) ? (g.sourceFolders as string[]) : [],
          targetFolder: normalizeWindowsFolder(String(g.targetFolder || g.canonicalTitle || 'Organizados')),
          mediaType: String(g.mediaType || 'Multimedia'),
          confidence: String(g.confidence || 'Alta'),
          engine: data.usedSearch === false ? 'hybrid' : 'ai',
          explanation: String(g.explanation || ''),
          items,
        };
      });

      if (data.usedSearch === false) {
        setConsolidationNotice(
          'La búsqueda web de Gemini alcanzó su límite temporal; se usó el conocimiento directo de IA sin búsqueda en línea.'
        );
      }

      setConsolidationGroups(enriched);
      setConsolidationSummary(
        String(data.summary || `Se detectaron ${enriched.length} colecciones equivalentes para unificar.`)
      );

      if (autoApplyConsolidation && enriched.length > 0) {
        await executeConsolidation(enriched);
      }
    } catch (err) {
      // Honest automatic fallback to the instant zero-quota local consolidation engine
      const fallbackPlan = buildLocalConsolidationPlan(files, {
        namingPreference,
        groupBySeason,
        qualityProfile: activeQualityProfile,
      });
      const reason = err instanceof Error ? err.message : 'Servicio IA no disponible.';
      setConsolidationNotice(
        `No se pudo completar la consulta de IA (${reason}). Se ejecutó el motor local instantáneo sin cuota.`
      );
      setConsolidationGroups(fallbackPlan.groups);
      setConsolidationSummary(fallbackPlan.summary);
      if (autoApplyConsolidation && fallbackPlan.groups.length > 0) {
        await executeConsolidation(fallbackPlan.groups);
      }
    } finally {
      setIsConsolidating(false);
    }
  };

  const handleSwapConsolidationKeeper = (groupId: string, itemIdx: number, newKeeperId: string) => {
    setConsolidationGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const items = g.items.map((item, idx) => {
          if (idx !== itemIdx || !item.fileIds.includes(newKeeperId)) return item;
          const newKeeperFile = files.find((f) => f.id === newKeeperId);
          return {
            ...item,
            keeperId: newKeeperId,
            duplicateIds: item.fileIds.filter((id) => id !== newKeeperId),
            targetFilename: newKeeperFile?.name || item.targetFilename,
          };
        });
        return { ...g, items };
      })
    );
  };

  const handleSemanticSearch = async (query: string) => {
    setIsSemanticSearching(true);
    setSemanticError(null);
    const active = files.filter((f) => !f.trashedAt);
    try {
      if (openSourceModel.loadedModelId === 'minilm' && openSourceModel.status === 'ready') {
        const neuralHits = await openSourceModel.semanticRankFiles(query, active);
        if (neuralHits.length > 0) {
          setSemanticMatches(
            neuralHits.map((h) => ({
              id: h.id,
              reason: `Similitud semántica: ${h.percent}% (all-MiniLM-L6-v2)`,
            }))
          );
          return;
        }
      }

      const res = await fetch('/api/ai/semantic-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          files: active.map((f) => ({
            id: f.id,
            name: f.name,
            folder: f.folder,
            category: f.category,
            extension: f.extension,
            note: f.note,
            textSnippet: f.textSnippet?.slice(0, 160),
            identifiedTitle: f.aiInfo?.identifiedTitle,
            tags: f.aiInfo?.tags,
            mediaMeta: f.mediaMeta,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error en búsqueda semántica.');
      }
      setSemanticMatches(Array.isArray(data.matches) ? (data.matches as SemanticSearchMatch[]) : []);
    } catch {
      // Seamless fallback to instant local semantic scoring when cloud AI is offline/unavailable
      const localHits = scoreFilesLocally(active, query).map((r) => ({
        id: r.file.id,
        reason: `${r.reason} (IA local)`,
      }));
      setSemanticMatches(localHits);
    } finally {
      setIsSemanticSearching(false);
    }
  };

  const handleSearchWebReference = async (file: WorkspaceFile, customQuery: string) => {
    setIsSearchingWeb(true);
    setWebRefError(null);
    try {
      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;
      if ((file.category === 'Imágenes' || file.category === 'Videos') && file.thumbnailUrl) {
        const encoded = await imageUrlToCompressedBase64(file.thumbnailUrl);
        if (encoded) {
          imageBase64 = encoded.base64;
          imageMimeType = encoded.mimeType;
        }
      }

      const res = await fetch('/api/ai/search-reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: customQuery,
          filename: file.name,
          category: file.category,
          metadataHint: [
            file.note,
            file.mediaMeta?.artist,
            file.mediaMeta?.title,
            file.mediaMeta?.album,
            file.width && file.height ? `${file.width}x${file.height}px` : '',
            file.durationSec ? `${file.durationSec}s` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          imageBase64,
          imageMimeType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo buscar referencias en internet.');
      }

      const ref: WebReferenceResult = {
        fileId: file.id,
        query: customQuery,
        summary: data.summary,
        sources: Array.isArray(data.sources) ? data.sources : [],
        fetchedAt: new Date().toISOString(),
        suggestedTitle: data.suggestedTitle,
        suggestedFilename: data.suggestedFilename,
        suggestedFolder: data.suggestedFolder,
      };
      setWebRefResults((prev) => ({ ...prev, [file.id]: ref }));
    } catch (err) {
      setWebRefError(err instanceof Error ? err.message : 'Error al consultar referencias web.');
    } finally {
      setIsSearchingWeb(false);
    }
  };

  const handleUndo = async (entryId: string) => {
    const entry = history.find((h) => h.id === entryId);
    if (!entry || !entry.undoPayload || entry.undone) return;

    if (entry.undoPayload.kind === 'trash' && entry.undoPayload.fileIds) {
      await handleRestoreFromQuarantine(entry.undoPayload.fileIds);
    } else if (entry.undoPayload.kind === 'move' && entry.undoPayload.previousStates) {
      const stateMap = new Map(entry.undoPayload.previousStates.map((s) => [s.id, s]));
      for (const f of files) {
        const old = stateMap.get(f.id);
        if (!old || f.source !== 'windows_fs') continue;
        const handle = getHandleForFile(f);
        if (!handle) continue;
        try {
          await moveFileOnDisk(handle, f.relativePath, old.folder, old.name);
        } catch {
          // continue restoring remaining files
        }
      }
      setFiles((prev) =>
        prev.map((f) => {
          const old = stateMap.get(f.id);
          return old ? { ...f, name: old.name, folder: old.folder, relativePath: old.relativePath } : f;
        })
      );
    }

    setHistory((prev) => prev.map((h) => (h.id === entryId ? { ...h, undone: true } : h)));
    setToast({ message: `Acción revertida: ${entry.description}.` });
  };

  const openReferencesForFile = (file: WorkspaceFile) => {
    setSelectedFileId(file.id);
    setActiveTab('references');
  };

  const executeLocalAiAction = async (messageId: string, action: LocalAiAction) => {
    if (action.type === 'quarantine_files') {
      await handleQuarantineFiles(action.fileIds, action.historyType, action.description);
    } else if (action.type === 'restore_quarantine') {
      await handleRestoreFromQuarantine(action.fileIds);
    } else if (action.type === 'move_files') {
      await handleBulkMove(action.fileIds, action.targetFolder);
    } else if (action.type === 'rename_file') {
      await handleRenameFile(action.fileId, action.newName);
    } else if (action.type === 'apply_consolidation') {
      setNamingPreference(action.namingPreference);
      setGroupBySeason(action.groupBySeason);
      await executeConsolidation(action.groups);
    } else if (action.type === 'apply_organization_plan') {
      setOrgStrategy(action.strategy);
      await applyOrganizationPlanItems(action.items);
    } else if (action.type === 'create_rule') {
      setAutoRules((prev) => [
        ...prev,
        {
          ...action.rule,
          id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        },
      ]);
      showToast(`Regla creada: "${action.rule.name}".`);
    } else if (action.type === 'apply_auto_rules') {
      await handleApplyAutoRules();
    } else if (action.type === 'undo_last') {
      await handleUndo(action.entryId);
    }

    setLocalAiMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'executed' } : m))
    );
  };

  const applyLocalAiEffects = (eff: ReturnType<typeof runLocalAiInstruction>['effects']) => {
    if (!eff) return;
    if (eff.setTheme) setThemeMode(eff.setTheme);
    if (eff.navigateTab) setActiveTab(eff.navigateTab);
    if (eff.organizerSubTab) setOrganizerSubTab(eff.organizerSubTab);
    if (typeof eff.toggleWatchFolder === 'boolean') {
      setIsWatchingFolder(eff.toggleWatchFolder);
    }
    if (eff.previewConsolidation) {
      setNamingPreference(eff.previewConsolidation.namingPreference);
      setGroupBySeason(eff.previewConsolidation.groupBySeason);
      setConsolidationGroups(eff.previewConsolidation.groups);
      setConsolidationSummary(eff.previewConsolidation.summary);
      setConsolidationNotice(null);
      setConsolidationError(null);
    }
    if (eff.previewOrganizationPlan) {
      setOrgStrategy(eff.previewOrganizationPlan.strategy);
      setPlanItems(eff.previewOrganizationPlan.items);
      setPlanSummary(eff.previewOrganizationPlan.summary);
      setAiError(null);
    }

    if (eff.semanticMatches !== undefined) {
      setSemanticMatches(eff.semanticMatches);
      setSemanticError(null);
    } else if (eff.clearExplorerFilters) {
      setSemanticMatches(null);
      setSemanticError(null);
    }

    if (
      eff.clearExplorerFilters ||
      eff.explorerFolder !== undefined ||
      eff.explorerCategory !== undefined ||
      eff.metadataFilter !== undefined
    ) {
      setExplorerExternalCmd({
        seq: Date.now() + Math.random(),
        clearFilters: eff.clearExplorerFilters,
        search: eff.semanticQueryLabel,
        activeFolder: eff.explorerFolder,
        category: eff.explorerCategory,
        metadataFilter: eff.metadataFilter,
        openMetadataPanel: eff.metadataFilter ? true : undefined,
      });
    }
  };

  const handleSendLocalAiInstruction = async (instruction: string) => {
    const localCtx = {
      files,
      duplicateGroups,
      autoRules,
      history,
      activeQualityProfile,
      namingPreference,
      groupBySeason,
      keeperStrategy,
      visualThreshold,
      hasDiskHandle,
      lastMatchedFileIds: lastMatchedIdsRef.current,
    };

    const res = runLocalAiInstruction(instruction, localCtx);
    const norm = normalizePromptText(instruction);

    const miniLmReady =
      openSourceModel.loadedModelId === 'minilm' && openSourceModel.status === 'ready';
    const smolLmReady =
      openSourceModel.loadedModelId === 'smollm2' && openSourceModel.status === 'ready';

    const conversationalPrompt =
      /^(por que|como|cual|que me recomiendas|explica|explicame|consejo|ayudame|hola|quien eres)\b/.test(
        norm
      );

    const shouldUseMiniLm =
      miniLmReady &&
      (res.categoryLabel === 'Sin coincidencias' ||
        res.categoryLabel === 'Búsqueda local inteligente');
    const shouldUseSmolLm =
      smolLmReady && (res.categoryLabel === 'Sin coincidencias' || conversationalPrompt);

    const nowId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const userMsg: LocalAiMessage = {
      id: `u-${nowId}`,
      role: 'user',
      text: instruction,
    };

    if (shouldUseMiniLm) {
      setLocalAiMessages((prev) => [...prev.slice(-24), userMsg]);
      setIsLocalAiThinking(true);
      try {
        const active = files.filter((f) => !f.trashedAt);
        const [intentHit, fileHits] = await Promise.all([
          openSourceModel.matchIntentWithEmbeddings(instruction),
          openSourceModel.semanticRankFiles(instruction, active),
        ]);

        if (intentHit && intentHit.score >= 42) {
          const routed = runLocalAiInstruction(intentHit.command, localCtx);
          if (routed.matchedFiles.length > 0) {
            lastMatchedIdsRef.current = routed.matchedFiles.map((f) => f.id);
          }
          applyLocalAiEffects(routed.effects);
          const msgId = `a-${nowId}`;
          setLocalAiMessages((prev) => [
            ...prev.slice(-24),
            {
              id: msgId,
              role: 'assistant',
              text: `${routed.reply}`,
              categoryLabel: `${routed.categoryLabel} · all-MiniLM-L6-v2 (${intentHit.score}%)`,
              matchedFiles: routed.matchedFiles,
              action: routed.action,
              actionStatus: routed.action ? 'pending' : undefined,
              suggestions: routed.suggestions,
            },
          ]);
          if (localAiAutoExecute && routed.action) {
            void executeLocalAiAction(msgId, routed.action);
          }
          return;
        }

        if (fileHits.length > 0) {
          const hitMap = new Map(fileHits.map((h) => [h.id, h.percent]));
          const matchedFiles = active
            .filter((f) => hitMap.has(f.id))
            .sort((a, b) => (hitMap.get(b.id) ?? 0) - (hitMap.get(a.id) ?? 0));
          lastMatchedIdsRef.current = matchedFiles.map((f) => f.id);
          applyLocalAiEffects({
            navigateTab: 'explorer',
            clearExplorerFilters: true,
            semanticMatches: fileHits.map((h) => ({
              id: h.id,
              reason: `Similitud semántica: ${h.percent}% (all-MiniLM-L6-v2)`,
            })),
            semanticQueryLabel: instruction,
          });
          setLocalAiMessages((prev) => [
            ...prev.slice(-24),
            {
              id: `a-${nowId}`,
              role: 'assistant',
              text: `all-MiniLM-L6-v2 encontró ${matchedFiles.length} ${matchedFiles.length === 1 ? 'archivo relacionado' : 'archivos relacionados'} por significado y los filtró en el Explorador.`,
              categoryLabel: 'all-MiniLM-L6-v2',
              matchedFiles,
              suggestions: ['Mueve esos archivos a Documentos', 'Mándalos a cuarentena'],
            },
          ]);
          return;
        }
      } catch {
        // Fallback below to built-in reply
      } finally {
        setIsLocalAiThinking(false);
      }
    }

    if (shouldUseSmolLm) {
      setLocalAiMessages((prev) => [...prev.slice(-24), userMsg]);
      setIsLocalAiThinking(true);
      try {
        const active = files.filter((f) => !f.trashedAt);
        const totalBytes = active.reduce((s, f) => s + f.sizeBytes, 0);
        const dupCopies = duplicateGroups.reduce((s, g) => s + Math.max(0, g.fileIds.length - 1), 0);
        const junkCount = active.filter((f) => f.isJunk).length;

        const messagesPayload = buildSmolLmMessages(instruction, {
          rootPath,
          activeCount: active.length,
          totalSizeText: formatBytes(totalBytes),
          dupCount: dupCopies,
          junkCount,
          sampleFiles: active.slice(0, 8).map((f) => f.name),
        });

        const rawReply = await openSourceModel.generateReply(messagesPayload);
        const parsed = parseSmolLmReply(rawReply);

        setLocalAiMessages((prev) => [
          ...prev.slice(-24),
          {
            id: `a-${nowId}`,
            role: 'assistant',
            text: parsed.reply,
            categoryLabel: `SmolLM2-135M · ${openSourceModel.backend === 'webgpu' ? 'WebGPU' : 'WASM'}`,
            suggestions: parsed.suggestedCommand ? [parsed.suggestedCommand] : undefined,
          },
        ]);
        return;
      } catch {
        // Fallback cleanly to deterministic assistant response
      } finally {
        setIsLocalAiThinking(false);
      }
    }

    if (res.matchedFiles.length > 0) {
      lastMatchedIdsRef.current = res.matchedFiles.map((f) => f.id);
    }
    applyLocalAiEffects(res.effects);

    const assistantMsgId = `a-${nowId}`;
    const assistantMsg: LocalAiMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: res.reply,
      categoryLabel: res.categoryLabel,
      matchedFiles: res.matchedFiles,
      action: res.action,
      actionStatus: res.action ? 'pending' : undefined,
      suggestions: res.suggestions,
    };

    setLocalAiMessages((prev) => [...prev.slice(-24), userMsg, assistantMsg]);

    if (localAiAutoExecute && res.action) {
      void executeLocalAiAction(assistantMsgId, res.action);
    }
  };

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Hidden fallback input for browsers without showDirectoryPicker */}
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={handleFallbackFolderInput}
      />
      <input
        ref={secondaryFolderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={handleFallbackSecondaryFolderInput}
      />

      {/* Mobile backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 lg:z-10 h-screen w-[248px] bg-surface border-r border-line flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-line flex items-center justify-between gap-2">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('explorer');
            }}
            className="text-lg font-display font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            OrdenaIA
          </a>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Cerrar menú"
            className="lg:hidden p-1 text-ink-subtle hover:text-ink cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 flex flex-col gap-1" aria-label="Navegación principal">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            const count =
              id === 'duplicates'
                ? dupBadgeCount
                : id === 'history'
                  ? history.filter((h) => !h.undone).length
                  : 0;

            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  setMobileMenuOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full px-3 py-2.5 rounded-md text-sm font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                  <span className="truncate">{label}</span>
                </span>
                {count > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      id === 'duplicates' ? 'text-danger font-semibold' : 'text-ink-subtle'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              setLocalAiOpen((prev) => !prev);
              setMobileMenuOpen(false);
            }}
            aria-expanded={localAiOpen}
            aria-pressed={localAiOpen}
            className={`w-full px-3 py-2.5 rounded-md text-sm font-medium flex items-center justify-between gap-2 border transition-colors whitespace-nowrap cursor-pointer ${
              localAiOpen
                ? 'bg-accent-soft border-accent/40 text-accent'
                : 'bg-surface-hover border-line text-ink hover:bg-surface-subtle'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Cpu className="w-4 h-4 shrink-0 text-accent" strokeWidth={1.85} />
              <span className="truncate">IA Local</span>
            </span>
            <span className="font-mono text-[10px] text-ink-subtle">Ctrl+K</span>
          </button>
        </div>

        {/* Theme Switcher + Active Folder Footer */}
        <div className="p-4 border-t border-line space-y-3">
          <div>
            <div className="text-[11px] font-medium text-ink-subtle mb-1.5">Apariencia</div>
            <div className="grid grid-cols-3 bg-surface-subtle p-1 rounded-md border border-line">
              {(
                [
                  ['system', 'Sistema', Monitor],
                  ['light', 'Claro', Sun],
                  ['dark', 'Oscuro', Moon],
                ] as Array<[ThemeMode, string, typeof Monitor]>
              ).map(([mode, label, Icon]) => {
                const active = themeMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setThemeMode(mode)}
                    title={label}
                    aria-label={`Tema ${label}`}
                    aria-pressed={active}
                    className={`py-1.5 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                      active ? 'bg-surface text-ink shadow-xs' : 'text-ink-subtle hover:text-ink'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-ink-subtle">Carpeta activa</div>
            <div className="text-xs font-mono text-ink truncate" title={rootPath}>
              {rootPath}
            </div>
            <div className="text-[11px] text-ink-subtle">
              {hasDiskHandle
                ? 'Conectada en lectura/escritura'
                : dataSourceLabel === 'demo'
                  ? 'Ejemplo interactivo'
                  : 'Vista previa local'}
            </div>
            {dataSourceLabel === 'local' && (
              <button
                type="button"
                onClick={handleRestoreDemo}
                className="mt-1 text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Volver a ejemplo
              </button>
            )}
          </div>

          <PWAInstallButton compact />
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb + 1 primary action */}
        <header className="sticky top-0 z-20 h-16 bg-surface border-b border-line px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de navegación"
              className="lg:hidden p-2 -ml-2 text-ink-muted hover:text-ink cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-ink-subtle truncate hidden sm:block">
                Este equipo / {rootPath.replace(/\\/g, ' / ')}
              </div>
              <h1 className="text-[15px] sm:text-lg font-display font-semibold text-ink truncate leading-tight">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={handleConnectWindowsFolder}
            disabled={isLoadingFolder}
            className="h-9 px-3 sm:px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            {isLoadingFolder ? 'Escaneando…' : 'Conectar carpeta'}
          </button>
        </header>

        <OfflineIndicator />

        {scanProgress && (
          <div className="bg-surface border-b border-line px-4 sm:px-6 py-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-ink font-medium truncate">
                Escaneando carpeta: <span className="font-mono text-ink-muted">{scanProgress.currentName}</span>
              </span>
              <span className="font-mono tabular-nums text-ink-muted whitespace-nowrap shrink-0">
                {scanProgress.total
                  ? `${scanProgress.scanned} / ${scanProgress.total}`
                  : `${scanProgress.scanned} archivos`}
              </span>
            </div>
            <div className="w-full h-1.5 bg-surface-subtle rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0067C0] transition-all duration-150"
                style={{
                  width: scanProgress.total
                    ? `${Math.min(100, Math.round((scanProgress.scanned / scanProgress.total) * 100))}%`
                    : '35%',
                }}
              />
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'explorer' && (
            <ExplorerView
              files={files}
              duplicateGroups={duplicateGroups}
              selectedFileId={selectedFileId}
              onSelectFile={setSelectedFileId}
              onIdentifyFile={handleIdentifyFile}
              onLocalVisualIdentify={handleLocalVisualIdentify}
              onTranscribeAudio={handleTranscribeAudio}
              onTranscribeGeminiAudio={handleTranscribeGeminiAudio}
              onFindSimilarEmbedding={handleFindSimilarEmbedding}
              onBulkIdentifyFiles={handleBulkIdentifyFiles}
              identifyingFileId={identifyingFileId}
              isTranscribingFileId={isTranscribingFileId}
              isTranscribingGeminiFileId={isTranscribingGeminiFileId}
              isEmbeddingFileId={isEmbeddingFileId}
              clipLoaded={
                openSourceModel.loadedModelId === 'clip' && openSourceModel.status === 'ready'
              }
              whisperLoaded={
                openSourceModel.loadedModelId === 'whisper' && openSourceModel.status === 'ready'
              }
              identifyError={identifyError}
              onSearchReferenceForFile={openReferencesForFile}
              onRenameFile={handleRenameFile}
              onBulkTagRename={handleBulkTagRename}
              onTrashFile={(file) =>
                handleQuarantineFiles(
                  [file.id],
                  'delete_file',
                  `Archivo "${file.name}" movido a cuarentena`
                )
              }
              onBulkQuarantine={(ids) =>
                handleQuarantineFiles(
                  ids,
                  'delete_file',
                  `${ids.length} ${ids.length === 1 ? 'archivo movido' : 'archivos movidos'} a cuarentena`
                )
              }
              onBulkMove={handleBulkMove}
              onApplyAiSuggestion={handleApplyAiSuggestion}
              onDropFiles={(list) => ingestFileList(list, false)}
              onSemanticSearch={handleSemanticSearch}
              onClearSemanticSearch={() => {
                setSemanticMatches(null);
                setSemanticError(null);
              }}
              semanticMatches={semanticMatches}
              isSemanticSearching={isSemanticSearching}
              semanticError={semanticError}
              onGoToDuplicates={() => setActiveTab('duplicates')}
              onGoToOrganizer={() => setActiveTab('organizer')}
              rootPath={rootPath}
              secondaryRootPath={secondaryRootPath}
              hasDiskHandle={hasDiskHandle}
              externalCommand={explorerExternalCmd}
            />
          )}

          {activeTab === 'duplicates' && (
            <DuplicatesView
              groups={duplicateGroups}
              quarantinedFiles={quarantinedFiles}
              keeperStrategy={keeperStrategy}
              onChangeKeeperStrategy={(s) => {
                setKeeperStrategy(s);
                setKeeperOverrides({});
              }}
              visualThreshold={visualThreshold}
              onChangeVisualThreshold={setVisualThreshold}
              onSetGroupKeeper={(groupId, keeperId) =>
                setKeeperOverrides((prev) => ({ ...prev, [groupId]: keeperId }))
              }
              onQuarantineDuplicates={(ids, desc) =>
                handleQuarantineFiles(ids, 'delete_duplicates', desc)
              }
              onRestoreFromQuarantine={handleRestoreFromQuarantine}
              onPurgeQuarantine={handlePurgeQuarantine}
              hasDiskHandle={hasDiskHandle}
              retentionPolicy={retentionPolicy}
              onChangeRetentionPolicy={setRetentionPolicy}
              expiredQuarantineCount={expiredQuarantineFiles.length}
              onPurgeExpiredQuarantine={() =>
                handlePurgeQuarantine(
                  expiredQuarantineFiles.map((f) => f.id),
                  `Purga de vencidos (+${retentionPolicy.retentionDays} días)`
                )
              }
            />
          )}

          {activeTab === 'organizer' && (
            <OrganizerView
              files={files}
              planItems={planItems}
              planSummary={planSummary}
              strategy={orgStrategy}
              onChangeStrategy={setOrgStrategy}
              renamePattern={renamePattern}
              onChangeRenamePattern={setRenamePattern}
              onGenerateRulePlan={handleGenerateRulePlan}
              onGenerateAiPlan={handleGenerateAiPlan}
              onBatchVisualIdentify={handleBatchVisualIdentify}
              batchProgress={batchProgress}
              isGeneratingAi={isGeneratingAi}
              aiError={aiError}
              onTogglePlanItem={(id) =>
                setPlanItems((prev) =>
                  prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
                )
              }
              onUpdatePlanItemField={(id, field, value) =>
                setPlanItems((prev) =>
                  prev.map((p) => (p.id === id ? { ...p, [field]: value } : p))
                )
              }
              onApplyPlan={handleApplyPlan}
              onDeleteJunk={(ids) =>
                handleQuarantineFiles(
                  ids,
                  'delete_junk',
                  `Limpieza de ${ids.length} archivo${ids.length === 1 ? '' : 's'} temporal${ids.length === 1 ? '' : 'es'} a cuarentena`
                )
              }
              autoRules={autoRules}
              onAddAutoRule={(rule) =>
                setAutoRules((prev) => [
                  ...prev,
                  { ...rule, id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
                ])
              }
              onToggleAutoRule={(ruleId) =>
                setAutoRules((prev) =>
                  prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
                )
              }
              onDeleteAutoRule={(ruleId) =>
                setAutoRules((prev) => prev.filter((r) => r.id !== ruleId))
              }
              onApplyAutoRules={handleApplyAutoRules}
              consolidationGroups={consolidationGroups}
              consolidationSummary={consolidationSummary}
              consolidationError={consolidationError}
              consolidationNotice={consolidationNotice}
              isConsolidating={isConsolidating}
              namingPreference={namingPreference}
              onChangeNamingPreference={(pref) => {
                setNamingPreference(pref);
                reEvaluateLocalGroupsIfNeeded(pref, groupBySeason, activeQualityProfile);
              }}
              groupBySeason={groupBySeason}
              onChangeGroupBySeason={(val) => {
                setGroupBySeason(val);
                reEvaluateLocalGroupsIfNeeded(namingPreference, val, activeQualityProfile);
              }}
              autoApplyConsolidation={autoApplyConsolidation}
              onChangeAutoApplyConsolidation={setAutoApplyConsolidation}
              qualityProfiles={qualityProfiles}
              activeQualityProfileId={activeQualityProfileId}
              onSelectQualityProfile={(id) => {
                setActiveQualityProfileId(id);
                const nextProfile = qualityProfiles.find((p) => p.id === id);
                if (nextProfile) {
                  reEvaluateLocalGroupsIfNeeded(namingPreference, groupBySeason, nextProfile);
                }
              }}
              onUpdateQualityProfile={(updated) => {
                setQualityProfiles((prev) =>
                  prev.map((p) => (p.id === updated.id ? updated : p))
                );
                if (updated.id === activeQualityProfileId) {
                  reEvaluateLocalGroupsIfNeeded(namingPreference, groupBySeason, updated);
                }
              }}
              onCreateQualityProfile={(name) => {
                const base = activeQualityProfile ?? DEFAULT_QUALITY_PROFILES[0];
                const newProf: QualityProfile = {
                  ...base,
                  id: `custom-${Date.now()}`,
                  name,
                  description: 'Perfil personalizado',
                  isBuiltin: false,
                };
                setQualityProfiles((prev) => [...prev, newProf]);
                setActiveQualityProfileId(newProf.id);
              }}
              onDeleteQualityProfile={(id) => {
                setQualityProfiles((prev) => {
                  const next = prev.filter((p) => p.id !== id || p.isBuiltin);
                  if (activeQualityProfileId === id) {
                    setActiveQualityProfileId(next[0]?.id ?? DEFAULT_QUALITY_PROFILES[0].id);
                  }
                  return next;
                });
              }}
              onRunLocalConsolidation={handleRunLocalConsolidation}
              onAnalyzeConsolidation={handleAnalyzeConsolidation}
              onUpdateConsolidationTargetFolder={(groupId, folder) =>
                setConsolidationGroups((prev) =>
                  prev.map((g) => (g.id === groupId ? { ...g, targetFolder: folder } : g))
                )
              }
              onSwapConsolidationKeeper={handleSwapConsolidationKeeper}
              onApplyConsolidation={() => executeConsolidation(consolidationGroups)}
              emptyFolders={emptyFolders}
              onCleanEmptyFolders={handleCleanEmptyFolders}
              hasDiskHandle={hasDiskHandle}
              activeSubTab={organizerSubTab}
              onChangeSubTab={setOrganizerSubTab}
              onOpenDecisionTriage={() => {
                setStudioSubTab('decision');
                setActiveTab('studio');
              }}
            />
          )}

          {activeTab === 'references' && (
            <WebReferencesView
              files={files}
              selectedFileId={selectedFileId}
              onSelectFile={setSelectedFileId}
              onSearchWeb={handleSearchWebReference}
              onApplyWebSuggestion={handleApplyWebSuggestion}
              isSearching={isSearchingWeb}
              error={webRefError}
              resultsByFileId={webRefResults}
            />
          )}

          {activeTab === 'studio' && (
            <GeminiStudioView
              files={files}
              initialSubTab={studioSubTab}
              onInspectFile={(file) => {
                setSelectedFileId(file.id);
                setActiveTab('explorer');
              }}
              onQuarantineFiles={(ids, reason) =>
                handleQuarantineFiles(ids, 'delete_junk', reason)
              }
              onEmbeddingMatchesInExplorer={(_query, matches) => {
                setSemanticMatches(
                  matches.map((m) => ({
                    id: m.id,
                    reason: `Similitud vectorial Embedding 2: ${Math.round(m.score * 100)}%`,
                  }))
                );
              }}
            />
          )}

          {activeTab === 'windows' && (
            <WindowsIntegrationView
              rootPath={rootPath}
              onChangeRootPath={setRootPath}
              secondaryRootPath={secondaryRootPath}
              secondaryFileCount={
                files.filter((f) => !f.trashedAt && f.sourceRoot === 'secondary').length
              }
              onConnectSecondaryFolder={handleConnectSecondaryFolder}
              onDisconnectSecondaryFolder={handleDisconnectSecondaryFolder}
              planItems={planItems}
              duplicateGroups={duplicateGroups}
              files={files}
              hasDiskHandle={hasDiskHandle}
              savedFolders={savedFolders}
              onReconnectFolder={handleReconnectFolder}
              onRemoveSavedFolder={handleRemoveSavedFolder}
              isWatchingFolder={isWatchingFolder}
              onToggleWatchFolder={setIsWatchingFolder}
              notificationPermission={notificationPermission}
              notificationPrefs={notificationPrefs}
              onChangeNotificationPrefs={setNotificationPrefs}
              onRequestNotificationPermission={async () => {
                const perm = await requestWindowsNotificationPermission();
                setNotificationPermission(perm);
                if (perm === 'granted') {
                  showToast('Notificaciones nativas de Windows activadas.');
                  void dispatchWindowsToast(buildTestNotificationPayload(), setActiveTab);
                } else if (perm === 'denied') {
                  showToast('Permiso bloqueado en el navegador. Revísalo en configuración.');
                }
              }}
              onSendTestNotification={async () => {
                const res = await dispatchWindowsToast(buildTestNotificationPayload(), setActiveTab);
                if (res.sent) {
                  showToast('Notificación de prueba enviada al Centro de notificaciones de Windows.');
                } else {
                  showToast('No se pudo mostrar la notificación. Verifica los permisos de Windows y del navegador.');
                }
              }}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              entries={history}
              onUndo={(id) => {
                void handleUndo(id);
              }}
              onClearHistory={() => setHistory([])}
            />
          )}
        </main>
      </div>

      <LocalAiPanel
        open={localAiOpen}
        messages={localAiMessages}
        autoExecute={localAiAutoExecute}
        selectedModelId={openSourceModel.selectedModelId}
        loadedModelId={openSourceModel.loadedModelId}
        modelStatus={openSourceModel.status}
        modelBackend={openSourceModel.backend}
        modelProgressPct={openSourceModel.progressPct}
        modelProgressLabel={openSourceModel.progressLabel}
        modelError={openSourceModel.errorMessage}
        isGenerating={isLocalAiThinking}
        onSelectModel={openSourceModel.selectModel}
        onLoadModel={(id) => {
          void openSourceModel.loadModel(id);
        }}
        onToggleAutoExecute={setLocalAiAutoExecute}
        onSendInstruction={(inst) => {
          void handleSendLocalAiInstruction(inst);
        }}
        onExecuteAction={executeLocalAiAction}
        onDismissAction={(msgId) =>
          setLocalAiMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, actionStatus: 'dismissed' } : m))
          )
        }
        onClearMessages={() => {
          setLocalAiMessages([]);
          lastMatchedIdsRef.current = [];
        }}
        onClose={() => setLocalAiOpen(false)}
        onInspectFile={(file) => {
          setSelectedFileId(file.id);
          setActiveTab('explorer');
        }}
      />

      {/* Transient Toast with Undo Action */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 ${localAiOpen ? 'right-5 sm:right-[410px] lg:right-[388px]' : 'right-5'} z-50 bg-[#0F172A] dark:bg-[#1E293B] border border-transparent dark:border-[#334155] text-white px-4 py-3 rounded-lg shadow-lg flex items-center gap-4 max-w-md transition-all`}
        >
          <span className="text-xs leading-snug">{toast.message}</span>
          {toast.undoEntryId && (
            <button
              type="button"
              onClick={() => {
                void handleUndo(toast.undoEntryId!);
                setToast(null);
              }}
              className="text-xs font-semibold text-[#60A5FA] hover:underline flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Deshacer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
