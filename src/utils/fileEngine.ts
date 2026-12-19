import type {
  AutoRule,
  CanonicalNamingPreference,
  ConsolidationGroup,
  ConsolidationItem,
  DuplicateGroup,
  FileCategory,
  FolderTreeNode,
  KeeperStrategy,
  OrganizationPlanItem,
  OrganizationStrategy,
  QualityProfile,
  WorkspaceFile,
} from '../types';

const INVALID_WIN_CHARS = /[\\/:*?"<>|]/g;

const CATEGORY_MAP: Record<string, FileCategory> = {
  jpg: 'Imágenes',
  jpeg: 'Imágenes',
  png: 'Imágenes',
  webp: 'Imágenes',
  gif: 'Imágenes',
  bmp: 'Imágenes',
  heic: 'Imágenes',
  svg: 'Imágenes',
  raw: 'Imágenes',
  cr2: 'Imágenes',
  tif: 'Imágenes',
  tiff: 'Imágenes',
  mp4: 'Videos',
  mkv: 'Videos',
  mov: 'Videos',
  avi: 'Videos',
  webm: 'Videos',
  wmv: 'Videos',
  m4v: 'Videos',
  mp3: 'Audio',
  wav: 'Audio',
  flac: 'Audio',
  aac: 'Audio',
  ogg: 'Audio',
  m4a: 'Audio',
  pdf: 'Documentos',
  doc: 'Documentos',
  docx: 'Documentos',
  xls: 'Documentos',
  xlsx: 'Documentos',
  ppt: 'Documentos',
  pptx: 'Documentos',
  txt: 'Documentos',
  md: 'Documentos',
  csv: 'Documentos',
  rtf: 'Documentos',
  odt: 'Documentos',
  js: 'Código',
  ts: 'Código',
  tsx: 'Código',
  jsx: 'Código',
  py: 'Código',
  json: 'Código',
  html: 'Código',
  css: 'Código',
  cs: 'Código',
  ps1: 'Código',
  bat: 'Código',
  sql: 'Código',
  xml: 'Código',
  exe: 'Instaladores',
  msi: 'Instaladores',
  msix: 'Instaladores',
  dmg: 'Instaladores',
  zip: 'Comprimidos',
  rar: 'Comprimidos',
  '7z': 'Comprimidos',
  tar: 'Comprimidos',
  gz: 'Comprimidos',
};

export function getExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) return '';
  return filename.slice(dot + 1).toLowerCase();
}

