import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  Globe,
  HardDrive,
  Keyboard,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  DuplicateGroup,
  FileCategory,
  FolderTreeNode,
  SemanticSearchMatch,
  WorkspaceFile,
} from '../types';
import {
  buildFolderTree,
  computeStorageBreakdown,
  formatBytes,
  formatDuration,
} from '../utils/fileEngine';
import {
  buildExifYearDistribution,
  buildId3GenreDistribution,
  DEFAULT_METADATA_FILTER,
  extractMetadataFacets,
  filterFilesByMetadata,
  formatExtractedMetadataSummary,
  getActiveMetadataFilterCount,
  type MetadataFilterCriteria,
} from '../utils/metadataFilter';
import { FileMediaThumb } from './FileMediaThumb';
import { MediaInspectorPlayer } from './MediaInspectorPlayer';
import { MetadataFilterPanel } from './MetadataFilterPanel';
import { TagRenameModal } from './TagRenameModal';

interface ExplorerViewProps {
  files: WorkspaceFile[];
  duplicateGroups: DuplicateGroup[];
  selectedFileId: string | null;
  onSelectFile: (id: string | null) => void;
  onIdentifyFile: (file: WorkspaceFile) => Promise<void>;
  onLocalVisualIdentify?: (file: WorkspaceFile) => Promise<void>;
  onTranscribeAudio?: (file: WorkspaceFile) => Promise<void>;
  onTranscribeGeminiAudio?: (file: WorkspaceFile) => Promise<void>;
  onFindSimilarEmbedding?: (file: WorkspaceFile) => Promise<void>;
  onBulkIdentifyFiles: (fileIds: string[]) => Promise<void>;
  identifyingFileId: string | null;
  isTranscribingFileId?: string | null;
  isTranscribingGeminiFileId?: string | null;
  isEmbeddingFileId?: string | null;
  clipLoaded?: boolean;
  whisperLoaded?: boolean;
  identifyError: string | null;
  onSearchReferenceForFile: (file: WorkspaceFile) => void;
  onRenameFile: (fileId: string, newName: string) => Promise<void> | void;
  onBulkTagRename?: (renames: Array<{ fileId: string; newName: string }>) => Promise<void> | void;
  onTrashFile: (file: WorkspaceFile) => Promise<void> | void;
  onBulkQuarantine: (fileIds: string[]) => Promise<void> | void;
  onBulkMove: (fileIds: string[], targetFolder: string) => Promise<void> | void;
  onApplyAiSuggestion: (file: WorkspaceFile) => Promise<void> | void;
  onDropFiles: (fileList: FileList) => Promise<void>;
  onSemanticSearch: (query: string) => Promise<void>;
  onClearSemanticSearch: () => void;
  semanticMatches: SemanticSearchMatch[] | null;
  isSemanticSearching: boolean;
  semanticError: string | null;
  onGoToDuplicates: () => void;
  onGoToOrganizer: () => void;
  rootPath: string;
  secondaryRootPath?: string | null;
  hasDiskHandle?: boolean;
  externalCommand?: {
    seq: number;
    clearFilters?: boolean;
    search?: string;
    category?: 'Todos' | FileCategory;
    activeFolder?: string | null;
    metadataFilter?: MetadataFilterCriteria;
    openMetadataPanel?: boolean;
  } | null;
}

const CATEGORIES: Array<'Todos' | FileCategory> = [
  'Todos',
  'Imágenes',
  'Videos',
  'Audio',
  'Documentos',
  'Instaladores',
  'Comprimidos',
  'Otros',
];

const SLICE_COLORS: Record<FileCategory, string> = {
  Videos: 'bg-[#2563EB]',
  Instaladores: 'bg-[#0891B2]',
  Comprimidos: 'bg-[#6366F1]',
  Audio: 'bg-[#0D9488]',
  Imágenes: 'bg-[#16A34A]',
  Documentos: 'bg-[#D97706]',
  Código: 'bg-[#64748B]',
  Otros: 'bg-[#94A3B8]',
};

