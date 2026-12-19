import type {
  AppTab,
  AutoRule,
  CanonicalNamingPreference,
  ConsolidationGroup,
  DuplicateGroup,
  FileCategory,
  KeeperStrategy,
  OperationHistoryEntry,
  OrganizationPlanItem,
  OrganizationStrategy,
  QualityProfile,
  SemanticSearchMatch,
  ThemeMode,
  WorkspaceFile,
} from '../types';
import {
  buildLocalConsolidationPlan,
  buildRuleBasedPlan,
  evaluateAutoRules,
  findDuplicateGroups,
  formatBytes,
} from './fileEngine';
import {
  DEFAULT_METADATA_FILTER,
  filterFilesByMetadata,
  hasExifMetadata,
  hasId3Metadata,
  type MetadataFilterCriteria,
} from './metadataFilter';

export type LocalAiAction =
  | {
      type: 'quarantine_files';
      label: string;
      historyType: OperationHistoryEntry['type'];
      description: string;
      fileIds: string[];
      bytesFreed: number;
    }
  | {
      type: 'restore_quarantine';
      label: string;
      fileIds: string[];
    }
  | {
      type: 'move_files';
      label: string;
      fileIds: string[];
      targetFolder: string;
    }
  | {
      type: 'rename_file';
      label: string;
      fileId: string;
      oldName: string;
      newName: string;
    }
  | {
      type: 'apply_consolidation';
      label: string;
      groups: ConsolidationGroup[];
      namingPreference: CanonicalNamingPreference;
      groupBySeason: boolean;
    }
  | {
      type: 'apply_organization_plan';
      label: string;
      strategy: OrganizationStrategy;
      items: OrganizationPlanItem[];
    }
  | {
      type: 'create_rule';
      label: string;
      rule: Omit<AutoRule, 'id'>;
    }
  | {
      type: 'apply_auto_rules';
      label: string;
      affectedCount: number;
    }
  | {
      type: 'undo_last';
      label: string;
      entryId: string;
    };

export interface LocalAiEffects {
  navigateTab?: AppTab;
  organizerSubTab?: 'auto' | 'plan' | 'rules' | 'cleanup';
  setTheme?: ThemeMode;
  toggleWatchFolder?: boolean;
  clearExplorerFilters?: boolean;
  explorerFolder?: string | null;
  explorerCategory?: FileCategory | 'Todos';
  metadataFilter?: MetadataFilterCriteria;
  semanticMatches?: SemanticSearchMatch[] | null;
  semanticQueryLabel?: string;
  previewConsolidation?: {
    groups: ConsolidationGroup[];
    summary: string;
    namingPreference: CanonicalNamingPreference;
    groupBySeason: boolean;
  };
  previewOrganizationPlan?: {
    strategy: OrganizationStrategy;
    items: OrganizationPlanItem[];
    summary: string;
  };
}

export interface LocalAiResponse {
  categoryLabel: string;
  reply: string;
  matchedFiles: WorkspaceFile[];
  action?: LocalAiAction;
  effects?: LocalAiEffects;
  suggestions?: string[];
}

export interface LocalAiContext {
  files: WorkspaceFile[];
  duplicateGroups: DuplicateGroup[];
  autoRules: AutoRule[];
  history: OperationHistoryEntry[];
  activeQualityProfile: QualityProfile;
  namingPreference: CanonicalNamingPreference;
  groupBySeason: boolean;
  keeperStrategy: KeeperStrategy;
  visualThreshold: number;
  hasDiskHandle: boolean;
  lastMatchedFileIds?: string[];
}

export function normalizePromptText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'a',
  'en',
  'por',
  'para',
  'con',
  'sin',
  'y',
  'o',
  'que',
  'se',
  'me',
  'mi',
  'mis',
  'su',
  'sus',
  'todo',
  'todos',
  'toda',
  'todas',
  'archivos',
  'archivo',
  'ficheros',
  'fichero',
  'carpeta',
  'carpetas',
  'busca',
  'buscar',
  'encuentra',
  'encontrar',
  'muestra',
  'muestrame',
  'mostrar',
  'ver',
  'dame',
  'lista',
  'listar',
  'filtra',
  'filtrar',
  'solo',
  'solamente',
  'donde',
  'tengan',
  'tenga',
  'llamados',
  'cuya',
  'cuyo',
  'esta',
  'este',
  'estos',
  'estas',
  'ano',
  'anos',
  'toma',
  'tomadas',
  'hechas',
  'creados',
  'dentro',
]);

const EXTENSION_ALIASES: Array<[RegExp, string]> = [
  [/\b\.?(mp4|mkv|avi|mov|webm)\b/g, '$1'],
  [/\b\.?(mp3|flac|wav|ogg|m4a|aac)\b/g, '$1'],
  [/\b\.?(jpe?g|png|webp|gif|heic|raw)\b/g, '$1'],
  [/\b\.?(pdf|docx?|xlsx?|pptx?|txt|csv|md)\b/g, '$1'],
  [/\b\.?(srt|ass|vtt)\b/g, '$1'],
  [/\b\.?(exe|msi)\b/g, '$1'],
  [/\b\.?(zip|rar|7z)\b/g, '$1'],
];

function detectExtensions(norm: string): string[] {
  const exts = new Set<string>();
  for (const [regex] of EXTENSION_ALIASES) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(norm)) !== null) {
      let ext = m[1].toLowerCase();
      if (ext === 'jpeg') ext = 'jpg';
      exts.add(ext);
    }
  }
  return Array.from(exts);
}

function detectCategory(norm: string): FileCategory | undefined {
  if (/\b(imagenes|imagen|fotos|fotografias|foto)\b/.test(norm)) return 'Imágenes';
  if (/\b(videos|video|peliculas|pelicula|novelas|novela|series|serie|capitulos)\b/.test(norm))
    return 'Videos';
  if (/\b(audio|audios|musica|canciones|cancion|pistas|pista)\b/.test(norm)) return 'Audio';
  if (/\b(documentos|documento|informes|informe|contratos|contrato|presupuestos|presupuesto)\b/.test(norm))
    return 'Documentos';
  if (/\b(instaladores|instalador|programas|programa|ejecutables)\b/.test(norm))
    return 'Instaladores';
  if (/\b(comprimidos|comprimido)\b/.test(norm)) return 'Comprimidos';
  if (/\b(codigo|scripts)\b/.test(norm)) return 'Código';
  return undefined;
}

