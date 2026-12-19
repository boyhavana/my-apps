export type FileCategory =
  | 'Imágenes'
  | 'Videos'
  | 'Audio'
  | 'Documentos'
  | 'Código'
  | 'Instaladores'
  | 'Comprimidos'
  | 'Otros';

export type AppTab =
  | 'explorer'
  | 'duplicates'
  | 'organizer'
  | 'references'
  | 'studio'
  | 'windows'
  | 'history';

export type ThemeMode = 'system' | 'light' | 'dark';

export type DuplicateMode = 'all' | 'exact' | 'visual' | 'name';

export type KeeperStrategy =
  | 'highest_quality'
  | 'oldest'
  | 'cleanest_name'
  | 'deepest_path';

export type OrganizationStrategy =
  | 'ai_smart'
  | 'by_category'
  | 'by_date'
  | 'by_extension'
  | 'by_size';

export interface MediaMetadata {
  dateTaken?: string;
  cameraMake?: string;
  cameraModel?: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: string;
  formatNote?: string;
}

export interface WebSource {
  url: string;
  title: string;
}

export interface WebReferenceResult {
  fileId: string;
  query: string;
  summary: string;
  sources: WebSource[];
  fetchedAt: string;
  suggestedTitle?: string;
  suggestedFilename?: string;
  suggestedFolder?: string;
}

export interface AiIdentification {
  identifiedTitle: string;
  suggestedFilename: string;
  suggestedFolder: string;
  category: FileCategory;
  summary: string;
  tags: string[];
  webSearchQuery: string;
  confidence: string;
}

export interface AutoRule {
  id: string;
  name: string;
  enabled: boolean;
  matchType: 'extension' | 'category' | 'name_contains' | 'min_size_mb' | 'junk';
  pattern: string;
  action: 'move' | 'quarantine';
  targetFolder: string;
}

export interface FolderTreeNode {
  path: string;
  name: string;
  count: number;
  totalBytes: number;
  children: FolderTreeNode[];
}

export interface VisualQualityMetrics {
  sharpnessScore: number;
  isBlurry: boolean;
  isScreenshot: boolean;
  reason?: string;
}

export interface QuarantineRetentionPolicy {
  enabled: boolean;
  retentionDays: number;
  lastSweepAt?: string;
}

export interface WorkspaceFile {
  id: string;
  name: string;
  relativePath: string;
  folder: string;
  extension: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
  lastModified: string;
  sha256: string;
  dHash?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  thumbnailUrl?: string;
  mediaUrl?: string;
  textSnippet?: string;
  transcript?: string;
  note?: string;
  mediaMeta?: MediaMetadata;
  visualQuality?: VisualQualityMetrics;
  isJunk?: boolean;
  source: 'demo' | 'windows_fs' | 'upload';
  sourceRoot?: 'primary' | 'secondary';
  sourceFolderName?: string;
  aiInfo?: AiIdentification;
  webRef?: WebReferenceResult;
  trashedAt?: string;
  trashReason?: string;
  originalFolderBeforeQuarantine?: string;
  originalRelativePathBeforeQuarantine?: string;
  quarantineRelativePath?: string;
}

export interface DuplicateGroup {
  id: string;
  matchType: 'exact' | 'visual' | 'name';
  similarityPercent: number;
  matchReason: string;
  keeperId: string;
  fileIds: string[];
  files: WorkspaceFile[];
  reclaimableBytes: number;
}

export interface OrganizationPlanItem {
  id: string;
  fileId: string;
  currentName: string;
  currentFolder: string;
  suggestedFilename: string;
  suggestedFolder: string;
  reason: string;
  isJunkCandidate: boolean;
  selected: boolean;
}

export interface SemanticSearchMatch {
  id: string;
  reason: string;
}

export type CanonicalNamingPreference = 'spanish' | 'original' | 'both';

export type ConsolidationEngineMode = 'local' | 'ai' | 'hybrid';

export interface QualityProfile {
  id: string;
  name: string;
  description?: string;
  videoFormatOrder: string[];
  audioFormatOrder: string[];
  imageFormatOrder: string[];
  preferSpanishOrSubs: boolean;
  preferResolution: boolean;
  isBuiltin?: boolean;
}

export interface ScanProgress {
  scanned: number;
  total?: number;
  currentName: string;
}

export interface SavedFolderHandleMeta {
  id: string;
  name: string;
  rootPath: string;
  lastUsed: string;
}

export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export interface NotificationPreferences {
  enabled: boolean;
  onQuarantine: boolean;
  onAutoConsolidate: boolean;
  onlyWhenBackground: boolean;
}

export interface ConsolidationItem {
  itemLabel: string;
  targetFilename: string;
  targetSubfolder?: string;
  keeperId: string;
  duplicateIds: string[];
  sidecarFileIds?: string[];
  season?: number | null;
  episode?: number | null;
  reason: string;
  fileIds: string[];
}

export interface ConsolidationGroup {
  id: string;
  canonicalTitle: string;
  detectedAliases: string[];
  sourceFolders: string[];
  targetFolder: string;
  mediaType: string;
  confidence: string;
  engine?: ConsolidationEngineMode;
  explanation: string;
  items: ConsolidationItem[];
}

export interface OperationHistoryEntry {
  id: string;
  timestamp: string;
  type:
    | 'delete_duplicates'
    | 'delete_junk'
    | 'delete_file'
    | 'organize'
    | 'rename'
    | 'restore'
    | 'purge_quarantine'
    | 'rule'
    | 'auto_consolidate';
  description: string;
  affectedCount: number;
  bytesFreed: number;
  appliedToDisk?: boolean;
  undoPayload?: {
    kind: 'trash' | 'move';
    fileIds?: string[];
    previousStates?: Array<{ id: string; name: string; folder: string; relativePath: string }>;
  };
  undone?: boolean;
}