export function getFileCategory(filename: string): FileCategory {
  const ext = getExtension(filename);
  return CATEGORY_MAP[ext] ?? 'Otros';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins % 60).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function sanitizeWindowsFilename(name: string, fallbackExt = ''): string {
  const cleaned = name
    .replace(INVALID_WIN_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');

  if (!cleaned) {
    return fallbackExt ? `archivo.${fallbackExt}` : 'archivo';
  }
  if (fallbackExt && !getExtension(cleaned)) {
    return `${cleaned}.${fallbackExt.toLowerCase()}`;
  }
  return cleaned;
}

export function normalizeWindowsFolder(folder: string): string {
  return folder
    .replace(/\\/g, '/')
    .split('/')
    .map((segment) => segment.replace(INVALID_WIN_CHARS, '').trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..')
    .join('/');
}

export function normalizeFilename(filename: string): string {
  const ext = getExtension(filename);
  const base = ext ? filename.slice(0, -(ext.length + 1)) : filename;

  return base
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*-\s*copia(\s*\(\d+\))?/gi, '')
    .replace(/\s*-\s*copy(\s*\(\d+\))?/gi, '')
    .replace(/_copia(_\d+)?/gi, '')
    .replace(/_copy(_\d+)?/gi, '')
    .replace(/_wa\d+/gi, '')
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/[_-]*(final|def|definitivo|nuevo|new|v\d+)$/gi, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isJunkOrTempFile(filename: string, sizeBytes = 0): boolean {
  const lower = filename.toLowerCase();
  if (
    lower === 'thumbs.db' ||
    lower === 'desktop.ini' ||
    lower === '.ds_store' ||
    lower.startsWith('~$')
  ) {
    return true;
  }
  const ext = getExtension(filename);
  if (['tmp', 'temp', 'bak', 'crdownload', 'part', 'old', 'log'].includes(ext)) {
    return true;
  }
  if (sizeBytes === 0 && (lower.includes('temp') || lower.includes('tmp'))) {
    return true;
  }
  return false;
}

export function computeHammingDistance(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hashA.length; i++) {
    const a = parseInt(hashA[i], 16);
    const b = parseInt(hashB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return 64;
    let xor = a ^ b;
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

export function computeSimilarityPercent(hashA: string, hashB: string): number {
  const totalBits = Math.max(hashA.length * 4, 1);
  const dist = computeHammingDistance(hashA, hashB);
  const pct = Math.round(((totalBits - dist) / totalBits) * 100);
  return Math.max(0, Math.min(100, pct));
}

export function isVisualMatch(hashA?: string, hashB?: string, thresholdPercent = 85): boolean {
  if (!hashA || !hashB || hashA.length !== hashB.length) return false;
  return computeSimilarityPercent(hashA, hashB) >= thresholdPercent;
}

function getCleanlinessPenalty(filename: string): number {
  let penalty = 0;
  const lower = filename.toLowerCase();
  if (/\(\d+\)/.test(lower)) penalty += 3;
  if (lower.includes('copia') || lower.includes('copy')) penalty += 4;
  if (/_wa\d+/.test(lower) || lower.startsWith('img_')) penalty += 2;
  if (lower.includes('final') || lower.includes('sin_titulo') || lower.includes('untitled')) penalty += 1;
  return penalty;
}

export function chooseBestKeeper(files: WorkspaceFile[], strategy: KeeperStrategy): WorkspaceFile {
  const sorted = [...files].sort((a, b) => {
    if (strategy === 'highest_quality') {
      const areaA = (a.width ?? 0) * (a.height ?? 0);
      const areaB = (b.width ?? 0) * (b.height ?? 0);
      if (areaA !== areaB) return areaB - areaA;
      // For documents/non-visual files of similar size, prefer the cleaner original name over "(1)" / "copia"
      if (areaA === 0 && areaB === 0) {
        const cleanDiff = getCleanlinessPenalty(a.name) - getCleanlinessPenalty(b.name);
        if (cleanDiff !== 0) return cleanDiff;
      }
      if (a.sizeBytes !== b.sizeBytes) return b.sizeBytes - a.sizeBytes;
      return getCleanlinessPenalty(a.name) - getCleanlinessPenalty(b.name);
    }
    if (strategy === 'oldest') {
      const tA = Date.parse(a.lastModified) || 0;
      const tB = Date.parse(b.lastModified) || 0;
      if (tA !== tB) return tA - tB;
      return b.sizeBytes - a.sizeBytes;
    }
    if (strategy === 'cleanest_name') {
      const pA = getCleanlinessPenalty(a.name);
      const pB = getCleanlinessPenalty(b.name);
      if (pA !== pB) return pA - pB;
      if (a.name.length !== b.name.length) return a.name.length - b.name.length;
      return b.sizeBytes - a.sizeBytes;
    }
    // deepest_path: prefer files already organized inside subfolders
    const depthA = normalizeWindowsFolder(a.folder).split('/').filter(Boolean).length;
    const depthB = normalizeWindowsFolder(b.folder).split('/').filter(Boolean).length;
    if (depthA !== depthB) return depthB - depthA;
    return b.sizeBytes - a.sizeBytes;
  });

  return sorted[0];
}

export function findDuplicateGroups(
  allFiles: WorkspaceFile[],
  options: { visualThreshold?: number; keeperStrategy?: KeeperStrategy } = {}
): DuplicateGroup[] {
  const visualThreshold = options.visualThreshold ?? 85;
  const keeperStrategy = options.keeperStrategy ?? 'highest_quality';
  const activeFiles = allFiles.filter((f) => !f.trashedAt);
  const groups: DuplicateGroup[] = [];
  const clusteredIds = new Set<string>();

  // 1. Exact SHA-256 duplicates (even with completely different filenames)
  const byHash = new Map<string, WorkspaceFile[]>();
  for (const file of activeFiles) {
    if (!file.sha256) continue;
    const list = byHash.get(file.sha256) ?? [];
    list.push(file);
    byHash.set(file.sha256, list);
  }

  for (const [hash, list] of byHash.entries()) {
    if (list.length < 2) continue;
    const keeper = chooseBestKeeper(list, keeperStrategy);
    const reclaimable = list
      .filter((f) => f.id !== keeper.id)
      .reduce((sum, f) => sum + f.sizeBytes, 0);

    groups.push({
      id: `exact-${hash.slice(0, 10)}`,
      matchType: 'exact',
      similarityPercent: 100,
      matchReason: `Mismo hash SHA-256 (${hash.slice(0, 12)}…)`,
      keeperId: keeper.id,
      fileIds: list.map((f) => f.id),
      files: list,
      reclaimableBytes: reclaimable,
    });
    list.forEach((f) => clusteredIds.add(f.id));
  }

  // 2. Visually similar images via perceptual dHash (resized, compressed, different names)
  // Match unclustered images against other unclustered images OR exact-group keepers
  const hashCandidates = activeFiles.filter((f) => f.dHash && f.category === 'Imágenes');
  const exactKeeperIds = new Set(groups.map((g) => g.keeperId));
  const visitedVisual = new Set<string>();

  for (let i = 0; i < hashCandidates.length; i++) {
    const seed = hashCandidates[i];
    if (visitedVisual.has(seed.id)) continue;
    if (clusteredIds.has(seed.id) && !exactKeeperIds.has(seed.id)) continue;

    const cluster: WorkspaceFile[] = [seed];
    let minSim = 100;

    for (let j = 0; j < hashCandidates.length; j++) {
      if (i === j) continue;
      const candidate = hashCandidates[j];
      if (visitedVisual.has(candidate.id) || clusteredIds.has(candidate.id)) continue;
      if (seed.sha256 === candidate.sha256) continue;

      const sim = computeSimilarityPercent(seed.dHash!, candidate.dHash!);
      if (sim >= visualThreshold) {
        cluster.push(candidate);
        minSim = Math.min(minSim, sim);
        visitedVisual.add(candidate.id);
        clusteredIds.add(candidate.id);
      }
    }

    if (cluster.length >= 2) {
      visitedVisual.add(seed.id);
      const keeper = chooseBestKeeper(cluster, keeperStrategy);
      const reclaimable = cluster
        .filter((f) => f.id !== keeper.id)
        .reduce((sum, f) => sum + f.sizeBytes, 0);

      groups.push({
        id: `visual-${seed.id}`,
        matchType: 'visual',
        similarityPercent: minSim,
        matchReason: `Similitud visual por hash perceptual (${minSim}%)`,
        keeperId: keeper.id,
        fileIds: cluster.map((f) => f.id),
        files: cluster,
        reclaimableBytes: reclaimable,
      });
      cluster.forEach((f) => clusteredIds.add(f.id));
    }
  }

  // 3. Similar normalized names + same category (e.g., report.pdf vs report (1).pdf)
  const byNormName = new Map<string, WorkspaceFile[]>();
  for (const file of activeFiles) {
    if (clusteredIds.has(file.id)) continue;
    const norm = normalizeFilename(file.name);
    if (!norm || norm.length < 4) continue;
    const key = `${file.category}::${norm}`;
    const list = byNormName.get(key) ?? [];
    list.push(file);
    byNormName.set(key, list);
  }

  for (const [key, list] of byNormName.entries()) {
    if (list.length < 2) continue;
    const keeper = chooseBestKeeper(list, keeperStrategy);
    const reclaimable = list
      .filter((f) => f.id !== keeper.id)
      .reduce((sum, f) => sum + f.sizeBytes, 0);

    groups.push({
      id: `name-${key.replace(/[^a-z0-9]/gi, '_')}`,
      matchType: 'name',
      similarityPercent: 82,
      matchReason: `Mismo nombre base normalizado ("${normalizeFilename(list[0].name)}")`,
      keeperId: keeper.id,
      fileIds: list.map((f) => f.id),
      files: list,
      reclaimableBytes: reclaimable,
    });
  }

  return groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
}

export function buildRuleBasedPlan(
  allFiles: WorkspaceFile[],
  strategy: Exclude<OrganizationStrategy, 'ai_smart'>
): OrganizationPlanItem[] {
  const active = allFiles.filter((f) => !f.trashedAt);
  return active.map((file) => {
    const junk = Boolean(file.isJunk) || isJunkOrTempFile(file.name, file.sizeBytes);
    const d = new Date(file.lastModified);
    const year = Number.isNaN(d.getTime()) ? 'SinFecha' : String(d.getFullYear());
    const month = Number.isNaN(d.getTime()) ? '00' : String(d.getMonth() + 1).padStart(2, '0');
    const datePrefix = Number.isNaN(d.getTime()) ? '' : `${year}-${month}-${String(d.getDate()).padStart(2, '0')}_`;

    let suggestedFolder: string = file.category;
    let reason = `Clasificado por categoría (${file.category})`;

    if (junk) {
      suggestedFolder = '_Para_Revisar/Temporales';
      reason = 'Archivo temporal o de sistema candidato a limpieza';
    } else if (strategy === 'by_date') {
      suggestedFolder = `${year}/${month}`;
      reason = `Agrupado cronológicamente por fecha (${year}/${month})`;
    } else if (strategy === 'by_extension') {
      const extUpper = (file.extension || 'sin-ext').toUpperCase();
      suggestedFolder = `${file.category}/${extUpper}`;
      reason = `Agrupado por extensión (.${extUpper.toLowerCase()})`;
    } else if (strategy === 'by_size') {
      if (file.sizeBytes >= 100 * 1024 * 1024) {
        suggestedFolder = 'Por_Tamaño/Muy_Grandes_100MB+';
        reason = 'Archivo muy grande (+100 MB)';
      } else if (file.sizeBytes >= 10 * 1024 * 1024) {
        suggestedFolder = 'Por_Tamaño/Grandes_10_100MB';
        reason = 'Archivo grande (10–100 MB)';
      } else {
        suggestedFolder = 'Por_Tamaño/Ligeros_Menos_10MB';
        reason = 'Archivo ligero (< 10 MB)';
      }
    }

    const cleanStem = normalizeFilename(file.name).replace(/\s+/g, '-') || 'archivo';
    const suggestedFilename = sanitizeWindowsFilename(
      strategy === 'by_date' && datePrefix ? `${datePrefix}${cleanStem}.${file.extension}` : `${cleanStem}.${file.extension}`,
      file.extension
    );

    return {
      id: `plan-${file.id}`,
      fileId: file.id,
      currentName: file.name,
      currentFolder: file.folder || '/',
      suggestedFilename: file.extension ? suggestedFilename : sanitizeWindowsFilename(cleanStem),
      suggestedFolder: normalizeWindowsFolder(suggestedFolder),
      reason,
      isJunkCandidate: junk,
      selected: true,
    };
  });
}

export function escapePowerShellSingleQuoted(str: string): string {
  return str.replace(/'/g, "''");
}

export function generateWindowsRegScript(appUrl: string): string {
  const safeUrl = appUrl.trim() || 'http://localhost:3000';
  return [
    'Windows Registry Editor Version 5.00',
    '',
    '; Agrega la opcion "Organizar con OrdenaIA" al menu contextual de carpetas',
    '; en el Explorador de archivos de Windows 10 y Windows 11.',
    '; Para instalar: haz doble clic en ordenaia_menu_contextual.reg y acepta.',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\OrdenaIA]',
    '@="Organizar con OrdenaIA"',
    '"Icon"="imageres.dll,-5356"',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\shell\\OrdenaIA\\command]',
    `@="cmd.exe /c start \\"\\" \\"${safeUrl}\\""`,
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\Background\\shell\\OrdenaIA]',
    '@="Abrir OrdenaIA aquí"',
    '"Icon"="imageres.dll,-5356"',
    '',
    '[HKEY_CURRENT_USER\\Software\\Classes\\Directory\\Background\\shell\\OrdenaIA\\command]',
    `@="cmd.exe /c start \\"\\" \\"${safeUrl}\\""`,
    '',
  ].join('\r\n');
}

export function generatePowerShellPlanScript(params: {
  rootPath: string;
  planItems: OrganizationPlanItem[];
  duplicateFilesToTrash: WorkspaceFile[];
  dryRun?: boolean;
}): string {
  const root = (params.rootPath || 'C:\\Users\\TuUsuario\\Descargas').replace(/\//g, '\\').replace(/\\+$/, '');
  const dryRunFlag = params.dryRun ? '$true' : '$false';

  const lines: string[] = [
    '# Script seguro generado por OrdenaIA para Windows',
    '# Mueve duplicados a la Papelera de reciclaje (nunca borra de forma permanente).',
    'Add-Type -AssemblyName Microsoft.VisualBasic',
    `$Root = '${escapePowerShellSingleQuoted(root)}'`,
    `$Simulacion = ${dryRunFlag}`,
    '$UndoLog = @()',
    '',
    'Write-Host "Iniciando OrdenaIA en: $Root (Simulación: $Simulacion)" -ForegroundColor Cyan',
    '',
    '# --- 1. Duplicados y temporales enviados a la Papelera de reciclaje ---',
  ];

  if (params.duplicateFilesToTrash.length === 0) {
    lines.push('# No hay archivos marcados para enviar a la papelera.');
  } else {
    for (const file of params.duplicateFilesToTrash) {
      const rel = file.relativePath.replace(/\//g, '\\').replace(/^\\+/, '');
      const fullPath = `${root}\\${rel}`;
      lines.push(`$target = '${escapePowerShellSingleQuoted(fullPath)}'`);
      lines.push('if (Test-Path -LiteralPath $target) {');
      lines.push('  if ($Simulacion) { Write-Host "[SIM] Papelera: $target" -ForegroundColor Yellow }');
      lines.push('  else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($target, "OnlyErrorDialogs", "SendToRecycleBin"); Write-Host "Enviado a papelera: $target" -ForegroundColor Green }');
      lines.push('}');
    }
  }

  lines.push('');
  lines.push('# --- 2. Organización y renombrado inteligente ---');

  const trashedIdSet = new Set(params.duplicateFilesToTrash.map((f) => f.id));
  const usedDestinations = new Set<string>();
  const selectedMoves = params.planItems.filter(
    (item) => item.selected && !item.isJunkCandidate && !trashedIdSet.has(item.fileId)
  );
  if (selectedMoves.length === 0) {
    lines.push('# No hay movimientos seleccionados en el plan actual.');
  } else {
    for (const item of selectedMoves) {
      const srcRel = [
        item.currentFolder && item.currentFolder !== '/' ? item.currentFolder : '',
        item.currentName,
      ]
        .filter(Boolean)
        .join('\\')
        .replace(/\//g, '\\');
      const dstDir = item.suggestedFolder.replace(/\//g, '\\');
      let dstFile = item.suggestedFilename;

      // Avoid overwriting colliding filenames inside the same destination folder
      let candidateKey = `${dstDir}\\${dstFile}`.toLowerCase();
      let counter = 2;
      while (usedDestinations.has(candidateKey)) {
        const ext = getExtension(item.suggestedFilename);
        const stem = ext
          ? item.suggestedFilename.slice(0, -(ext.length + 1))
          : item.suggestedFilename;
        dstFile = ext ? `${stem}-${counter}.${ext}` : `${stem}-${counter}`;
        candidateKey = `${dstDir}\\${dstFile}`.toLowerCase();
        counter++;
      }
      usedDestinations.add(candidateKey);

      lines.push(`$src = '${escapePowerShellSingleQuoted(`${root}\\${srcRel}`)}'`);
      lines.push(`$dstDir = '${escapePowerShellSingleQuoted(`${root}\\${dstDir}`)}'`);
      lines.push(`$dst = Join-Path $dstDir '${escapePowerShellSingleQuoted(dstFile)}'`);
      lines.push('if ((Test-Path -LiteralPath $src) -and ($src -ne $dst)) {');
      lines.push('  if ($Simulacion) { Write-Host "[SIM] Mover: $src -> $dst" -ForegroundColor Cyan }');
      lines.push('  else {');
      lines.push('    New-Item -ItemType Directory -Force -Path $dstDir | Out-Null');
      lines.push('    Move-Item -LiteralPath $src -Destination $dst -Force');
      lines.push('    $UndoLog += [PSCustomObject]@{ Origen = $dst; Destino = $src }');
      lines.push('    Write-Host "Movido: $dst" -ForegroundColor Green');
      lines.push('  }');
      lines.push('}');
    }
  }

  lines.push('');
  lines.push('if (-not $Simulacion -and $UndoLog.Count -gt 0) {');
  lines.push('  $UndoPath = Join-Path $Root "ordenaia_registro_deshacer.json"');
  lines.push('  $UndoLog | ConvertTo-Json -Depth 3 | Set-Content -Path $UndoPath -Encoding UTF8');
  lines.push('  Write-Host "Registro para deshacer guardado en: $UndoPath" -ForegroundColor Cyan');
  lines.push('}');
  lines.push('Write-Host "Proceso finalizado." -ForegroundColor Green');

  return lines.join('\r\n');
}

export function generatePowerShellUndoScript(rootPath: string): string {
  const root = (rootPath || 'C:\\Users\\TuUsuario\\Descargas').replace(/\//g, '\\').replace(/\\+$/, '');
  return [
    '# Script para deshacer la última organización aplicada por OrdenaIA',
    `$Root = '${escapePowerShellSingleQuoted(root)}'`,
    '$UndoPath = Join-Path $Root "ordenaia_registro_deshacer.json"',
    'if (-not (Test-Path -LiteralPath $UndoPath)) {',
    '  Write-Host "No se encontró el archivo ordenaia_registro_deshacer.json en $Root" -ForegroundColor Red',
    '  exit 1',
    '}',
    '$Entries = Get-Content -Path $UndoPath -Raw | ConvertFrom-Json',
    'foreach ($entry in $Entries) {',
    '  if (Test-Path -LiteralPath $entry.Origen) {',
    '    $parent = Split-Path -Path $entry.Destino -Parent',
    '    New-Item -ItemType Directory -Force -Path $parent | Out-Null',
    '    Move-Item -LiteralPath $entry.Origen -Destination $entry.Destino -Force',
    '    Write-Host "Restaurado: $($entry.Destino)" -ForegroundColor Green',
    '  }',
    '}',
    'Write-Host "Reversión completada." -ForegroundColor Cyan',
  ].join('\r\n');
}

export function exportPlanAsCsv(items: OrganizationPlanItem[]): string {
  const header = ['Archivo actual', 'Carpeta actual', 'Nombre sugerido', 'Carpeta destino', 'Motivo', 'Candidato basura'];
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const rows = items.map((item) =>
    [
      escapeCsv(item.currentName),
      escapeCsv(item.currentFolder),
      escapeCsv(item.suggestedFilename),
      escapeCsv(item.suggestedFolder),
      escapeCsv(item.reason),
      item.isJunkCandidate ? 'Sí' : 'No',
    ].join(',')
  );
  return [header.join(','), ...rows].join('\r\n');
}

export function isCrypticFilename(filename: string): boolean {
  const ext = getExtension(filename);
  const stem = (ext ? filename.slice(0, -(ext.length + 1)) : filename).toLowerCase();
  if (/^(img|dsc|pxl|dcim|vid|mov|clip|track|audio|doc|scan|file|sin[_\s-]?titulo|untitled|photo|foto|video)[_\s-]?\d*/i.test(stem)) {
    return true;
  }
  if (/_wa\d+/i.test(stem) || /\bunknown\b/i.test(stem) || /\bcopia\b|\bcopy\b/i.test(stem)) {
    return true;
  }
  if (/^[a-f0-9_-]{8,}$/i.test(stem)) {
    return true;
  }
  return false;
}

export interface StorageSlice {
  category: FileCategory;
  bytes: number;
  count: number;
  percent: number;
}

export function computeStorageBreakdown(files: WorkspaceFile[]): StorageSlice[] {
  const active = files.filter((f) => !f.trashedAt);
  const totalBytes = active.reduce((s, f) => s + f.sizeBytes, 0);
  const map = new Map<FileCategory, { bytes: number; count: number }>();

  for (const f of active) {
    const entry = map.get(f.category) ?? { bytes: 0, count: 0 };
    entry.bytes += f.sizeBytes;
    entry.count += 1;
    map.set(f.category, entry);
  }

  return Array.from(map.entries())
    .map(([category, info]) => ({
      category,
      bytes: info.bytes,
      count: info.count,
      percent: totalBytes > 0 ? Math.round((info.bytes / totalBytes) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.bytes - a.bytes);
}

export function buildFolderTree(files: WorkspaceFile[]): FolderTreeNode[] {
  const active = files.filter((f) => !f.trashedAt);
  const nodeMap = new Map<string, FolderTreeNode>();
  const roots: FolderTreeNode[] = [];

  const getOrCreate = (folderPath: string): FolderTreeNode => {
    const existing = nodeMap.get(folderPath);
    if (existing) return existing;
    const parts = folderPath.split('/');
    const node: FolderTreeNode = {
      path: folderPath,
      name: parts[parts.length - 1],
      count: 0,
      totalBytes: 0,
      children: [],
    };
    nodeMap.set(folderPath, node);
    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parent = getOrCreate(parts.slice(0, -1).join('/'));
      parent.children.push(node);
    }
    return node;
  };

  for (const f of active) {
    const clean = normalizeWindowsFolder(f.folder);
    if (!clean) continue;
    const parts = clean.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join('/');
      const node = getOrCreate(p);
      node.count += 1;
      node.totalBytes += f.sizeBytes;
    }
  }

  const sortNodes = (list: FolderTreeNode[]) => {
    list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    for (const n of list) sortNodes(n.children);
  };
  sortNodes(roots);
  return roots;
}

export function evaluateAutoRules(
  files: WorkspaceFile[],
  rules: AutoRule[]
): Array<{ file: WorkspaceFile; rule: AutoRule; targetFolder: string }> {
  const active = files.filter((f) => !f.trashedAt);
  const enabledRules = rules.filter((r) => r.enabled);
  const actions: Array<{ file: WorkspaceFile; rule: AutoRule; targetFolder: string }> = [];

  for (const file of active) {
    for (const rule of enabledRules) {
      let matched = false;
      const pattern = rule.pattern.trim().toLowerCase();

      if (rule.matchType === 'junk') {
        matched = Boolean(file.isJunk) || isJunkOrTempFile(file.name, file.sizeBytes);
      } else if (rule.matchType === 'extension' && pattern) {
        const exts = pattern
          .split(',')
          .map((e) => e.trim().replace(/^\./, '').toLowerCase())
          .filter(Boolean);
        matched = exts.includes(file.extension.toLowerCase());
      } else if (rule.matchType === 'category' && pattern) {
        matched = file.category.toLowerCase() === pattern;
      } else if (rule.matchType === 'name_contains' && pattern) {
        matched = file.name.toLowerCase().includes(pattern);
      } else if (rule.matchType === 'min_size_mb') {
        const mb = Number(pattern);
        matched = Number.isFinite(mb) && mb > 0 && file.sizeBytes >= mb * 1024 * 1024;
      }

      if (matched) {
        const d = new Date(file.lastModified);
        const year = Number.isNaN(d.getTime()) ? 'SinFecha' : String(d.getFullYear());
        const month = Number.isNaN(d.getTime()) ? '00' : String(d.getMonth() + 1).padStart(2, '0');
        const resolvedFolder = normalizeWindowsFolder(
          rule.targetFolder
            .replace(/\{AAAA\}|\{YYYY\}/gi, year)
            .replace(/\{MM\}/gi, month)
            .replace(/\{CATEGORIA\}/gi, file.category)
        );
        if (rule.action === 'quarantine' || resolvedFolder !== normalizeWindowsFolder(file.folder)) {
          actions.push({ file, rule, targetFolder: resolvedFolder });
        }
        break;
      }
    }
  }

  return actions;
}

const VIDEO_FORMAT_RANK: Record<string, number> = {
  mkv: 100,
  mp4: 92,
  mov: 90,
  m4v: 88,
  webm: 82,
  ts: 78,
  avi: 68,
  wmv: 58,
  flv: 45,
  '3gp': 30,
};

const AUDIO_FORMAT_RANK: Record<string, number> = {
  flac: 100,
  wav: 98,
  alac: 96,
  m4a: 82,
  aac: 80,
  ogg: 78,
  mp3: 72,
  wma: 50,
};

const IMAGE_FORMAT_RANK: Record<string, number> = {
  raw: 100,
  cr2: 100,
  png: 98,
  tif: 97,
  tiff: 97,
  webp: 90,
  heic: 88,
  jpg: 85,
  jpeg: 85,
  bmp: 70,
  gif: 50,
};

const DOC_FORMAT_RANK: Record<string, number> = {
  pdf: 92,
  docx: 90,
  xlsx: 90,
  pptx: 90,
  odt: 86,
  doc: 75,
  rtf: 70,
  txt: 60,
};

export const SIDECAR_EXTENSIONS = new Set(['srt', 'ass', 'sub', 'vtt', 'idx', 'nfo']);

export function isSidecarFile(filename: string): boolean {
  return SIDECAR_EXTENSIONS.has(getExtension(filename));
}

export const DEFAULT_QUALITY_PROFILES: QualityProfile[] = [
  {
    id: 'max_quality',
    name: 'Calidad máxima (Archivo)',
    description: 'Prioriza MKV, FLAC, PNG y la mayor resolución disponible.',
    videoFormatOrder: ['mkv', 'mp4', 'mov', 'm4v', 'webm', 'ts', 'avi', 'wmv', 'flv', '3gp'],
    audioFormatOrder: ['flac', 'wav', 'alac', 'm4a', 'aac', 'ogg', 'mp3', 'wma'],
    imageFormatOrder: ['raw', 'cr2', 'png', 'tif', 'tiff', 'webp', 'heic', 'jpg', 'jpeg', 'bmp', 'gif'],
    preferSpanishOrSubs: false,
    preferResolution: true,
    isBuiltin: true,
  },
  {
    id: 'tv_mp4',
    name: 'Compatibilidad TV / Windows (MP4)',
    description: 'Prioriza MP4 sobre MKV para máxima compatibilidad en Smart TV y Windows.',
    videoFormatOrder: ['mp4', 'mkv', 'm4v', 'mov', 'webm', 'ts', 'avi', 'wmv', 'flv', '3gp'],
    audioFormatOrder: ['m4a', 'mp3', 'aac', 'flac', 'wav', 'ogg', 'wma'],
    imageFormatOrder: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'tif', 'tiff', 'bmp', 'gif'],
    preferSpanishOrSubs: false,
    preferResolution: true,
    isBuiltin: true,
  },
  {
    id: 'spanish_subs',
    name: 'Español / Subtitulado primero',
    description: 'Da prioridad a copias en español, dobladas o con subtítulos vinculados.',
    videoFormatOrder: ['mkv', 'mp4', 'mov', 'm4v', 'webm', 'ts', 'avi', 'wmv', 'flv', '3gp'],
    audioFormatOrder: ['flac', 'wav', 'alac', 'm4a', 'aac', 'ogg', 'mp3', 'wma'],
    imageFormatOrder: ['raw', 'cr2', 'png', 'tif', 'tiff', 'webp', 'heic', 'jpg', 'jpeg', 'bmp', 'gif'],
    preferSpanishOrSubs: true,
    preferResolution: true,
    isBuiltin: true,
  },
];

function rankFromOrder(ext: string, order: string[]): number | null {
  const idx = order.indexOf(ext);
  if (idx < 0) return null;
  const maxScore = 100;
  const step = Math.max(4, Math.floor(60 / Math.max(order.length, 1)));
  return Math.max(25, maxScore - idx * step);
}

export function getFormatQualityRank(
  extension: string,
  category: FileCategory,
  profile?: QualityProfile
): number {
  const ext = extension.toLowerCase().replace(/^\./, '');
  if (profile) {
    if (category === 'Videos') {
      const custom = rankFromOrder(ext, profile.videoFormatOrder);
      if (custom !== null) return custom;
    } else if (category === 'Audio') {
      const custom = rankFromOrder(ext, profile.audioFormatOrder);
      if (custom !== null) return custom;
    } else if (category === 'Imágenes') {
      const custom = rankFromOrder(ext, profile.imageFormatOrder);
      if (custom !== null) return custom;
    }
  }
  if (category === 'Videos') return VIDEO_FORMAT_RANK[ext] ?? 50;
  if (category === 'Audio') return AUDIO_FORMAT_RANK[ext] ?? 50;
  if (category === 'Imágenes') return IMAGE_FORMAT_RANK[ext] ?? 50;
  if (category === 'Documentos') return DOC_FORMAT_RANK[ext] ?? 50;
  return 50;
}

export function detectSpanishOrSubtitled(file: WorkspaceFile, hasLinkedSubtitle = false): boolean {
  if (hasLinkedSubtitle) return true;
  const hay = `${file.name} ${file.note || ''} ${file.textSnippet || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /\b(esp|espanol|spanish|latino|lat|castellano|sub|subs|subtitulado|subtitled|doblada|doblado|dual|es[-_ ]?la|es[-_ ]?es)\b/.test(
    hay
  );
}

/**
 * Computes a deterministic cross-format quality score so OrdenaIA always keeps
 * the best version respecting the active QualityProfile (e.g. MKV vs MP4, Spanish/subs bonus).
 */
export function computeQualityScore(
  file: WorkspaceFile,
  profile?: QualityProfile,
  hasLinkedSubtitle = false
): number {
  const formatRank = getFormatQualityRank(file.extension, file.category, profile);
  const pixelArea = (file.width ?? 0) * (file.height ?? 0);
  const resolutionScore =
    profile && !profile.preferResolution
      ? pixelArea > 0
        ? Math.min(80, pixelArea / 100_000)
        : 0
      : pixelArea > 0
        ? Math.min(1000, pixelArea / 10_000)
        : 0;
  const preferFormatWeight = profile && !profile.preferResolution ? 4.2 : 1.4;
  // For TV/MP4 profile give MP4 a decisive edge when resolution is equal or comparable
  const formatScore =
    profile?.id === 'tv_mp4' && file.category === 'Videos' && file.extension.toLowerCase() === 'mp4'
      ? formatRank * 2.2
      : formatRank * preferFormatWeight;
  const sizeMb = file.sizeBytes / (1024 * 1024);
  const sizeScore = Math.min(60, Math.log10(sizeMb + 1) * 18);
  const cleanlinessBonus = Math.max(0, 6 - getCleanlinessPenalty(file.name));
  const langSubBonus =
    profile?.preferSpanishOrSubs && detectSpanishOrSubtitled(file, hasLinkedSubtitle) ? 260 : 0;
  // Subtle tiebreaker even without spanish_subs profile if linked subtitle exists
  const subtleSubBonus = !profile?.preferSpanishOrSubs && hasLinkedSubtitle ? 10 : 0;

  if (file.category === 'Audio') {
    return Math.round((formatRank * 3 + sizeScore + cleanlinessBonus + langSubBonus) * 10) / 10;
  }

  if (file.category === 'Videos' || file.category === 'Imágenes') {
    return (
      Math.round(
        (resolutionScore + formatScore + sizeScore + cleanlinessBonus + langSubBonus + subtleSubBonus) * 10
      ) / 10
    );
  }

  return Math.round((formatScore + sizeScore + cleanlinessBonus * 4 + langSubBonus) * 10) / 10;
}

export function selectBestQualityFile(
  files: WorkspaceFile[],
  profile?: QualityProfile,
  sidecarIdsByVideoId?: Map<string, string[]>
): WorkspaceFile {
  const sorted = [...files].sort((a, b) => {
    const aSub = Boolean(sidecarIdsByVideoId?.get(a.id)?.length);
    const bSub = Boolean(sidecarIdsByVideoId?.get(b.id)?.length);
    return computeQualityScore(b, profile, bSub) - computeQualityScore(a, profile, aSub);
  });
  return sorted[0];
}

export function describeQualityWinner(
  winner: WorkspaceFile,
  others: WorkspaceFile[],
  profile?: QualityProfile,
  hasLinkedSubtitle = false
): string {
  const parts: string[] = [];
  if (winner.extension) parts.push(`.${winner.extension.toUpperCase()}`);
  if (winner.width && winner.height) parts.push(`${winner.width}×${winner.height}`);
  parts.push(formatBytes(winner.sizeBytes));

  if (others.length === 0) {
    return `Archivo único (${parts.join(' · ')})`;
  }

  if (profile?.preferSpanishOrSubs && detectSpanishOrSubtitled(winner, hasLinkedSubtitle)) {
    return `Español / Subtitulado (${parts.join(' · ')})`;
  }

  const maxOtherArea = Math.max(...others.map((o) => (o.width ?? 0) * (o.height ?? 0)));
  const winArea = (winner.width ?? 0) * (winner.height ?? 0);
  const maxOtherRank = Math.max(
    ...others.map((o) => getFormatQualityRank(o.extension, o.category, profile))
  );
  const winRank = getFormatQualityRank(winner.extension, winner.category, profile);

  if (profile?.id === 'tv_mp4' && winRank > maxOtherRank) {
    return `Prioridad TV / MP4 (${parts.join(' · ')})`;
  }
  if (winArea > maxOtherArea && maxOtherArea > 0) {
    return `Mayor resolución y calidad (${parts.join(' · ')})`;
  }
  if (winRank > maxOtherRank) {
    return `Mejor formato de archivo (${parts.join(' · ')})`;
  }
  return `Mejor calidad global (${parts.join(' · ')})`;
}

export interface ParsedEpisodeInfo {
  season: number | null;
  episode: number | null;
  seriesHint: string;
}

function stripDiacriticsLower(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ç/g, 'c')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u');
}

export function parseEpisodeInfo(filename: string): ParsedEpisodeInfo {
  const ext = getExtension(filename);
  const rawStem = ext ? filename.slice(0, -(ext.length + 1)) : filename;
  const cleaned = stripDiacriticsLower(rawStem).replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();

  let season: number | null = null;
  let episode: number | null = null;
  let seriesHint = cleaned;

  // S01E02 or 1x02
  const sxe = cleaned.match(/\bs(\d{1,2})\s*e(\d{1,3})\b|\b(\d{1,2})x(\d{1,3})\b/);
  if (sxe) {
    season = Number(sxe[1] ?? sxe[3]);
    episode = Number(sxe[2] ?? sxe[4]);
    seriesHint = cleaned.slice(0, sxe.index).trim();
    return { season, episode, seriesHint };
  }

  // Optional explicit season token
  const seasonMatch = cleaned.match(/\b(?:temporada|season|temp|sezon|t)\s*(\d{1,2})\b/);
  if (seasonMatch) {
    season = Number(seasonMatch[1]);
  }

  // Episode markers in ES/EN/TR
  const epMatch = cleaned.match(
    /\b(?:capitulo|cap|episodio|episode|bolum|part|parte|ep|e)\s*0*(\d{1,3})\b/
  );
  if (epMatch) {
    episode = Number(epMatch[1]);
    seriesHint = cleaned
      .slice(0, epMatch.index)
      .replace(/\b(?:temporada|season|temp|sezon|t)\s*\d{1,2}\b/g, '')
      .trim();
  }

  return { season, episode, seriesHint };
}

export function findSidecarFiles(videoFile: WorkspaceFile, allFiles: WorkspaceFile[]): WorkspaceFile[] {
  if (videoFile.category !== 'Videos') return [];
  const videoFolder = normalizeWindowsFolder(videoFile.folder);
  const videoExt = getExtension(videoFile.name);
  const videoStem = (videoExt ? videoFile.name.slice(0, -(videoExt.length + 1)) : videoFile.name)
    .toLowerCase()
    .trim();
  const videoEp = parseEpisodeInfo(videoFile.name);

  return allFiles.filter((candidate) => {
    if (candidate.id === videoFile.id || candidate.trashedAt) return false;
    if (!isSidecarFile(candidate.name)) return false;
    if (normalizeWindowsFolder(candidate.folder) !== videoFolder) return false;

    const cExt = getExtension(candidate.name);
    const cStem = (cExt ? candidate.name.slice(0, -(cExt.length + 1)) : candidate.name)
      .toLowerCase()
      .trim();

    if (cStem === videoStem || cStem.startsWith(`${videoStem}.`) || cStem.startsWith(`${videoStem}_`)) {
      return true;
    }

    if (videoEp.episode !== null) {
      const cEp = parseEpisodeInfo(candidate.name);
      if (
        cEp.episode === videoEp.episode &&
        (cEp.season === null || videoEp.season === null || cEp.season === videoEp.season)
      ) {
        return true;
      }
    }
    return false;
  });
}

interface CrossLanguageAliasEntry {
  spanish: string;
  original: string;
  mediaType: string;
  aliases: string[];
}

const CROSS_LANGUAGE_ALIASES: CrossLanguageAliasEntry[] = [
  {
    spanish: 'Lejos de mi',
    original: 'Uzak Sehir',
    mediaType: 'Novela / Serie',
    aliases: ['lejos de mi', 'uzak sehir', 'far away city', 'ciudad lejana'],
  },
  {
    spanish: 'Secretos de familia',
    original: 'Yargi',
    mediaType: 'Novela / Serie',
    aliases: ['secretos de familia', 'yargi', 'family secrets'],
  },
  {
    spanish: 'Tierra amarga',
    original: 'Bir Zamanlar Cukurova',
    mediaType: 'Novela / Serie',
    aliases: ['tierra amarga', 'bir zamanlar cukurova', 'bitter lands'],
  },
  {
    spanish: 'Infiel',
    original: 'Sadakatsiz',
    mediaType: 'Novela / Serie',
    aliases: ['infiel', 'sadakatsiz', 'traicionada', 'a woman scorned'],
  },
  {
    spanish: 'Mi hogar mi destino',
    original: 'Dogdugun Ev Kaderindir',
    mediaType: 'Novela / Serie',
    aliases: ['mi hogar mi destino', 'dogdugun ev kaderindir'],
  },
  {
    spanish: 'Pecado original',
    original: 'Yasak Elma',
    mediaType: 'Novela / Serie',
    aliases: ['pecado original', 'yasak elma', 'fruto prohibido'],
  },
  {
    spanish: 'Amor eterno',
    original: 'Kara Sevda',
    mediaType: 'Novela / Serie',
    aliases: ['amor eterno', 'kara sevda', 'endless love'],
  },
  {
    spanish: 'Hermanos',
    original: 'Kardeslerim',
    mediaType: 'Novela / Serie',
    aliases: ['hermanos', 'kardeslerim', 'for my family', 'todo por mi familia'],
  },
  {
    spanish: 'El Sultan',
    original: 'Muhtesem Yuzyil',
    mediaType: 'Novela / Serie',
    aliases: ['el sultan', 'muhtesem yuzyil', 'magnificent century'],
  },
  {
    spanish: 'Fatmagul',
    original: 'Fatmagulun Sucu Ne',
    mediaType: 'Novela / Serie',
    aliases: ['que culpa tiene fatmagul', 'fatmagul', 'fatmagulun sucu ne'],
  },
  {
    spanish: 'Inocentes',
    original: 'Masumlar Apartmani',
    mediaType: 'Novela / Serie',
    aliases: ['inocentes', 'masumlar apartmani', 'almas heridas'],
  },
  {
    spanish: 'Doctor Milagro',
    original: 'Mucize Doktor',
    mediaType: 'Novela / Serie',
    aliases: ['doctor milagro', 'mucize doktor', 'milagro en la celda'],
  },
];

function matchAliasEntry(text: string): CrossLanguageAliasEntry | null {
  const norm = stripDiacriticsLower(text).replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return null;
  for (const entry of CROSS_LANGUAGE_ALIASES) {
    if (entry.aliases.some((alias) => norm === alias || norm.includes(alias))) {
      return entry;
    }
  }
  return null;
}

function resolveCanonicalFolderTitle(
  entry: CrossLanguageAliasEntry,
  namingPreference: CanonicalNamingPreference
): string {
  if (namingPreference === 'original') return entry.original;
  if (namingPreference === 'both') return `${entry.spanish} (${entry.original})`;
  return entry.spanish;
}

function getParentFolder(folderPath: string): string {
  const clean = normalizeWindowsFolder(folderPath);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx) : '';
}

function getFolderLeaf(folderPath: string): string {
  const clean = normalizeWindowsFolder(folderPath);
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function buildLocalConsolidationPlan(
  allFiles: WorkspaceFile[],
  options: {
    namingPreference: CanonicalNamingPreference;
    groupBySeason: boolean;
    qualityProfile: QualityProfile;
  }
): { summary: string; groups: ConsolidationGroup[] } {
  const active = allFiles.filter((f) => !f.trashedAt);
  const mediaFiles = active.filter((f) => f.category === 'Videos' || f.category === 'Audio');
  const claimedIds = new Set<string>();
  const groups: ConsolidationGroup[] = [];

  // Map every alias cluster -> files
  const aliasBuckets = new Map<string, { entry: CrossLanguageAliasEntry; files: WorkspaceFile[] }>();
  for (const file of mediaFiles) {
    const leaf = getFolderLeaf(file.folder);
    const matched =
      matchAliasEntry(leaf) || matchAliasEntry(file.name) || matchAliasEntry(file.note || '');
    if (matched) {
      const key = matched.original.toLowerCase();
      const bucket = aliasBuckets.get(key) ?? { entry: matched, files: [] };
      bucket.files.push(file);
      aliasBuckets.set(key, bucket);
    }
  }

  for (const [key, { entry, files: bucketFiles }] of aliasBuckets.entries()) {
    const folders = Array.from(new Set(bucketFiles.map((f) => normalizeWindowsFolder(f.folder))));
    if (bucketFiles.length < 2) continue;

    // Pick common parent folder if sibling folders share one (e.g. "Novelas Turcas")
    const parents = Array.from(new Set(folders.map((fd) => getParentFolder(fd)).filter(Boolean)));
    const parentPrefix = parents.length === 1 ? parents[0] : '';
    const canonicalTitle = resolveCanonicalFolderTitle(entry, options.namingPreference);
    const targetFolder = normalizeWindowsFolder(
      parentPrefix ? `${parentPrefix}/${canonicalTitle}` : canonicalTitle
    );

    const sidecarByVideo = new Map<string, string[]>();
    for (const vf of bucketFiles) {
      sidecarByVideo.set(
        vf.id,
        findSidecarFiles(vf, active).map((s) => s.id)
      );
    }

    // Group bucket files into episode/item clusters
    const epBuckets = new Map<string, { season: number | null; episode: number | null; files: WorkspaceFile[] }>();
    for (const f of bucketFiles) {
      const parsed = parseEpisodeInfo(f.name);
      const epKey =
        parsed.episode !== null
          ? `s${parsed.season ?? 'x'}-e${String(parsed.episode).padStart(2, '0')}`
          : `name-${normalizeFilename(f.name) || f.id}`;
      const existing = epBuckets.get(epKey);
      if (existing) {
        existing.files.push(f);
        if (existing.season === null && parsed.season !== null) existing.season = parsed.season;
      } else {
        epBuckets.set(epKey, { season: parsed.season, episode: parsed.episode, files: [f] });
      }
      claimedIds.add(f.id);
    }

    // Also merge unnumbered clusters that have virtually identical duration (within 15s) and same category
    const sortedBuckets = Array.from(epBuckets.values()).sort((a, b) => {
      if (a.episode !== null && b.episode !== null) return a.episode - b.episode;
      if (a.episode !== null) return -1;
      if (b.episode !== null) return 1;
      return a.files[0].name.localeCompare(b.files[0].name, 'es');
    });

    const items: ConsolidationItem[] = sortedBuckets.map((bucket) => {
      const keeper = selectBestQualityFile(bucket.files, options.qualityProfile, sidecarByVideo);
      const duplicateIds = bucket.files.filter((c) => c.id !== keeper.id).map((c) => c.id);
      const sidecarSet = new Set<string>();
      for (const vf of bucket.files) {
        for (const sid of sidecarByVideo.get(vf.id) ?? []) {
          sidecarSet.add(sid);
        }
      }

      const seasonNum = bucket.season ?? (bucket.episode !== null ? 1 : null);
      const targetSubfolder =
        options.groupBySeason && seasonNum !== null
          ? `Temporada ${String(seasonNum).padStart(2, '0')}`
          : undefined;

      const label =
        bucket.episode !== null
          ? `Capítulo ${String(bucket.episode).padStart(2, '0')}`
          : keeper.name;

      const reason =
        duplicateIds.length > 0
          ? `Mismo episodio en distintos idiomas/formatos · se conserva nombre original`
          : `Episodio único unificado · se conserva nombre original`;

      return {
        itemLabel: label,
        targetFilename: keeper.name,
        targetSubfolder,
        keeperId: keeper.id,
        duplicateIds,
        sidecarFileIds: Array.from(sidecarSet),
        season: seasonNum,
        episode: bucket.episode,
        reason,
        fileIds: bucket.files.map((c) => c.id),
      };
    });

    const detectedAliases = Array.from(
      new Set(folders.map((fd) => getFolderLeaf(fd)).filter(Boolean))
    );

    groups.push({
      id: `local-${key.replace(/[^a-z0-9]/gi, '_')}`,
      canonicalTitle,
      detectedAliases,
      sourceFolders: folders,
      targetFolder,
      mediaType: entry.mediaType,
      confidence: 'Alta (Motor local)',
      engine: 'local',
      explanation: `Coincidencia instantánea de títulos equivalentes (${detectedAliases.join(' ↔ ')}) sin consumir cuota de IA.`,
      items,
    });
  }

  // Fallback heuristic: sibling folders under the same parent that share >= 2 video files with matching duration (±20s) and episode numbers
  const remainingVideos = mediaFiles.filter((f) => f.category === 'Videos' && !claimedIds.has(f.id));
  const byParent = new Map<string, WorkspaceFile[]>();
  for (const vf of remainingVideos) {
    const parent = getParentFolder(vf.folder);
    if (!parent) continue;
    const list = byParent.get(parent) ?? [];
    list.push(vf);
    byParent.set(parent, list);
  }

  for (const [parent, parentVideos] of byParent.entries()) {
    const folderSet = Array.from(new Set(parentVideos.map((v) => normalizeWindowsFolder(v.folder))));
    if (folderSet.length < 2) continue;

    // Group by episode number + similar duration (<= 30s)
    const pairs = new Map<string, WorkspaceFile[]>();
    for (const v of parentVideos) {
      const ep = parseEpisodeInfo(v.name);
      if (ep.episode === null) continue;
      const k = `ep-${ep.season ?? 1}-${ep.episode}`;
      const list = pairs.get(k) ?? [];
      list.push(v);
      pairs.set(k, list);
    }

    const matchedCrossFolder = Array.from(pairs.values()).filter((list) => {
      const distinctFolders = new Set(list.map((x) => normalizeWindowsFolder(x.folder)));
      if (distinctFolders.size < 2) return false;
      const durs = list.map((x) => x.durationSec ?? 0).filter((d) => d > 0);
      if (durs.length >= 2) {
        return Math.max(...durs) - Math.min(...durs) <= 60;
      }
      return true;
    });

    if (matchedCrossFolder.length >= 1) {
      const involvedFolders = Array.from(
        new Set(matchedCrossFolder.flat().map((v) => normalizeWindowsFolder(v.folder)))
      );
      const collectionVideos = parentVideos.filter((v) =>
        involvedFolders.includes(normalizeWindowsFolder(v.folder))
      );
      const canonicalLeaf = getFolderLeaf(involvedFolders[0]);
      const targetFolder = normalizeWindowsFolder(`${parent}/${canonicalLeaf}`);
      const sidecarByVideo = new Map<string, string[]>();
      for (const vf of collectionVideos) {
        sidecarByVideo.set(
          vf.id,
          findSidecarFiles(vf, active).map((s) => s.id)
        );
      }

      const epMap = new Map<string, WorkspaceFile[]>();
      for (const vf of collectionVideos) {
        const ep = parseEpisodeInfo(vf.name);
        const k = ep.episode !== null ? `ep-${ep.season ?? 1}-${ep.episode}` : `file-${vf.id}`;
        const list = epMap.get(k) ?? [];
        list.push(vf);
        epMap.set(k, list);
      }

      const items: ConsolidationItem[] = Array.from(epMap.values()).map((bucket) => {
        const keeper = selectBestQualityFile(bucket, options.qualityProfile, sidecarByVideo);
        const ep = parseEpisodeInfo(keeper.name);
        const seasonNum = ep.season ?? (ep.episode !== null ? 1 : null);
        const sidecarSet = new Set<string>();
        for (const vf of bucket) {
          for (const sid of sidecarByVideo.get(vf.id) ?? []) sidecarSet.add(sid);
        }
        return {
          itemLabel: ep.episode !== null ? `Capítulo ${String(ep.episode).padStart(2, '0')}` : keeper.name,
          targetFilename: keeper.name,
          targetSubfolder:
            options.groupBySeason && seasonNum !== null
              ? `Temporada ${String(seasonNum).padStart(2, '0')}`
              : undefined,
          keeperId: keeper.id,
          duplicateIds: bucket.filter((c) => c.id !== keeper.id).map((c) => c.id),
          sidecarFileIds: Array.from(sidecarSet),
          season: seasonNum,
          episode: ep.episode,
          reason: 'Episodio equivalente por numeración y duración · se conserva nombre original',
          fileIds: bucket.map((c) => c.id),
        };
      });

      groups.push({
        id: `local-dur-${parent.replace(/[^a-z0-9]/gi, '_')}`,
        canonicalTitle: canonicalLeaf,
        detectedAliases: involvedFolders.map((fd) => getFolderLeaf(fd)),
        sourceFolders: involvedFolders,
        targetFolder,
        mediaType: 'Serie / Colección',
        confidence: 'Alta (Duración y episodio)',
        engine: 'local',
        explanation: 'Carpetas hermanas con episodios y duraciones coincidentes.',
        items,
      });
    }
  }

  const totalDupes = groups.reduce(
    (sum, g) => sum + g.items.reduce((s, i) => s + i.duplicateIds.length, 0),
    0
  );
  const totalSubs = groups.reduce(
    (sum, g) => sum + g.items.reduce((s, i) => s + (i.sidecarFileIds?.length ?? 0), 0),
    0
  );

  const summary =
    groups.length > 0
      ? `Motor local instantáneo: ${groups.length} colección${groups.length === 1 ? '' : 'es'} detectada${groups.length === 1 ? '' : 's'} (${totalDupes} copia${totalDupes === 1 ? '' : 's'} inferior${totalDupes === 1 ? '' : 'es'} a cuarentena${totalSubs > 0 ? `, ${totalSubs} subtítulo${totalSubs === 1 ? '' : 's'} vinculado${totalSubs === 1 ? '' : 's'}` : ''}).`
      : 'Motor local instantáneo: no se encontraron colecciones equivalentes obvias. Puedes probar con el motor híbrido (Local + IA).';

  return { summary, groups };
}

/**
 * Returns relative folder paths (sorted deepest-first) that would become empty
 * after applying the given moves and quarantines.
 */
export function findEmptyFoldersAfterMoves(
  files: WorkspaceFile[],
  plannedMoves: Array<{ fileId: string; targetFolder: string }>,
  quarantinedIds: string[]
): string[] {
  const moveMap = new Map(plannedMoves.map((m) => [m.fileId, normalizeWindowsFolder(m.targetFolder)]));
  const quarantineSet = new Set(quarantinedIds);

  const knownFolders = new Set<string>();
  const occupiedFolders = new Set<string>();

  const registerAncestors = (set: Set<string>, folder: string) => {
    const clean = normalizeWindowsFolder(folder);
    if (!clean) return;
    const parts = clean.split('/');
    for (let i = 1; i <= parts.length; i++) {
      set.add(parts.slice(0, i).join('/'));
    }
  };

  for (const f of files) {
    if (f.trashedAt) continue;
    const oldFolder = normalizeWindowsFolder(f.folder);
    if (oldFolder) registerAncestors(knownFolders, oldFolder);
    if (quarantineSet.has(f.id)) continue;
    const nextFolder = moveMap.has(f.id) ? moveMap.get(f.id)! : oldFolder;
    if (nextFolder) {
      registerAncestors(occupiedFolders, nextFolder);
      registerAncestors(knownFolders, nextFolder);
    }
  }

  return Array.from(knownFolders)
    .filter((folder) => !occupiedFolders.has(folder))
    .sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b, 'es'));
}