function detectSizeConstraint(norm: string): { minBytes?: number; maxBytes?: number } {
  const gtMatch = norm.match(
    /(?:mayor(?:es)?\s+(?:a|que|de)|mas\s+de|minimo|>=?|superior(?:es)?\s+a)\s*(\d+(?:[.,]\d+)?)\s*(kb|mb|gb)\b/
  );
  if (gtMatch) {
    const val = parseFloat(gtMatch[1].replace(',', '.'));
    const unit = gtMatch[2];
    const mult = unit === 'gb' ? 1024 ** 3 : unit === 'mb' ? 1024 ** 2 : 1024;
    return { minBytes: val * mult };
  }

  const ltMatch = norm.match(
    /(?:menor(?:es)?\s+(?:a|que|de)|menos\s+de|maximo|<=?|inferior(?:es)?\s+a)\s*(\d+(?:[.,]\d+)?)\s*(kb|mb|gb)\b/
  );
  if (ltMatch) {
    const val = parseFloat(ltMatch[1].replace(',', '.'));
    const unit = ltMatch[2];
    const mult = unit === 'gb' ? 1024 ** 3 : unit === 'mb' ? 1024 ** 2 : 1024;
    return { maxBytes: val * mult };
  }

  if (/\b(pesados|pesadas|grandes|enormes)\b/.test(norm)) {
    return { minBytes: 30 * 1024 * 1024 };
  }
  return {};
}

function detectMetadataCriteria(
  norm: string,
  activeFiles: WorkspaceFile[]
): { criteria: MetadataFilterCriteria; hasSpecificField: boolean } | null {
  const years = Array.from(new Set(norm.match(/\b(19\d{2}|20\d{2})\b/g) ?? []));
  const year = years[0] || '';

  const makes = new Set<string>();
  const models = new Set<string>();
  const artists = new Set<string>();
  const genres = new Set<string>();
  for (const f of activeFiles) {
    if (f.mediaMeta?.cameraMake) makes.add(f.mediaMeta.cameraMake);
    if (f.mediaMeta?.cameraModel) models.add(f.mediaMeta.cameraModel);
    if (f.mediaMeta?.artist) artists.add(f.mediaMeta.artist);
    if (f.mediaMeta?.genre) genres.add(f.mediaMeta.genre);
  }

  let matchedMake = '';
  for (const make of makes) {
    if (norm.includes(normalizePromptText(make))) {
      matchedMake = make;
      break;
    }
  }

  let matchedModel = '';
  for (const model of models) {
    if (norm.includes(normalizePromptText(model))) {
      matchedModel = model;
      break;
    }
  }

  let matchedArtist = '';
  for (const artist of artists) {
    if (norm.includes(normalizePromptText(artist))) {
      matchedArtist = artist;
      break;
    }
  }

  let matchedGenre = '';
  // Check longest genre names first so "rock en espanol" matches before "rock"
  const sortedGenres = Array.from(genres).sort((a, b) => b.length - a.length);
  for (const genre of sortedGenres) {
    if (norm.includes(normalizePromptText(genre))) {
      matchedGenre = genre;
      break;
    }
  }

  const mentionsExif = /\b(exif|camara|camaras|disparadas|tomadas)\b/.test(norm);
  const mentionsId3 = /\b(id3|genero|generos|artista|artistas|album)\b/.test(norm);
  const mentionsFotos = /\b(fotos|fotografias|foto|imagenes)\b/.test(norm);
  const mentionsMusica = /\b(musica|canciones|cancion|pistas|pista|audio)\b/.test(norm);

  const hasSpecific = Boolean(
    matchedMake || matchedModel || matchedArtist || matchedGenre || (year && (mentionsFotos || mentionsMusica || mentionsExif || mentionsId3))
  );

  if (!hasSpecific && !mentionsExif && !mentionsId3) {
    return null;
  }

  let scope: MetadataFilterCriteria['scope'] = 'all_with_meta';
  if (matchedMake || matchedModel || mentionsExif || (mentionsFotos && !mentionsMusica && !matchedArtist && !matchedGenre)) {
    scope = 'exif';
  } else if (matchedArtist || matchedGenre || mentionsId3 || (mentionsMusica && !mentionsFotos && !matchedMake)) {
    scope = 'id3';
  }

  return {
    criteria: {
      ...DEFAULT_METADATA_FILTER,
      scope,
      cameraMake: matchedMake,
      cameraModel: matchedModel,
      artist: matchedArtist,
      genre: matchedGenre,
      year,
    },
    hasSpecificField: hasSpecific,
  };
}