export function ExplorerView({
  files,
  duplicateGroups,
  selectedFileId,
  onSelectFile,
  onIdentifyFile,
  onLocalVisualIdentify,
  onTranscribeAudio,
  onTranscribeGeminiAudio,
  onFindSimilarEmbedding,
  onBulkIdentifyFiles,
  identifyingFileId,
  isTranscribingFileId = null,
  isTranscribingGeminiFileId = null,
  isEmbeddingFileId = null,
  clipLoaded = false,
  whisperLoaded = false,
  identifyError,
  onSearchReferenceForFile,
  onRenameFile,
  onBulkTagRename,
  onTrashFile,
  onBulkQuarantine,
  onBulkMove,
  onApplyAiSuggestion,
  onDropFiles,
  onSemanticSearch,
  onClearSemanticSearch,
  semanticMatches,
  isSemanticSearching,
  semanticError,
  onGoToDuplicates,
  onGoToOrganizer,
  rootPath,
  secondaryRootPath = null,
  hasDiskHandle = false,
  externalCommand = null,
}: ExplorerViewProps) {
  const [search, setSearch] = useState('');
  const [semanticMode, setSemanticMode] = useState(false);
  const [category, setCategory] = useState<'Todos' | FileCategory>('Todos');
  const [visualFilter, setVisualFilter] = useState<'all' | 'blurry' | 'screenshots'>('all');
  const [rootFilter, setRootFilter] = useState<'all' | 'primary' | 'secondary'>('all');
  const [activeFolder, setActiveFolder] = useState<string | null>(null); // null = all, '' = root
  const [treeExpanded, setTreeExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'date'>('date');
  const [isDragging, setIsDragging] = useState(false);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveTargetFolder, setMoveTargetFolder] = useState('');
  const [tagRenameTargetIds, setTagRenameTargetIds] = useState<string[] | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [metadataPanelOpen, setMetadataPanelOpen] = useState(false);
  const [metadataFilter, setMetadataFilter] = useState<MetadataFilterCriteria>(
    DEFAULT_METADATA_FILTER
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const activeFiles = useMemo(() => files.filter((f) => !f.trashedAt), [files]);

  const visualCounts = useMemo(
    () => ({
      blurry: activeFiles.filter((f) => f.visualQuality?.isBlurry).length,
      screenshots: activeFiles.filter((f) => f.visualQuality?.isScreenshot).length,
    }),
    [activeFiles]
  );

  const tagRenameFiles = useMemo(() => {
    if (!tagRenameTargetIds) return [];
    const set = new Set(tagRenameTargetIds);
    return activeFiles.filter((f) => set.has(f.id));
  }, [activeFiles, tagRenameTargetIds]);

  const storageSlices = useMemo(() => computeStorageBreakdown(activeFiles), [activeFiles]);
  const folderTree = useMemo(() => buildFolderTree(activeFiles), [activeFiles]);
  const rootOnlyCount = useMemo(
    () => activeFiles.filter((f) => !f.folder).length,
    [activeFiles]
  );

  const duplicateIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const g of duplicateGroups) {
      for (const id of g.fileIds) {
        if (id !== g.keeperId) set.add(id);
      }
    }
    return set;
  }, [duplicateGroups]);

  const semanticReasonMap = useMemo(() => {
    const map = new Map<string, string>();
    if (semanticMatches) {
      for (const m of semanticMatches) map.set(m.id, m.reason);
    }
    return map;
  }, [semanticMatches]);

  const stats = useMemo(() => {
    const totalBytes = activeFiles.reduce((s, f) => s + f.sizeBytes, 0);
    const reclaimable = duplicateGroups.reduce((s, g) => s + g.reclaimableBytes, 0);
    const junkCount = activeFiles.filter((f) => f.isJunk).length;
    return {
      totalCount: activeFiles.length,
      totalBytes,
      dupCount: duplicateIdSet.size,
      reclaimable,
      junkCount,
    };
  }, [activeFiles, duplicateGroups, duplicateIdSet]);

  const activeMetadataFilterCount = useMemo(
    () => getActiveMetadataFilterCount(metadataFilter),
    [metadataFilter]
  );

  const strictMetadataActive = metadataPanelOpen || activeMetadataFilterCount > 0;

  const metadataFacets = useMemo(
    () =>
      extractMetadataFacets(
        activeFiles,
        metadataFilter.cameraMake,
        metadataFilter.artist,
        metadataFilter.scope
      ),
    [activeFiles, metadataFilter.cameraMake, metadataFilter.artist, metadataFilter.scope]
  );

  const yearDistribution = useMemo(
    () =>
      buildExifYearDistribution(
        filterFilesByMetadata(activeFiles, {
          ...metadataFilter,
          scope: 'exif',
          year: '',
          artist: '',
          album: '',
          genre: '',
        })
      ),
    [activeFiles, metadataFilter]
  );

  const genreDistribution = useMemo(
    () =>
      buildId3GenreDistribution(
        filterFilesByMetadata(activeFiles, {
          ...metadataFilter,
          scope: 'id3',
          genre: '',
          cameraMake: '',
          cameraModel: '',
          dateFrom: '',
          dateTo: '',
        })
      ),
    [activeFiles, metadataFilter]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const baseList = strictMetadataActive
      ? filterFilesByMetadata(
          activeFiles,
          // While strict metadata mode is active, keep top search bar strictly scoped to EXIF/ID3 too
          !semanticMode && q && !metadataFilter.query.trim()
            ? { ...metadataFilter, query: search.trim() }
            : metadataFilter
        )
      : activeFiles;

    return baseList
      .filter((f) => {
        if (category !== 'Todos' && f.category !== category) return false;
        if (visualFilter === 'blurry' && !f.visualQuality?.isBlurry) return false;
        if (visualFilter === 'screenshots' && !f.visualQuality?.isScreenshot) return false;
        if (rootFilter !== 'all' && (f.sourceRoot ?? 'primary') !== rootFilter) return false;
        if (activeFolder !== null) {
          if (activeFolder === '') {
            if (f.folder) return false;
          } else if (f.folder !== activeFolder && !f.folder.startsWith(`${activeFolder}/`)) {
            return false;
          }
        }
        if (semanticMatches !== null) {
          return semanticReasonMap.has(f.id);
        }
        if (strictMetadataActive || semanticMode || !q) return true;
        return (
          f.name.toLowerCase().includes(q) ||
          f.folder.toLowerCase().includes(q) ||
          f.extension.toLowerCase().includes(q) ||
          (f.note?.toLowerCase().includes(q) ?? false) ||
          (f.textSnippet?.toLowerCase().includes(q) ?? false) ||
          (f.transcript?.toLowerCase().includes(q) ?? false) ||
          (f.mediaMeta?.artist?.toLowerCase().includes(q) ?? false) ||
          (f.mediaMeta?.title?.toLowerCase().includes(q) ?? false) ||
          (f.mediaMeta?.album?.toLowerCase().includes(q) ?? false) ||
          (f.aiInfo?.identifiedTitle.toLowerCase().includes(q) ?? false) ||
          (f.aiInfo?.tags.some((t) => t.toLowerCase().includes(q)) ?? false)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'es');
        if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
        return (Date.parse(b.lastModified) || 0) - (Date.parse(a.lastModified) || 0);
      });
  }, [
    activeFiles,
    category,
    visualFilter,
    rootFilter,
    activeFolder,
    search,
    sortBy,
    semanticMode,
    semanticMatches,
    semanticReasonMap,
    strictMetadataActive,
    metadataFilter,
  ]);

  const selectedFile = useMemo(
    () => activeFiles.find((f) => f.id === selectedFileId) ?? null,
    [activeFiles, selectedFileId]
  );

  // Clean stale checked IDs when files change
  useEffect(() => {
    setCheckedIds((prev) => {
      const valid = new Set(activeFiles.map((f) => f.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [activeFiles]);

  // Apply commands sent from the in-app Local AI Assistant
  useEffect(() => {
    if (!externalCommand) return;
    if (externalCommand.clearFilters) {
      setSearch('');
      setSemanticMode(false);
      setCategory('Todos');
      setVisualFilter('all');
      setRootFilter('all');
      setActiveFolder(null);
      setMetadataFilter({ ...DEFAULT_METADATA_FILTER });
      setMetadataPanelOpen(false);
    }
    if (externalCommand.search !== undefined) {
      setSearch(externalCommand.search);
    }
    if (externalCommand.category !== undefined) {
      setCategory(externalCommand.category);
    }
    if (externalCommand.activeFolder !== undefined) {
      setActiveFolder(externalCommand.activeFolder);
      if (externalCommand.activeFolder) {
        const parts = externalCommand.activeFolder.split('/');
        setExpandedNodes((prev) => {
          const next = new Set(prev);
          let acc = '';
          for (const p of parts) {
            acc = acc ? `${acc}/${p}` : p;
            next.add(acc);
          }
          return next;
        });
      }
    }
    if (externalCommand.metadataFilter !== undefined) {
      setMetadataFilter(externalCommand.metadataFilter);
    }
    if (externalCommand.openMetadataPanel !== undefined) {
      setMetadataPanelOpen(externalCommand.openMetadataPanel);
    }
  }, [externalCommand]);

  // Windows Explorer-style keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else if (moveModalOpen) {
          setMoveModalOpen(false);
        } else if (editingName) {
          setEditingName(null);
        } else if (checkedIds.size > 0) {
          setCheckedIds(new Set());
        } else if (selectedFileId) {
          onSelectFile(null);
        }
        return;
      }

      if (isTyping) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setCheckedIds(new Set(filtered.map((f) => f.id)));
        return;
      }

      if (e.key === 'F2' && selectedFile) {
        e.preventDefault();
        setEditingName(selectedFile.id);
        setRenameDraft(selectedFile.name);
        return;
      }

      if (e.key === 'Delete') {
        if (checkedIds.size > 0) {
          e.preventDefault();
          void onBulkQuarantine(Array.from(checkedIds));
          setCheckedIds(new Set());
        } else if (selectedFile) {
          e.preventDefault();
          void onTrashFile(selectedFile);
        }
        return;
      }

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (filtered.length === 0) return;
        e.preventDefault();
        const idx = filtered.findIndex((f) => f.id === selectedFileId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(filtered.length - 1, idx < 0 ? 0 : idx + 1)
            : Math.max(0, idx < 0 ? 0 : idx - 1);
        onSelectFile(filtered[nextIdx].id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    filtered,
    selectedFile,
    selectedFileId,
    checkedIds,
    editingName,
    moveModalOpen,
    shortcutsOpen,
    onSelectFile,
    onTrashFile,
    onBulkQuarantine,
  ]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onDropFiles(e.dataTransfer.files);
    }
  };

  const startRename = (file: WorkspaceFile) => {
    setEditingName(file.id);
    setRenameDraft(file.name);
  };

  const commitRename = async (fileId: string) => {
    if (renameDraft.trim()) {
      await onRenameFile(fileId, renameDraft.trim());
    }
    setEditingName(null);
  };

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleChecked = filtered.length > 0 && filtered.every((f) => checkedIds.has(f.id));
  const toggleCheckAll = () => {
    if (allVisibleChecked) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filtered.map((f) => f.id)));
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticMode) return;
    if (!search.trim()) {
      onClearSemanticSearch();
      return;
    }
    await onSemanticSearch(search.trim());
  };

  const toggleExpandNode = (nodePath: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(nodePath)) next.delete(nodePath);
      else next.add(nodePath);
      return next;
    });
  };

  const renderTreeNodes = (nodes: FolderTreeNode[], depth = 0) =>
    nodes.map((node) => {
      const isActive = activeFolder === node.path;
      const hasChildren = node.children.length > 0;
      const isOpen = expandedNodes.has(node.path) || depth === 0;
      return (
        <div key={node.path}>
          <div
            className={`flex items-center gap-1 pr-2 py-1.5 rounded text-xs transition-colors ${
              isActive
                ? 'bg-accent-soft text-accent font-medium'
                : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
            }`}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpandNode(node.path)}
                aria-label={`Expandir ${node.name}`}
                className="p-0.5 text-ink-subtle hover:text-ink shrink-0 cursor-pointer"
              >
                {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => setActiveFolder(node.path)}
              className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <Folder className="w-3.5 h-3.5 shrink-0 opacity-80" />
                <span className="truncate">{node.name}</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums opacity-70 shrink-0">
                {node.count}
              </span>
            </button>
          </div>
          {hasChildren && isOpen && renderTreeNodes(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <div
      className="flex flex-col gap-5"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Compact metrics strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-surface border border-line rounded-lg overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-r lg:border-b-0 border-line">
          <div className="text-xs font-medium text-ink-subtle">Archivos indexados</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-ink whitespace-nowrap">
              {stats.totalCount}
            </span>
            <span className="text-xs font-mono tabular-nums text-ink-subtle whitespace-nowrap">
              {formatBytes(stats.totalBytes)}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToDuplicates}
          className="px-4 sm:px-5 py-4 border-b lg:border-b-0 lg:border-r border-line text-left hover:bg-surface-hover transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-ink-subtle">Duplicados detectados</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-danger whitespace-nowrap">
              {stats.dupCount}
            </span>
            <span className="text-xs text-accent font-medium whitespace-nowrap">
              {stats.dupCount > 0 ? 'Revisar ahora' : 'Sin copias'}
            </span>
          </div>
        </button>
        <div className="px-4 sm:px-5 py-4 border-r border-line">
          <div className="text-xs font-medium text-ink-subtle">Espacio recuperable</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-ok whitespace-nowrap">
              {formatBytes(stats.reclaimable)}
            </span>
            <span className="text-xs text-ink-subtle whitespace-nowrap">en {duplicateGroups.length} grupos</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoToOrganizer}
          className="px-4 sm:px-5 py-4 text-left hover:bg-surface-hover transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-ink-subtle">Temporales y caché</div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-warn whitespace-nowrap">
              {stats.junkCount}
            </span>
            <span className="text-xs text-accent font-medium whitespace-nowrap">
              {stats.junkCount > 0 ? 'Limpiar' : 'Carpeta limpia'}
            </span>
          </div>
        </button>
      </div>

      {/* Storage Breakdown Bar */}
      {storageSlices.length > 0 && (
        <div className="bg-surface border border-line rounded-lg px-4 py-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-ink">
              <HardDrive className="w-3.5 h-3.5 text-accent" />
              <span>Distribución de espacio por categoría</span>
            </div>
            {hasDiskHandle && (
              <span className="text-[11px] font-medium text-ok">
                Cambios aplicados directamente en disco
              </span>
            )}
          </div>
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-surface-subtle">
            {storageSlices.map((slice) => (
              <button
                key={slice.category}
                type="button"
                title={`${slice.category}: ${formatBytes(slice.bytes)} (${slice.percent}%)`}
                onClick={() => setCategory(category === slice.category ? 'Todos' : slice.category)}
                style={{ width: `${Math.max(slice.percent, 1.5)}%` }}
                className={`${SLICE_COLORS[slice.category]} hover:opacity-85 transition-opacity cursor-pointer`}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-subtle">
            {storageSlices.map((slice) => (
              <button
                key={slice.category}
                type="button"
                onClick={() => setCategory(category === slice.category ? 'Todos' : slice.category)}
                className={`flex items-center gap-1.5 hover:text-ink cursor-pointer ${
                  category === slice.category ? 'text-ink font-semibold' : ''
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${SLICE_COLORS[slice.category]}`} />
                <span>{slice.category}</span>
                <span className="font-mono tabular-nums">{formatBytes(slice.bytes)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Drop zone overlay indicator */}
      {isDragging && (
        <div className="border-2 border-dashed border-accent bg-accent-soft rounded-lg px-6 py-8 text-center">
          <Upload className="w-7 h-7 text-accent mx-auto mb-2" />
          <p className="text-sm font-semibold text-ink">Suelta tus archivos de Windows aquí</p>
          <p className="text-xs text-ink-muted mt-1">
            Extraemos metadatos EXIF/ID3, fotogramas de video, SHA-256 y huella visual dHash al instante.
          </p>
        </div>
      )}

      {/* Search & controls toolbar */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1 max-w-2xl">
            <div className="relative flex-1">
              {semanticMode ? (
                <Sparkles className="w-4 h-4 text-accent absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              ) : (
                <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <label htmlFor="explorer-search" className="sr-only">
                Buscar archivos por nombre, carpeta, extensión o lenguaje natural
              </label>
              <input
                ref={searchInputRef}
                id="explorer-search"
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (!e.target.value.trim() && semanticMatches !== null) {
                    onClearSemanticSearch();
                  }
                }}
                placeholder={
                  semanticMode
                    ? 'Ej: "fotos de viajes en Europa", "factura de luz", "música rock"…'
                    : strictMetadataActive
                      ? 'Buscar solo en etiquetas EXIF / ID3… (Ctrl+F)'
                      : 'Buscar por nombre, carpeta, artista, extensión… (Ctrl+F)'
                }
                className="w-full h-10 pl-9 pr-3 bg-surface border border-line rounded-md text-sm text-ink placeholder:text-ink-subtle focus:border-accent outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                const next = !semanticMode;
                setSemanticMode(next);
                if (!next) onClearSemanticSearch();
              }}
              aria-pressed={semanticMode}
              title="Activar búsqueda semántica con IA por contenido"
              className={`h-10 px-3 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                semanticMode
                  ? 'bg-accent-soft border-accent text-accent'
                  : 'bg-surface border-line text-ink-muted hover:text-ink'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">IA Semántica</span>
            </button>

            <button
              type="button"
              onClick={() => setMetadataPanelOpen((v) => !v)}
              aria-expanded={metadataPanelOpen}
              aria-pressed={strictMetadataActive}
              title="Filtrar estrictamente por metadatos EXIF e ID3 extraídos"
              className={`h-10 px-3 rounded-md border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                strictMetadataActive
                  ? 'bg-accent-soft border-accent text-accent'
                  : 'bg-surface border-line text-ink-muted hover:text-ink'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">EXIF / ID3</span>
              {activeMetadataFilterCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums">
                  ({activeMetadataFilterCount})
                </span>
              )}
            </button>

            {semanticMode && (
              <button
                type="submit"
                disabled={isSemanticSearching || !search.trim()}
                className="h-10 px-3.5 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-55 text-white text-xs font-semibold rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSemanticSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Buscar
              </button>
            )}
          </form>

          <div className="flex items-center gap-2 shrink-0">
            <select
              id="explorer-sort"
              aria-label="Ordenar archivos"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'name' | 'size' | 'date')}
              className="h-10 px-3 bg-surface border border-line rounded-md text-xs font-medium text-ink focus:border-accent outline-none"
            >
              <option value="date">Más recientes</option>
              <option value="size">Mayor tamaño</option>
              <option value="name">Nombre A–Z</option>
            </select>

            <div className="flex items-center bg-surface-subtle p-1 rounded-md border border-line">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Vista de lista"
                aria-pressed={viewMode === 'list'}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  viewMode === 'list' ? 'bg-surface text-ink shadow-xs' : 'text-ink-subtle hover:text-ink'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Vista de cuadrícula"
                aria-pressed={viewMode === 'grid'}
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  viewMode === 'grid' ? 'bg-surface text-ink shadow-xs' : 'text-ink-subtle hover:text-ink'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Atajos de teclado"
              title="Atajos de teclado (?)"
              className="h-10 w-10 bg-surface border border-line rounded-md flex items-center justify-center text-ink-subtle hover:text-ink cursor-pointer shrink-0"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Semantic Search Status / Error */}
        {semanticError && (
          <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-border rounded-md px-3 py-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{semanticError}</span>
          </div>
        )}
        {semanticMatches !== null && (
          <div className="flex items-center justify-between gap-2 text-xs bg-accent-soft border border-line rounded-md px-3 py-2">
            <span className="text-ink">
              Búsqueda semántica: <strong className="tabular-nums">{semanticMatches.length}</strong> coincidencias para &ldquo;{search}&rdquo;
            </span>
            <button
              type="button"
              onClick={() => {
                onClearSemanticSearch();
                setSearch('');
              }}
              className="text-accent font-medium hover:underline cursor-pointer"
            >
              Limpiar
            </button>
          </div>
        )}

        {/* Strict EXIF / ID3 Metadata Filter Panel */}
        {metadataPanelOpen && (
          <MetadataFilterPanel
            criteria={metadataFilter}
            facets={metadataFacets}
            yearDistribution={yearDistribution}
            genreDistribution={genreDistribution}
            matchedCount={filtered.length}
            onChange={setMetadataFilter}
            onClose={() => setMetadataPanelOpen(false)}
          />
        )}

        {!metadataPanelOpen && activeMetadataFilterCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-accent-soft border border-line rounded-md px-3 py-2">
            <span className="text-ink">
              Filtro estricto EXIF/ID3 activo:{' '}
              <strong className="font-mono tabular-nums">{filtered.length}</strong>{' '}
              {filtered.length === 1 ? 'archivo coincidente' : 'archivos coincidentes'}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMetadataPanelOpen(true)}
                className="text-accent font-medium hover:underline cursor-pointer"
              >
                Editar filtros
              </button>
              <button
                type="button"
                onClick={() => setMetadataFilter({ ...DEFAULT_METADATA_FILTER })}
                className="text-ink-muted hover:text-ink font-medium hover:underline cursor-pointer"
              >
                Limpiar
              </button>
            </div>
          </div>
        )}

        {/* Category + Visual Quality + Dual-Folder segmented filter buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-ink text-surface'
                      : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(visualCounts.blurry > 0 || visualFilter === 'blurry') && (
              <button
                type="button"
                aria-pressed={visualFilter === 'blurry'}
                onClick={() => setVisualFilter((v) => (v === 'blurry' ? 'all' : 'blurry'))}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  visualFilter === 'blurry'
                    ? 'bg-warn-soft border-warn text-warn'
                    : 'bg-surface border-line text-ink-muted hover:text-ink'
                }`}
              >
                Borrosas ({visualCounts.blurry})
              </button>
            )}
            {(visualCounts.screenshots > 0 || visualFilter === 'screenshots') && (
              <button
                type="button"
                aria-pressed={visualFilter === 'screenshots'}
                onClick={() => setVisualFilter((v) => (v === 'screenshots' ? 'all' : 'screenshots'))}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  visualFilter === 'screenshots'
                    ? 'bg-accent-soft border-accent text-accent'
                    : 'bg-surface border-line text-ink-muted hover:text-ink'
                }`}
              >
                Capturas ({visualCounts.screenshots})
              </button>
            )}

            {secondaryRootPath && (
              <div className="flex items-center bg-surface-subtle p-0.5 rounded-md border border-line">
                {(
                  [
                    ['all', 'Ambas'],
                    ['primary', 'Carpeta A'],
                    ['secondary', 'Carpeta B'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRootFilter(key)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap cursor-pointer ${
                      rootFilter === key ? 'bg-surface text-ink shadow-xs' : 'text-ink-subtle hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multi-select Bulk Actions Bar */}
      {checkedIds.size > 0 && (
        <div className="sticky top-[72px] z-10 bg-surface border border-accent rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <span className="text-xs font-semibold text-ink tabular-nums">
            {checkedIds.size} {checkedIds.size === 1 ? 'archivo seleccionado' : 'archivos seleccionados'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void onBulkIdentifyFiles(Array.from(checkedIds));
              }}
              className="px-3 py-1.5 text-xs font-medium bg-accent-soft text-accent rounded-md hover:opacity-90 flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Identificar con IA
            </button>
            <button
              type="button"
              onClick={() => setTagRenameTargetIds(Array.from(checkedIds))}
              className="px-3 py-1.5 text-xs font-medium bg-surface border border-line text-ink rounded-md hover:bg-surface-hover flex items-center gap-1.5 cursor-pointer"
            >
              <Tag className="w-3.5 h-3.5 text-accent" />
              Renombrar con etiquetas…
            </button>
            <button
              type="button"
              onClick={() => setMoveModalOpen(true)}
              className="px-3 py-1.5 text-xs font-medium bg-surface border border-line text-ink rounded-md hover:bg-surface-hover flex items-center gap-1.5 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              Mover a carpeta…
            </button>
            <button
              type="button"
              onClick={async () => {
                await onBulkQuarantine(Array.from(checkedIds));
                setCheckedIds(new Set());
              }}
              className="px-3 py-1.5 text-xs font-semibold bg-[#B91C1C] hover:bg-[#991B1B] text-white rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              A cuarentena
            </button>
            <button
              type="button"
              onClick={() => setCheckedIds(new Set())}
              className="px-2.5 py-1.5 text-xs text-ink-subtle hover:text-ink cursor-pointer"
            >
              Limpiar
            </button>
          </div>
        </div>
      )}

      {/* Main 3-pane layout: Subfolder Tree + File Table/Grid + optional Inspector */}
      <div
        className={`grid grid-cols-1 gap-4 ${
          treeExpanded && selectedFile
            ? 'lg:grid-cols-[200px_1fr] xl:grid-cols-[200px_1fr_320px]'
            : treeExpanded
              ? 'lg:grid-cols-[184px_1fr] 2xl:grid-cols-[216px_1fr]'
              : selectedFile
                ? 'xl:grid-cols-[1fr_340px]'
                : ''
        }`}
      >
        {/* Interactive Subfolder Tree */}
        <aside className="bg-surface border border-line rounded-lg overflow-hidden self-start">
          <button
            type="button"
            onClick={() => setTreeExpanded((v) => !v)}
            className="w-full px-3 py-2.5 border-b border-line flex items-center justify-between text-xs font-semibold text-ink hover:bg-surface-hover cursor-pointer"
          >
            <span>Subcarpetas</span>
            {treeExpanded ? <ChevronDown className="w-3.5 h-3.5 text-ink-subtle" /> : <ChevronRight className="w-3.5 h-3.5 text-ink-subtle" />}
          </button>
          {treeExpanded && (
            <div className="p-2 flex flex-col gap-0.5 max-h-[420px] overflow-y-auto">
              <button
                type="button"
                onClick={() => setActiveFolder(null)}
                className={`w-full px-2 py-1.5 rounded text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeFolder === null
                    ? 'bg-accent-soft text-accent font-medium'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>Todas</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-70">{activeFiles.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveFolder('')}
                className={`w-full px-2 py-1.5 rounded text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeFolder === ''
                    ? 'bg-accent-soft text-accent font-medium'
                    : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Folder className="w-3.5 h-3.5 shrink-0" />
                  <span>Raíz</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-70">{rootOnlyCount}</span>
              </button>
              {renderTreeNodes(folderTree)}
            </div>
          )}
        </aside>

        {/* File Table / Grid */}
        <div className="bg-surface border border-line rounded-lg overflow-hidden min-w-0">
          {filtered.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <FolderOpen className="w-9 h-9 text-ink-subtle opacity-60 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-sm font-semibold text-ink">No se encontraron archivos</p>
              <p className="text-xs text-ink-subtle mt-1">
                Prueba con otro término de búsqueda o cambia la categoría o subcarpeta.
              </p>
              {(search ||
                category !== 'Todos' ||
                visualFilter !== 'all' ||
                rootFilter !== 'all' ||
                activeFolder !== null ||
                semanticMatches !== null ||
                strictMetadataActive) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setCategory('Todos');
                    setVisualFilter('all');
                    setRootFilter('all');
                    setActiveFolder(null);
                    setMetadataFilter({ ...DEFAULT_METADATA_FILTER });
                    setMetadataPanelOpen(false);
                    onClearSemanticSearch();
                  }}
                  className="mt-4 px-4 py-2 text-xs font-medium text-accent bg-accent-soft rounded-md hover:opacity-90 transition-colors cursor-pointer"
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          ) : viewMode === 'list' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-line bg-surface-hover text-[12px] font-medium text-ink-subtle">
                    <th className="py-2.5 pl-3 pr-1.5 w-9">
                      <input
                        type="checkbox"
                        checked={allVisibleChecked}
                        onChange={toggleCheckAll}
                        aria-label="Seleccionar todos los archivos visibles"
                        className="w-4 h-4 accent-[#0067C0]"
                      />
                    </th>
                    <th className="py-2.5 px-2 font-medium">Archivo</th>
                    <th className={`py-2.5 px-2 font-medium ${selectedFile ? 'hidden 2xl:table-cell' : 'hidden md:table-cell'}`}>Carpeta</th>
                    <th className="py-2.5 px-2 font-medium hidden sm:table-cell">Estado</th>
                    <th className="py-2.5 pl-2 pr-3 font-medium text-right">Tamaño</th>
                    <th className="py-2.5 pl-2 pr-4 font-medium text-right hidden 2xl:table-cell">Modificado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {filtered.map((file) => {
                    const isSelected = file.id === selectedFileId;
                    const isChecked = checkedIds.has(file.id);
                    const isDup = duplicateIdSet.has(file.id);
                    const semanticReason = semanticReasonMap.get(file.id);
                    const dateStr = new Date(file.lastModified).toLocaleDateString('es-ES', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    });

                    return (
                      <tr
                        key={file.id}
                        onClick={() => onSelectFile(file.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-accent-soft' : 'hover:bg-surface-hover'
                        }`}
                      >
                        <td
                          className="py-2.5 pl-3 pr-1.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCheck(file.id);
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {}}
                            aria-label={`Seleccionar ${file.name}`}
                            className="w-4 h-4 accent-[#0067C0]"
                          />
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileMediaThumb file={file} size="sm" />
                            <div className="min-w-0">
                              <div className={`text-sm font-medium text-ink truncate ${selectedFile ? 'max-w-[150px] sm:max-w-[200px]' : 'max-w-[155px] sm:max-w-[210px] 2xl:max-w-[280px]'}`}>
                                {file.name}
                              </div>
                              <div className={`text-xs text-ink-subtle truncate ${selectedFile ? 'max-w-[150px] sm:max-w-[200px]' : 'max-w-[155px] sm:max-w-[210px] 2xl:max-w-[280px]'}`}>
                                {semanticReason
                                  ? `IA: ${semanticReason}`
                                  : strictMetadataActive
                                    ? formatExtractedMetadataSummary(file, metadataFilter.scope)
                                    : [
                                        file.category,
                                        file.extension ? `.${file.extension}` : '',
                                        file.width && file.height ? `${file.width}×${file.height}` : '',
                                        file.aiInfo ? `IA: ${file.aiInfo.identifiedTitle}` : '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className={`py-2.5 px-2 text-xs font-mono text-ink-subtle max-w-[110px] 2xl:max-w-[150px] truncate ${selectedFile ? 'hidden 2xl:table-cell' : 'hidden md:table-cell'}`}>
                          {file.folder || 'Raíz'}
                        </td>
                        <td className="py-2.5 px-2 text-xs whitespace-nowrap hidden sm:table-cell">
                          {isDup ? (
                            <span className="text-danger font-medium">Duplicado</span>
                          ) : file.visualQuality?.isBlurry ? (
                            <span className="text-warn font-medium">Borrosa</span>
                          ) : file.visualQuality?.isScreenshot ? (
                            <span className="text-accent font-medium">Captura</span>
                          ) : file.isJunk ? (
                            <span className="text-warn font-medium">Temporal</span>
                          ) : file.aiInfo ? (
                            <span className="text-accent font-medium">Identificado</span>
                          ) : (
                            <span className="text-ink-subtle">Normal</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 pr-3 text-xs font-mono tabular-nums text-ink-muted text-right whitespace-nowrap">
                          {formatBytes(file.sizeBytes)}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-xs tabular-nums text-ink-subtle text-right whitespace-nowrap hidden 2xl:table-cell">
                          {dateStr}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filtered.map((file) => {
                const isSelected = file.id === selectedFileId;
                const isChecked = checkedIds.has(file.id);
                const isDup = duplicateIdSet.has(file.id);
                return (
                  <div
                    key={file.id}
                    onClick={() => onSelectFile(file.id)}
                    className={`relative text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-accent bg-accent-soft'
                        : 'border-line hover:border-ink-subtle bg-surface'
                    }`}
                  >
                    <div
                      className="absolute top-3.5 left-3.5 z-10"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCheck(file.id);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        aria-label={`Seleccionar ${file.name}`}
                        className="w-4 h-4 accent-[#0067C0]"
                      />
                    </div>
                    <FileMediaThumb file={file} size="md" />
                    <div className="mt-2.5 text-xs font-semibold text-ink truncate">
                      {file.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-ink-subtle tabular-nums truncate">
                      {strictMetadataActive
                        ? formatExtractedMetadataSummary(file, metadataFilter.scope)
                        : `${formatBytes(file.sizeBytes)} · ${isDup ? 'Duplicado' : file.isJunk ? 'Temporal' : file.category}`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Side Inspector Panel */}
        {selectedFile && (
          <aside className="bg-surface border border-line rounded-lg p-5 flex flex-col gap-4 self-start lg:col-span-2 xl:col-span-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-ink-subtle">Detalles del archivo</p>
                {editingName === selectedFile.id ? (
                  <div className="mt-1 flex items-center gap-1.5">
                    <label htmlFor="rename-inline" className="sr-only">
                      Nuevo nombre de archivo
                    </label>
                    <input
                      id="rename-inline"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void commitRename(selectedFile.id);
                        if (e.key === 'Escape') setEditingName(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 h-8 px-2 bg-surface border border-accent rounded text-xs text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void commitRename(selectedFile.id)}
                      aria-label="Guardar nombre"
                      className="p-1.5 text-ok hover:bg-ok-soft rounded cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <h3 className="mt-0.5 text-sm font-semibold text-ink break-all">
                    {selectedFile.name}
                  </h3>
                )}
              </div>
              <button
                type="button"
                onClick={() => onSelectFile(null)}
                aria-label="Cerrar panel de detalles"
                className="p-1 text-ink-subtle hover:text-ink hover:bg-surface-hover rounded shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <FileMediaThumb file={selectedFile} size="lg" />

            <MediaInspectorPlayer
              file={selectedFile}
              onTranscribeAudio={onTranscribeAudio}
              isTranscribing={isTranscribingFileId === selectedFile.id}
              whisperLoaded={whisperLoaded}
              onTranscribeGeminiAudio={onTranscribeGeminiAudio}
              isTranscribingGemini={isTranscribingGeminiFileId === selectedFile.id}
            />

            <dl className="grid grid-cols-[88px_1fr] gap-y-2 text-xs">
              {selectedFile.sourceFolderName && (
                <>
                  <dt className="text-ink-subtle">Origen</dt>
                  <dd className="text-ink font-medium truncate">
                    {selectedFile.sourceRoot === 'secondary' ? 'Carpeta B' : 'Carpeta A'} · {selectedFile.sourceFolderName}
                  </dd>
                </>
              )}
              <dt className="text-ink-subtle">Ubicación</dt>
              <dd className="font-mono text-ink break-all">
                {(selectedFile.sourceRoot === 'secondary' && secondaryRootPath ? secondaryRootPath : rootPath)}\
                {selectedFile.relativePath.replace(/\//g, '\\')}
              </dd>
              <dt className="text-ink-subtle">Tamaño</dt>
              <dd className="font-mono tabular-nums text-ink">{formatBytes(selectedFile.sizeBytes)}</dd>
              {selectedFile.width && selectedFile.height && (
                <>
                  <dt className="text-ink-subtle">Dimensiones</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {selectedFile.width} × {selectedFile.height} px
                  </dd>
                </>
              )}
              {selectedFile.durationSec && (
                <>
                  <dt className="text-ink-subtle">Duración</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {formatDuration(selectedFile.durationSec)}
                  </dd>
                </>
              )}
              {selectedFile.visualQuality && (
                <>
                  <dt className="text-ink-subtle">Calidad visual</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    Nitidez {selectedFile.visualQuality.sharpnessScore}/100
                    {selectedFile.visualQuality.isBlurry
                      ? ' · Borrosa'
                      : selectedFile.visualQuality.isScreenshot
                        ? ' · Captura'
                        : ' · Nítida'}
                  </dd>
                </>
              )}
              <dt className="text-ink-subtle">SHA-256</dt>
              <dd className="font-mono text-[11px] text-ink-muted truncate" title={selectedFile.sha256}>
                {selectedFile.sha256.slice(0, 18)}…
              </dd>
            </dl>

            {/* Extracted EXIF / ID3 Metadata */}
            {selectedFile.mediaMeta && Object.keys(selectedFile.mediaMeta).length > 0 && (
              <div className="border-t border-line pt-3 space-y-1.5">
                <div className="text-xs font-semibold text-ink">Metadatos multimedia</div>
                <dl className="grid grid-cols-[88px_1fr] gap-y-1 text-xs">
                  {(selectedFile.mediaMeta.cameraMake || selectedFile.mediaMeta.cameraModel) && (
                    <>
                      <dt className="text-ink-subtle">Cámara</dt>
                      <dd className="text-ink">
                        {[selectedFile.mediaMeta.cameraMake, selectedFile.mediaMeta.cameraModel]
                          .filter(Boolean)
                          .join(' ')}
                      </dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.dateTaken && (
                    <>
                      <dt className="text-ink-subtle">Captura</dt>
                      <dd className="font-mono tabular-nums text-ink">{selectedFile.mediaMeta.dateTaken}</dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.title && (
                    <>
                      <dt className="text-ink-subtle">Título</dt>
                      <dd className="text-ink">{selectedFile.mediaMeta.title}</dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.artist && (
                    <>
                      <dt className="text-ink-subtle">Artista</dt>
                      <dd className="text-ink">{selectedFile.mediaMeta.artist}</dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.album && (
                    <>
                      <dt className="text-ink-subtle">Álbum</dt>
                      <dd className="text-ink">{selectedFile.mediaMeta.album}</dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.genre && (
                    <>
                      <dt className="text-ink-subtle">Género</dt>
                      <dd className="text-ink">{selectedFile.mediaMeta.genre}</dd>
                    </>
                  )}
                  {selectedFile.mediaMeta.year && (
                    <>
                      <dt className="text-ink-subtle">Año</dt>
                      <dd className="font-mono tabular-nums text-ink">{selectedFile.mediaMeta.year}</dd>
                    </>
                  )}
                </dl>
              </div>
            )}

            {selectedFile.textSnippet && (
              <div className="border-t border-line pt-3 space-y-1">
                <div className="text-xs font-semibold text-ink">Texto extraído del documento</div>
                <p className="text-xs text-ink-muted leading-relaxed">{selectedFile.textSnippet}</p>
              </div>
            )}

            {selectedFile.note && (
              <p className="text-xs text-ink-muted leading-relaxed border-t border-line pt-3">
                {selectedFile.note}
              </p>
            )}

            {/* AI Identification Result */}
            {selectedFile.aiInfo && (
              <div className="border-t border-line pt-3 space-y-2">
                <div className="text-xs font-semibold text-accent">Identificación por IA</div>
                <p className="text-sm font-semibold text-ink">{selectedFile.aiInfo.identifiedTitle}</p>
                <p className="text-xs text-ink-muted leading-relaxed">{selectedFile.aiInfo.summary}</p>
                <div className="text-xs text-ink-subtle">
                  Confianza: <span className="font-medium text-ink">{selectedFile.aiInfo.confidence}</span>
                  {' · '}
                  {selectedFile.aiInfo.tags.join(' · ')}
                </div>
                <div className="bg-surface-hover border border-line rounded p-2.5 text-xs space-y-1">
                  <div className="text-ink-subtle">Sugerencia de organización</div>
                  <div className="font-mono text-ink break-all">
                    {selectedFile.aiInfo.suggestedFolder}/{selectedFile.aiInfo.suggestedFilename}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyAiSuggestion(selectedFile)}
                  className="w-full py-2 px-3 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-medium rounded-md transition-colors cursor-pointer"
                >
                  Aplicar nombre y carpeta sugeridos
                </button>
              </div>
            )}

            {identifyError && (
              <div className="flex items-start gap-2 text-xs text-danger bg-danger-soft border border-danger-border rounded-md p-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{identifyError}</span>
              </div>
            )}

            <div className="border-t border-line pt-3 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onIdentifyFile(selectedFile)}
                disabled={identifyingFileId === selectedFile.id}
                className="w-full py-2 px-3 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {identifyingFileId === selectedFile.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {identifyingFileId === selectedFile.id ? 'Identificando con IA…' : 'Identificar con IA'}
              </button>

              {selectedFile.category === 'Imágenes' && onLocalVisualIdentify && (
                <button
                  type="button"
                  onClick={() => void onLocalVisualIdentify(selectedFile)}
                  disabled={identifyingFileId === selectedFile.id}
                  className="w-full py-2 px-3 bg-surface hover:bg-surface-hover disabled:opacity-60 border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  {clipLoaded
                    ? 'Etiquetar foto en local (CLIP)'
                    : 'Etiquetar con CLIP local (90 MB)'}
                </button>
              )}

              <button
                type="button"
                onClick={() => onSearchReferenceForFile(selectedFile)}
                className="w-full py-2 px-3 bg-surface hover:bg-surface-hover border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-accent" />
                Buscar referencias en internet
              </button>

              {onFindSimilarEmbedding && (
                <button
                  type="button"
                  disabled={isEmbeddingFileId === selectedFile.id}
                  onClick={() => void onFindSimilarEmbedding(selectedFile)}
                  className="w-full py-2 px-3 bg-surface hover:bg-surface-hover disabled:opacity-60 border border-line text-ink text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isEmbeddingFileId === selectedFile.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                  ) : (
                    <Search className="w-3.5 h-3.5 text-accent" />
                  )}
                  {isEmbeddingFileId === selectedFile.id
                    ? 'Buscando con Embedding 2…'
                    : 'Buscar similares (Embedding 2)'}
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => startRename(selectedFile)}
                  className="py-2 px-3 bg-surface hover:bg-surface-hover border border-line text-ink-muted text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Renombrar
                </button>
                <button
                  type="button"
                  onClick={() => setTagRenameTargetIds([selectedFile.id])}
                  className="py-2 px-3 bg-surface hover:bg-surface-hover border border-line text-ink-muted text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5 text-accent" />
                  Plantilla
                </button>
              </div>
              <button
                type="button"
                onClick={() => onTrashFile(selectedFile)}
                className="w-full py-2 px-3 bg-surface hover:bg-danger-soft border border-line hover:border-danger-border text-danger text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Enviar a cuarentena
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Bulk Move Modal */}
      {moveModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-move-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line rounded-lg w-full max-w-md p-6">
            <h3 id="bulk-move-title" className="text-base font-display font-semibold text-ink">
              Mover {checkedIds.size} {checkedIds.size === 1 ? 'archivo' : 'archivos'}
            </h3>
            <p className="text-xs text-ink-subtle mt-1">
              Indica la carpeta destino relativa (ejemplo: <code className="font-mono">Fotos/2025</code>).
            </p>
            <input
              type="text"
              autoFocus
              value={moveTargetFolder}
              onChange={(e) => setMoveTargetFolder(e.target.value)}
              placeholder="Ej. Documentos/Importantes"
              className="mt-4 w-full h-10 px-3 bg-surface border border-line rounded-md text-sm font-mono text-ink outline-none focus:border-accent"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-ink-muted border border-line rounded-md hover:bg-surface-hover cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onBulkMove(Array.from(checkedIds), moveTargetFolder.trim());
                  setMoveModalOpen(false);
                  setMoveTargetFolder('');
                  setCheckedIds(new Set());
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0067C0] hover:bg-[#00559E] rounded-md cursor-pointer"
              >
                Mover ahora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Help Modal */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="bg-surface border border-line rounded-lg w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 id="shortcuts-title" className="text-base font-display font-semibold text-ink">
                Atajos de teclado
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Cerrar atajos"
                className="p-1 text-ink-subtle hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <dl className="space-y-2.5 text-xs">
              {[
                ['Ctrl + F', 'Enfocar barra de búsqueda'],
                ['Ctrl + A', 'Seleccionar todos los visibles'],
                ['↑ / ↓', 'Mover selección entre archivos'],
                ['F2', 'Renombrar archivo seleccionado'],
                ['Supr / Delete', 'Enviar selección a cuarentena'],
                ['Esc', 'Limpiar selección o cerrar panel'],
                ['?', 'Mostrar esta ayuda'],
              ].map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <dt className="text-ink-muted">{label}</dt>
                  <dd className="font-mono text-[11px] bg-surface-subtle border border-line px-2 py-0.5 rounded text-ink">
                    {key}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <TagRenameModal
        open={Boolean(tagRenameTargetIds)}
        files={tagRenameFiles}
        onClose={() => setTagRenameTargetIds(null)}
        onApply={async (renames) => {
          if (onBulkTagRename) {
            await onBulkTagRename(renames);
          } else {
            for (const r of renames) {
              await onRenameFile(r.fileId, r.newName);
            }
          }
          setCheckedIds(new Set());
        }}
      />
    </div>
  );
}