function detectTargetFolderFromMoveCommand(rawPrompt: string): string | null {
  const norm = normalizePromptText(rawPrompt);
  const normMatch = norm.match(
    /(?:mueve(?:lo|la|los|las)?|mover|envia(?:lo|la|los|las)?|enviar|pasa(?:lo|la|los|las)?|pasar|traslada(?:lo|la|los|las)?|trasladar|lleva(?:lo|la|los|las)?|llevar|guarda(?:lo|la|los|las)?|guardar)\b[\s\S]*?\b(?:a|hacia|en)\s+(?:la\s+carpeta\s+)?["“]?([a-z0-9 _./\\-]{2,60})["”]?$/i
  );
  if (!normMatch) return null;
  const rawTail = rawPrompt.match(
    /\b(?:a|hacia|en)\s+(?:la\s+carpeta\s+)?["“]?([A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ _./\\-]{2,60})["”]?$/i
  );
  const candidate = (rawTail ? rawTail[1] : normMatch[1])
    .trim()
    .replace(/[.?!]+$/, '')
    .trim();
  if (/^cuarentena$/i.test(candidate)) return null;
  return candidate.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function detectExistingFolderMention(norm: string, activeFiles: WorkspaceFile[]): string | null {
  const folders = Array.from(
    new Set(activeFiles.map((f) => f.folder).filter((f) => Boolean(f)))
  ).sort((a, b) => b.length - a.length);

  for (const folder of folders) {
    const folderNorm = normalizePromptText(folder);
    if (norm.includes(folderNorm)) return folder;
    const leaf = folderNorm.split('/').pop() || '';
    if (leaf.length >= 4 && norm.includes(leaf)) return folder;
  }
  return null;
}

export function scoreFilesLocally(
  files: WorkspaceFile[],
  rawQuery: string
): Array<{ file: WorkspaceFile; reason: string; score: number }> {
  const norm = normalizePromptText(rawQuery);
  const active = files.filter((f) => !f.trashedAt);
  const exts = detectExtensions(norm);
  const sizeBounds = detectSizeConstraint(norm);
  const cat = detectCategory(norm);
  const wantsJunk = /\b(temporal|temporales|basura|cache)\b/.test(norm);
  const wantsDup = /\b(duplicado|duplicados|repetido|repetidos|copia|copias)\b/.test(norm);

  const tokens = norm
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !/^(kb|mb|gb)$/.test(t));

  const results: Array<{ file: WorkspaceFile; reason: string; score: number }> = [];

  for (const file of active) {
    if (exts.length > 0 && !exts.includes(file.extension.toLowerCase())) continue;
    if (cat && file.category !== cat && exts.length === 0) continue;
    if (sizeBounds.minBytes !== undefined && file.sizeBytes < sizeBounds.minBytes) continue;
    if (sizeBounds.maxBytes !== undefined && file.sizeBytes > sizeBounds.maxBytes) continue;
    if (wantsJunk && !file.isJunk) continue;

    const haystack = normalizePromptText(
      [
        file.name,
        file.folder,
        file.category,
        file.extension,
        file.note,
        file.textSnippet,
        file.aiInfo?.identifiedTitle,
        file.aiInfo?.summary,
        file.aiInfo?.tags?.join(' '),
        file.mediaMeta?.cameraMake,
        file.mediaMeta?.cameraModel,
        file.mediaMeta?.dateTaken,
        file.mediaMeta?.artist,
        file.mediaMeta?.title,
        file.mediaMeta?.album,
        file.mediaMeta?.genre,
        file.mediaMeta?.year,
      ]
        .filter(Boolean)
        .join(' ')
    );

    const matchedTokens = tokens.filter((t) => haystack.includes(t));
    const hasStructuredCondition =
      exts.length > 0 ||
      Boolean(cat) ||
      sizeBounds.minBytes !== undefined ||
      sizeBounds.maxBytes !== undefined ||
      wantsJunk ||
      wantsDup;

    if (!hasStructuredCondition && tokens.length > 0 && matchedTokens.length === 0) {
      continue;
    }

    // If user combined a category + specific keywords (e.g. "fotos de Barcelona"), prefer/require keyword hits when tokens exist beyond category words
    const meaningfulTokens = tokens.filter(
      (t) =>
        ![
          'imagenes',
          'imagen',
          'fotos',
          'foto',
          'videos',
          'video',
          'audio',
          'musica',
          'canciones',
          'documentos',
          'instaladores',
          'comprimidos',
          'pesados',
          'pesadas',
          'grandes',
          'temporal',
          'temporales',
          'basura',
          'duplicados',
          'duplicado',
          'mayor',
          'mayores',
          'menor',
          'menores',
        ].includes(t) && !exts.includes(t) && !/^\d+$/.test(t)
    );

    if (meaningfulTokens.length > 0 && matchedTokens.length === 0 && !wantsJunk && !wantsDup) {
      continue;
    }

    let score = matchedTokens.length * 10;
    if (exts.length > 0) score += 8;
    if (cat && file.category === cat) score += 6;
    if (sizeBounds.minBytes !== undefined) score += 5;
    if (wantsJunk && file.isJunk) score += 12;

    const reasons: string[] = [];
    if (exts.length > 0) reasons.push(`.${file.extension.toUpperCase()}`);
    if (sizeBounds.minBytes !== undefined || sizeBounds.maxBytes !== undefined) {
      reasons.push(formatBytes(file.sizeBytes));
    }
    if (matchedTokens.length > 0) {
      reasons.push(`coincide con "${matchedTokens.slice(0, 3).join(', ')}"`);
    } else if (cat) {
      reasons.push(file.category);
    }

    results.push({
      file,
      score,
      reason: reasons.join(' · ') || 'Coincidencia local',
    });
  }

  return results.sort((a, b) => b.score - a.score || b.file.sizeBytes - a.file.sizeBytes);
}

/**
 * 100% local offline AI command interpreter & workspace orchestrator for OrdenaIA.
 * Parses natural-language Spanish instructions into structured actions, filters,
 * consolidation plans, rules, navigation, and diagnostics without network or API quota.
 */
export function runLocalAiInstruction(
  rawInput: string,
  ctx: LocalAiContext
): LocalAiResponse {
  const trimmed = rawInput.trim();
  const norm = normalizePromptText(trimmed);
  const activeFiles = ctx.files.filter((f) => !f.trashedAt);
  const quarantinedFiles = ctx.files.filter((f) => Boolean(f.trashedAt));

  if (!trimmed) {
    return {
      categoryLabel: 'Ayuda',
      reply:
        'Escribe una instrucción para gestionar tus archivos en local, por ejemplo: "Mueve los temporales a cuarentena", "Busca fotos de Canon de 2024" o "Unifica las novelas turcas".',
      matchedFiles: [],
      suggestions: [
        '¿Qué puedo limpiar ahora?',
        'Unifica las novelas turcas por temporada',
        'Busca fotos de Canon de 2025',
        'Mueve los temporales a cuarentena',
      ],
    };
  }

  // 1. Help / Capabilities
  if (
    /^(ayuda|help|que puedes hacer|como funciona|comandos|instrucciones)\??$/.test(norm) ||
    /\b(que instrucciones|que sabes hacer)\b/.test(norm)
  ) {
    return {
      categoryLabel: 'Capacidades locales',
      reply:
        'Puedo gestionar OrdenaIA 100% en tu equipo sin internet ni cuota: buscar por EXIF/ID3 o lenguaje natural, detectar y enviar duplicados o temporales a cuarentena, unificar series/colecciones por idioma y formato, generar planes de organización, crear reglas automáticas, cambiar de vista o tema y deshacer acciones.',
      matchedFiles: [],
      suggestions: [
        'Resumen de la carpeta',
        'Mueve los temporales a cuarentena',
        'Unifica las novelas turcas por temporada',
        'Filtra música electrónica',
      ],
    };
  }

  // 2. Theme switching
  if (/\b(tema|modo)\s+(oscuro|dark|noche)\b/.test(norm) || /\bpon\s+oscuro\b/.test(norm)) {
    return {
      categoryLabel: 'Apariencia',
      reply: 'Tema oscuro activado para toda la aplicación.',
      matchedFiles: [],
      effects: { setTheme: 'dark' },
    };
  }
  if (/\b(tema|modo)\s+(claro|light|dia)\b/.test(norm) || /\bpon\s+claro\b/.test(norm)) {
    return {
      categoryLabel: 'Apariencia',
      reply: 'Tema claro activado para toda la aplicación.',
      matchedFiles: [],
      effects: { setTheme: 'light' },
    };
  }
  if (/\b(tema|modo)\s+(sistema|windows|automatico)\b/.test(norm)) {
    return {
      categoryLabel: 'Apariencia',
      reply: 'Apariencia sincronizada con la configuración de Windows.',
      matchedFiles: [],
      effects: { setTheme: 'system' },
    };
  }

  // 3. Undo last history action
  if (/\b(deshaz|deshacer|revierte|revertir)\b/.test(norm)) {
    const undoable = ctx.history.find((h) => !h.undone && Boolean(h.undoPayload));
    if (!undoable) {
      return {
        categoryLabel: 'Historial',
        reply: 'No hay ninguna operación reciente pendiente de revertir en el historial.',
        matchedFiles: [],
        effects: { navigateTab: 'history' },
      };
    }
    return {
      categoryLabel: 'Deshacer operación',
      reply: `Listo para revertir la última operación: "${undoable.description}".`,
      matchedFiles: [],
      effects: { navigateTab: 'history' },
      action: {
        type: 'undo_last',
        label: 'Revertir última acción',
        entryId: undoable.id,
      },
    };
  }

  // 4. Restore from quarantine
  if (/\b(restaura|restaurar|recupera|recuperar)\b[\s\S]*\b(cuarentena|borrados|eliminados)\b/.test(norm)) {
    if (quarantinedFiles.length === 0) {
      return {
        categoryLabel: 'Cuarentena',
        reply: 'La carpeta de cuarentena está vacía en este momento.',
        matchedFiles: [],
        effects: { navigateTab: 'duplicates' },
      };
    }
    return {
      categoryLabel: 'Restaurar cuarentena',
      reply: `Encontré ${quarantinedFiles.length} ${quarantinedFiles.length === 1 ? 'archivo' : 'archivos'} en cuarentena listos para restaurar a su carpeta original.`,
      matchedFiles: quarantinedFiles,
      effects: { navigateTab: 'duplicates' },
      action: {
        type: 'restore_quarantine',
        label: `Restaurar ${quarantinedFiles.length} ${quarantinedFiles.length === 1 ? 'archivo' : 'archivos'}`,
        fileIds: quarantinedFiles.map((f) => f.id),
      },
    };
  }

  // 5. Clear explorer filters
  if (/\b(limpia|limpiar|quita|quitar|borra|restablece)\s+(los\s+)?(filtros|busqueda)\b/.test(norm)) {
    return {
      categoryLabel: 'Explorador',
      reply: 'Filtros del explorador restablecidos. Ahora ves todos los archivos activos.',
      matchedFiles: [],
      effects: {
        navigateTab: 'explorer',
        clearExplorerFilters: true,
      },
    };
  }

  // 6. Folder watcher toggle
  if (/\b(vigila|vigilar|vigilancia|monitorea|monitoreo)\b/.test(norm)) {
    const wantsOff = /\b(deten|detener|apaga|apagar|desactiva|desactivar|para|parar)\b/.test(norm);
    if (!ctx.hasDiskHandle && !wantsOff) {
      return {
        categoryLabel: 'Integración Windows',
        reply:
          'Para activar la vigilancia automática en tiempo real primero debes conectar una carpeta real de Windows con "Conectar carpeta". Te llevo a Integración Windows.',
        matchedFiles: [],
        effects: { navigateTab: 'windows' },
      };
    }
    return {
      categoryLabel: 'Vigilancia automática',
      reply: wantsOff
        ? 'Vigilancia automática de carpeta desactivada.'
        : 'Vigilancia automática activada: detectaré archivos nuevos y cambios cada pocos segundos.',
      matchedFiles: [],
      effects: { navigateTab: 'windows', toggleWatchFolder: !wantsOff },
    };
  }

  // 7. Quarantine junk / temporary files
  if (
    /\b(limpia|limpiar|elimina|eliminar|borra|borrar|mueve|mover|manda|mandar|envia|enviar|cuarentena)\b/.test(
      norm
    ) &&
    /\b(temporal|temporales|basura|cache|thumbs)\b/.test(norm)
  ) {
    const junk = activeFiles.filter((f) => f.isJunk);
    if (junk.length === 0) {
      return {
        categoryLabel: 'Limpieza local',
        reply: 'Tu carpeta está limpia: no hay archivos temporales ni caché pendientes.',
        matchedFiles: [],
      };
    }
    const bytes = junk.reduce((s, f) => s + f.sizeBytes, 0);
    return {
      categoryLabel: 'Cuarentena de temporales',
      reply: `Detecté ${junk.length} ${junk.length === 1 ? 'archivo temporal o de caché' : 'archivos temporales o de caché'} (${formatBytes(bytes)}). Puedes moverlos de forma segura a cuarentena.`,
      matchedFiles: junk,
      effects: { navigateTab: 'organizer', organizerSubTab: 'cleanup' },
      action: {
        type: 'quarantine_files',
        label: `Mover ${junk.length} temporales a cuarentena (${formatBytes(bytes)})`,
        historyType: 'delete_junk',
        description: `IA Local: ${junk.length} ${junk.length === 1 ? 'archivo temporal movido' : 'archivos temporales movidos'} a cuarentena`,
        fileIds: junk.map((f) => f.id),
        bytesFreed: bytes,
      },
    };
  }

  // 8. Quarantine duplicates
  if (
    /\b(limpia|limpiar|elimina|eliminar|borra|borrar|mueve|mover|manda|mandar|envia|enviar|cuarentena|resuelve|resolver)\b/.test(
      norm
    ) &&
    /\b(duplicado|duplicados|repetido|repetidos|copia|copias)\b/.test(norm)
  ) {
    const groups =
      ctx.duplicateGroups.length > 0
        ? ctx.duplicateGroups
        : findDuplicateGroups(activeFiles, {
            visualThreshold: ctx.visualThreshold,
            keeperStrategy: ctx.keeperStrategy,
          });

    const dupIds: string[] = [];
    let bytes = 0;
    for (const g of groups) {
      for (const f of g.files) {
        if (f.id !== g.keeperId) {
          dupIds.push(f.id);
          bytes += f.sizeBytes;
        }
      }
    }

    if (dupIds.length === 0) {
      return {
        categoryLabel: 'Duplicados',
        reply: 'No se detectaron archivos duplicados activos en este momento.',
        matchedFiles: [],
        effects: { navigateTab: 'duplicates' },
      };
    }

    const dupFiles = activeFiles.filter((f) => dupIds.includes(f.id));
    return {
      categoryLabel: 'Cuarentena de duplicados',
      reply: `Encontré ${groups.length} grupos de duplicados (${dupIds.length} copias redundantes, ${formatBytes(bytes)} recuperables). Conservaré la mejor copia de cada grupo y moveré el resto a cuarentena.`,
      matchedFiles: dupFiles,
      effects: { navigateTab: 'duplicates' },
      action: {
        type: 'quarantine_files',
        label: `Mover ${dupIds.length} duplicados a cuarentena (${formatBytes(bytes)})`,
        historyType: 'delete_duplicates',
        description: `IA Local: ${dupIds.length} duplicados movidos a cuarentena`,
        fileIds: dupIds,
        bytesFreed: bytes,
      },
    };
  }

  // 9. Consolidate series / cross-language / cross-format collections
  if (
    /\b(unifica|unificar|consolida|consolidar|fusiona|fusionar|agrupa|agrupar)\b/.test(norm) ||
    /\b(novela|novelas|turcas|turca|uzak|lejos de mi|series|colecciones)\b/.test(norm)
  ) {
    let namingPreference = ctx.namingPreference;
    if (/\b(original|turco)\b/.test(norm) && !/\bespanol\b/.test(norm)) {
      namingPreference = 'original';
    } else if (/\bambos\b/.test(norm)) {
      namingPreference = 'both';
    } else if (/\bespanol\b/.test(norm)) {
      namingPreference = 'spanish';
    }

    const groupBySeason = /\btemporada(s)?\b/.test(norm) ? true : ctx.groupBySeason;
    const plan = buildLocalConsolidationPlan(ctx.files, {
      namingPreference,
      groupBySeason,
      qualityProfile: ctx.activeQualityProfile,
    });

    if (plan.groups.length === 0) {
      return {
        categoryLabel: 'Consolidación local',
        reply: 'No detecté colecciones o carpetas equivalentes en distintos idiomas o formatos para unificar.',
        matchedFiles: [],
        effects: { navigateTab: 'organizer', organizerSubTab: 'auto' },
      };
    }

    const involvedIds = new Set<string>();
    let duplicateCount = 0;
    let sidecarCount = 0;
    for (const g of plan.groups) {
      for (const item of g.items) {
        involvedIds.add(item.keeperId);
        duplicateCount += item.duplicateIds.length;
        sidecarCount += item.sidecarFileIds?.length ?? 0;
      }
    }

    return {
      categoryLabel: 'Consolidación multi-idioma',
      reply: `${plan.summary} Ya cargué la vista previa en el Organizador IA.`,
      matchedFiles: activeFiles.filter((f) => involvedIds.has(f.id)),
      effects: {
        navigateTab: 'organizer',
        organizerSubTab: 'auto',
        previewConsolidation: {
          groups: plan.groups,
          summary: plan.summary,
          namingPreference,
          groupBySeason,
        },
      },
      action: {
        type: 'apply_consolidation',
        label: `Aplicar unificación (${plan.groups.length} ${plan.groups.length === 1 ? 'colección' : 'colecciones'})`,
        groups: plan.groups,
        namingPreference,
        groupBySeason,
      },
    };
  }

  // 10. Create automatic rule
  if (/\bregla\b/.test(norm) && /\b(crea|crear|agrega|agregar|anade|anadir|nueva|configura|configurar)\b/.test(norm)) {
    const exts = detectExtensions(norm);
    const cat = detectCategory(norm);
    const targetFolder =
      detectTargetFolderFromMoveCommand(trimmed) ||
      (cat ? cat : exts.length > 0 ? 'Organizados' : 'Documentos/{AAAA}');
    const isQuarantine = /\bcuarentena\b/.test(norm);

    let matchType: AutoRule['matchType'] = 'extension';
    let pattern = exts.join(',');
    if (/\b(temporal|temporales|basura)\b/.test(norm)) {
      matchType = 'junk';
      pattern = '';
    } else if (exts.length > 0) {
      matchType = 'extension';
      pattern = exts.join(',');
    } else if (cat) {
      matchType = 'category';
      pattern = cat;
    } else {
      const size = detectSizeConstraint(norm);
      if (size.minBytes) {
        matchType = 'min_size_mb';
        pattern = String(Math.round(size.minBytes / (1024 * 1024)));
      }
    }

    if (matchType !== 'junk' && !pattern) {
      return {
        categoryLabel: 'Reglas automáticas',
        reply:
          'Indícame qué criterio usar en la regla, por ejemplo: "Crea una regla para mover .pdf a Documentos/PDF" o "Crea una regla para mandar temporales a cuarentena".',
        matchedFiles: [],
        effects: { navigateTab: 'organizer', organizerSubTab: 'rules' },
      };
    }

    const rule: Omit<AutoRule, 'id'> = {
      name: isQuarantine
        ? `IA Local: Cuarentena (${pattern || 'temporales'})`
        : `IA Local: ${pattern} → ${targetFolder}`,
      enabled: true,
      matchType,
      pattern,
      action: isQuarantine ? 'quarantine' : 'move',
      targetFolder: isQuarantine ? '_Cuarentena_OrdenaIA' : targetFolder,
    };

    return {
      categoryLabel: 'Nueva regla automática',
      reply: `Preparé la regla "${rule.name}". Confirma para guardarla en tus reglas automáticas.`,
      matchedFiles: [],
      effects: { navigateTab: 'organizer', organizerSubTab: 'rules' },
      action: {
        type: 'create_rule',
        label: `Guardar regla "${rule.name}"`,
        rule,
      },
    };
  }

  // 11. Apply existing auto rules
  if (/\b(aplica|aplicar|ejecuta|ejecutar)\b[\s\S]*\breglas\b/.test(norm)) {
    const matches = evaluateAutoRules(activeFiles, ctx.autoRules);
    if (matches.length === 0) {
      return {
        categoryLabel: 'Reglas automáticas',
        reply: 'Ningún archivo activo coincide actualmente con tus reglas automáticas habilitadas.',
        matchedFiles: [],
        effects: { navigateTab: 'organizer', organizerSubTab: 'rules' },
      };
    }
    return {
      categoryLabel: 'Reglas automáticas',
      reply: `Tus reglas automáticas coinciden con ${matches.length} ${matches.length === 1 ? 'archivo' : 'archivos'}.`,
      matchedFiles: matches.map((m) => m.file),
      effects: { navigateTab: 'organizer', organizerSubTab: 'rules' },
      action: {
        type: 'apply_auto_rules',
        label: `Ejecutar reglas en ${matches.length} ${matches.length === 1 ? 'archivo' : 'archivos'}`,
        affectedCount: matches.length,
      },
    };
  }

  // 12. Rename single file
  const renameMatch = trimmed.match(
    /^(?:renombra|renombrar|cambia(?:r)?\s+el\s+nombre\s+(?:de|a))\s+["“]?([^"”]+?)["”]?\s+(?:a|por)\s+["“]?([^"”]+?)["”]?$/i
  );
  if (renameMatch) {
    const srcQuery = normalizePromptText(renameMatch[1]);
    const newName = renameMatch[2].trim();
    const target =
      activeFiles.find((f) => normalizePromptText(f.name) === srcQuery) ||
      activeFiles.find((f) => normalizePromptText(f.name).includes(srcQuery));
    if (!target) {
      return {
        categoryLabel: 'Renombrar',
        reply: `No encontré ningún archivo activo que coincida con "${renameMatch[1].trim()}".`,
        matchedFiles: [],
      };
    }
    return {
      categoryLabel: 'Renombrar archivo',
      reply: `Listo para renombrar "${target.name}" a "${newName}".`,
      matchedFiles: [target],
      action: {
        type: 'rename_file',
        label: `Renombrar a "${newName}"`,
        fileId: target.id,
        oldName: target.name,
        newName,
      },
    };
  }

  // 13. Move files (specific criteria or contextual pronouns like "muévelos a ...")
  const targetFolder = detectTargetFolderFromMoveCommand(trimmed);
  if (targetFolder) {
    const usesContext =
      /\b(muevelos|muevelas|muevelo|muevela|pasalos|pasalas|envialos|envialas|esos|esas|resultados)\b/.test(
        norm
      ) && (ctx.lastMatchedFileIds?.length ?? 0) > 0;

    let filesToMove: WorkspaceFile[] = [];
    if (usesContext && ctx.lastMatchedFileIds) {
      const idSet = new Set(ctx.lastMatchedFileIds);
      filesToMove = activeFiles.filter((f) => idSet.has(f.id));
    } else {
      const stripDest = trimmed.replace(
        /\b(?:a|hacia|en)\s+(?:la\s+carpeta\s+)?["“]?[A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ _./\\-]{2,60}["”]?$/i,
        ''
      );
      const metaCheck = detectMetadataCriteria(normalizePromptText(stripDest), activeFiles);
      if (metaCheck && metaCheck.hasSpecificField) {
        filesToMove = filterFilesByMetadata(activeFiles, metaCheck.criteria);
      } else {
        filesToMove = scoreFilesLocally(activeFiles, stripDest).map((r) => r.file);
      }
    }

    if (filesToMove.length === 0) {
      return {
        categoryLabel: 'Mover archivos',
        reply: `No encontré archivos activos que coincidan con tu criterio para mover a "${targetFolder}".`,
        matchedFiles: [],
      };
    }

    return {
      categoryLabel: 'Mover archivos',
      reply: `Encontré ${filesToMove.length} ${filesToMove.length === 1 ? 'archivo' : 'archivos'} listos para mover a "${targetFolder}".`,
      matchedFiles: filesToMove,
      effects: { navigateTab: 'explorer' },
      action: {
        type: 'move_files',
        label: `Mover ${filesToMove.length} ${filesToMove.length === 1 ? 'archivo' : 'archivos'} a ${targetFolder}`,
        fileIds: filesToMove.map((f) => f.id),
        targetFolder,
      },
    };
  }

  // 14. Organize entire folder by strategy
  if (
    /\b(organiza|organizar|ordena|ordenar|clasifica|clasificar)\b/.test(norm) &&
    (/\b(categoria|categorias|fecha|fechas|ano|extension|extensiones|tipo|tipos|tamano|todo|archivos|carpeta)\b/.test(
      norm
    ) ||
      /^(organiza|ordena)(\s+todo)?$/.test(norm))
  ) {
    let strategy: OrganizationStrategy = 'by_category';
    if (/\b(fecha|fechas|ano|mes)\b/.test(norm)) strategy = 'by_date';
    else if (/\b(extension|extensiones|formato|formatos)\b/.test(norm)) strategy = 'by_extension';
    else if (/\b(tamano|tamanos|peso)\b/.test(norm)) strategy = 'by_size';

    const items = buildRuleBasedPlan(ctx.files, strategy);
    const strategyLabel =
      strategy === 'by_date'
        ? 'por fecha'
        : strategy === 'by_extension'
          ? 'por extensión'
          : strategy === 'by_size'
            ? 'por tamaño'
            : 'por categoría';
    const summary = `Plan local generado ${strategyLabel} para ${items.length} archivos.`;

    return {
      categoryLabel: 'Plan de organización',
      reply: `${summary} Abrí la vista previa en Organizador IA para que puedas revisar o aplicar todos los movimientos.`,
      matchedFiles: activeFiles.slice(0, 8),
      effects: {
        navigateTab: 'organizer',
        organizerSubTab: 'plan',
        previewOrganizationPlan: { strategy, items, summary },
      },
      action: {
        type: 'apply_organization_plan',
        label: `Aplicar organización ${strategyLabel} (${items.length} archivos)`,
        strategy,
        items,
      },
    };
  }

  // 15. Quarantine contextual files ("mándalos a cuarentena")
  if (
    /\b(cuarentena|elimina|eliminar|borra|borrar|manda|mandar)\b/.test(norm) &&
    /\b(esos|esas|estos|estas|resultados|anteriores|los|las)\b/.test(norm) &&
    (ctx.lastMatchedFileIds?.length ?? 0) > 0
  ) {
    const idSet = new Set(ctx.lastMatchedFileIds);
    const targets = activeFiles.filter((f) => idSet.has(f.id));
    if (targets.length > 0) {
      const bytes = targets.reduce((s, f) => s + f.sizeBytes, 0);
      return {
        categoryLabel: 'Cuarentena',
        reply: `Preparé ${targets.length} ${targets.length === 1 ? 'archivo' : 'archivos'} de tu selección anterior (${formatBytes(bytes)}) para mover a cuarentena.`,
        matchedFiles: targets,
        action: {
          type: 'quarantine_files',
          label: `Mover ${targets.length} a cuarentena (${formatBytes(bytes)})`,
          historyType: 'delete_file',
          description: `IA Local: ${targets.length} ${targets.length === 1 ? 'archivo movido' : 'archivos movidos'} a cuarentena`,
          fileIds: targets.map((f) => f.id),
          bytesFreed: bytes,
        },
      };
    }
  }

  // 16. Diagnostics / Status summary
  if (
    /\b(resumen|estado|diagnostico|espacio|cuanto|cuantos|analiza|auditoria|limpiar ahora)\b/.test(
      norm
    ) &&
    !/\b(busca|buscar|filtra|filtrar|muestra|muestrame)\b/.test(norm)
  ) {
    const totalBytes = activeFiles.reduce((s, f) => s + f.sizeBytes, 0);
    const junk = activeFiles.filter((f) => f.isJunk);
    const junkBytes = junk.reduce((s, f) => s + f.sizeBytes, 0);
    const dupCopies = ctx.duplicateGroups.reduce(
      (s, g) => s + Math.max(0, g.fileIds.length - 1),
      0
    );
    const dupBytes = ctx.duplicateGroups.reduce((s, g) => s + g.reclaimableBytes, 0);
    const exifCount = activeFiles.filter(hasExifMetadata).length;
    const id3Count = activeFiles.filter(hasId3Metadata).length;
    const consPlan = buildLocalConsolidationPlan(ctx.files, {
      namingPreference: ctx.namingPreference,
      groupBySeason: ctx.groupBySeason,
      qualityProfile: ctx.activeQualityProfile,
    });

    return {
      categoryLabel: 'Diagnóstico local',
      reply: `Carpeta analizada: ${activeFiles.length} archivos activos (${formatBytes(totalBytes)}). Detecté ${dupCopies} duplicados (${formatBytes(dupBytes)} recuperables), ${junk.length} temporales (${formatBytes(junkBytes)}), ${consPlan.groups.length} ${consPlan.groups.length === 1 ? 'colección multi-idioma para unificar' : 'colecciones multi-idioma para unificar'}, ${exifCount} fotos con EXIF y ${id3Count} pistas con ID3.`,
      matchedFiles: junk,
      suggestions: [
        ...(junk.length > 0 ? ['Mueve los temporales a cuarentena'] : []),
        ...(dupCopies > 0 ? ['Mueve los duplicados a cuarentena'] : []),
        ...(consPlan.groups.length > 0 ? ['Unifica las novelas turcas por temporada'] : []),
      ],
    };
  }

  // 17. Direct tab navigation (when not paired with a search/filter command)
  const isSearchVerb = /\b(busca|buscar|filtra|filtrar|muestra|muestrame|encuentra|encontrar|ver)\b/.test(
    norm
  );
  if (!isSearchVerb || /\b(abre|abrir|ir a|ve a|cambia a|pestana|vista)\b/.test(norm)) {
    if (/\b(duplicados|cuarentena)\b/.test(norm)) {
      return {
        categoryLabel: 'Navegación',
        reply: `Abriendo Duplicados y cuarentena (${ctx.duplicateGroups.length} grupos detectados).`,
        matchedFiles: [],
        effects: { navigateTab: 'duplicates' },
      };
    }
    if (/\b(organizador|reglas)\b/.test(norm)) {
      const subTab = /\breglas\b/.test(norm) ? 'rules' : 'auto';
      return {
        categoryLabel: 'Navegación',
        reply: 'Abriendo el Organizador inteligente IA.',
        matchedFiles: [],
        effects: { navigateTab: 'organizer', organizerSubTab: subTab },
      };
    }
    if (/\b(referencias|internet|web)\b/.test(norm)) {
      return {
        categoryLabel: 'Navegación',
        reply: 'Abriendo Referencias Web para identificar archivos multimedia en internet.',
        matchedFiles: [],
        effects: { navigateTab: 'references' },
      };
    }
    if (/\b(windows|notificaciones|toast|vigilancia|integracion)\b/.test(norm)) {
      return {
        categoryLabel: 'Navegación',
        reply: 'Abriendo Integración con Windows.',
        matchedFiles: [],
        effects: { navigateTab: 'windows' },
      };
    }
    if (/\b(historial|deshacer)\b/.test(norm)) {
      return {
        categoryLabel: 'Navegación',
        reply: `Abriendo el Historial (${ctx.history.length} operaciones registradas).`,
        matchedFiles: [],
        effects: { navigateTab: 'history' },
      };
    }
    if (/\b(explorador)\b/.test(norm)) {
      return {
        categoryLabel: 'Navegación',
        reply: 'Abriendo el Explorador de archivos.',
        matchedFiles: [],
        effects: { navigateTab: 'explorer' },
      };
    }
  }

  // 18. Strict EXIF / ID3 metadata filter instruction
  const metaCheck = detectMetadataCriteria(norm, activeFiles);
  if (metaCheck && (metaCheck.hasSpecificField || /\b(exif|id3)\b/.test(norm))) {
    const matched = filterFilesByMetadata(activeFiles, metaCheck.criteria);
    const filtersDesc = [
      metaCheck.criteria.cameraMake && `Cámara ${metaCheck.criteria.cameraMake}`,
      metaCheck.criteria.cameraModel && metaCheck.criteria.cameraModel,
      metaCheck.criteria.artist && `Artista ${metaCheck.criteria.artist}`,
      metaCheck.criteria.genre && `Género ${metaCheck.criteria.genre}`,
      metaCheck.criteria.year && `Año ${metaCheck.criteria.year}`,
    ]
      .filter(Boolean)
      .join(' · ');

    return {
      categoryLabel: 'Filtro EXIF / ID3',
      reply:
        matched.length > 0
          ? `Apliqué el filtro estricto (${filtersDesc || metaCheck.criteria.scope}) y encontré ${matched.length} ${matched.length === 1 ? 'archivo' : 'archivos'} en el Explorador.`
          : `Apliqué el filtro estricto (${filtersDesc || metaCheck.criteria.scope}), pero no hay coincidencias exactas en los metadatos extraídos.`,
      matchedFiles: matched,
      effects: {
        navigateTab: 'explorer',
        clearExplorerFilters: true,
        metadataFilter: metaCheck.criteria,
      },
    };
  }

  // 19. Folder navigation inside Explorer
  const mentionedFolder = detectExistingFolderMention(norm, activeFiles);
  if (mentionedFolder && /\b(abre|abrir|entra|entrar|ve a|muestra|muestrame|carpeta)\b/.test(norm)) {
    const inFolder = activeFiles.filter(
      (f) => f.folder === mentionedFolder || f.folder.startsWith(`${mentionedFolder}/`)
    );
    return {
      categoryLabel: 'Carpeta en Explorador',
      reply: `Mostrando la carpeta "${mentionedFolder}" (${inFolder.length} ${inFolder.length === 1 ? 'archivo' : 'archivos'}).`,
      matchedFiles: inFolder,
      effects: {
        navigateTab: 'explorer',
        clearExplorerFilters: true,
        explorerFolder: mentionedFolder,
      },
    };
  }

  // 20. General local semantic & attribute search
  const scored = scoreFilesLocally(ctx.files, trimmed);
  if (scored.length > 0) {
    const matches: SemanticSearchMatch[] = scored.map((r) => ({
      id: r.file.id,
      reason: r.reason,
    }));
    return {
      categoryLabel: 'Búsqueda local inteligente',
      reply: `Encontré ${scored.length} ${scored.length === 1 ? 'archivo coincidente' : 'archivos coincidentes'} para "${trimmed}" y los filtré en el Explorador.`,
      matchedFiles: scored.map((r) => r.file),
      effects: {
        navigateTab: 'explorer',
        clearExplorerFilters: true,
        semanticMatches: matches,
        semanticQueryLabel: trimmed,
      },
      suggestions:
        scored.length > 0
          ? ['Mueve esos archivos a Documentos', 'Mándalos a cuarentena', 'Limpia los filtros']
          : undefined,
    };
  }

  // 21. Category-only fallback
  const catFallback = detectCategory(norm);
  if (catFallback) {
    const inCat = activeFiles.filter((f) => f.category === catFallback);
    return {
      categoryLabel: 'Filtro por categoría',
      reply: `Mostrando la categoría ${catFallback} (${inCat.length} archivos) en el Explorador.`,
      matchedFiles: inCat,
      effects: {
        navigateTab: 'explorer',
        clearExplorerFilters: true,
        explorerCategory: catFallback,
      },
    };
  }

  return {
    categoryLabel: 'Sin coincidencias',
    reply: `No encontré archivos ni una acción clara para "${trimmed}". Prueba especificar una acción (ej. "Mueve los temporales a cuarentena", "Organiza por categoría") o un criterio (ej. "Busca fotos de Canon", "Archivos mayores a 50 MB").`,
    matchedFiles: [],
    suggestions: [
      'Resumen de la carpeta',
      'Mueve los temporales a cuarentena',
      'Busca archivos mayores a 50 MB',
      'Ayuda',
    ],
  };
}
