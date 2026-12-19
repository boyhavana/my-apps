import type { WorkspaceFile } from '../types';
import { sanitizeWindowsFilename } from './fileEngine';

export interface RenameTemplatePreset {
  id: string;
  label: string;
  template: string;
  hint: string;
}

export const RENAME_TEMPLATE_PRESETS: RenameTemplatePreset[] = [
  {
    id: 'music-artist-title',
    label: 'Música: Artista - Título',
    template: '{artista} - {titulo}',
    hint: 'Ideal para MP3/FLAC con etiquetas ID3',
  },
  {
    id: 'music-album-year',
    label: 'Música: Año · Artista - Título',
    template: '{anio} - {artista} - {titulo}',
    hint: 'Orden cronológico por álbum o lanzamiento',
  },
  {
    id: 'photo-date-cam',
    label: 'Foto: Fecha · Cámara · Nombre',
    template: '{fecha}_{camara}_{nombre}',
    hint: 'Usa fecha EXIF y modelo de cámara',
  },
  {
    id: 'doc-date-cat',
    label: 'General: Categoría · Año · Nombre',
    template: '{categoria}_{anio}_{nombre}',
    hint: 'Clasificación limpia para cualquier archivo',
  },
];

function cleanTokenValue(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function renderRenameTemplate(
  file: WorkspaceFile,
  template: string,
  index?: number
): string {
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const dateSource = file.mediaMeta?.dateTaken || file.lastModified;
  const parsedDate = new Date(dateSource.replace(' ', 'T'));
  const validDate = !Number.isNaN(parsedDate.getTime()) ? parsedDate : new Date();

  const yyyy = String(validDate.getFullYear());
  const mm = String(validDate.getMonth() + 1).padStart(2, '0');
  const dd = String(validDate.getDate()).padStart(2, '0');

  const metaYear = file.mediaMeta?.year || yyyy;
  const camera =
    [file.mediaMeta?.cameraMake, file.mediaMeta?.cameraModel].filter(Boolean).join(' ') ||
    'SinCamara';

  const tokenMap: Record<string, string> = {
    '{nombre}': cleanTokenValue(baseName, 'archivo'),
    '{titulo}': cleanTokenValue(file.mediaMeta?.title || file.aiInfo?.identifiedTitle, baseName),
    '{artista}': cleanTokenValue(file.mediaMeta?.artist, 'Artista_Desconocido'),
    '{album}': cleanTokenValue(file.mediaMeta?.album, 'SinAlbum'),
    '{genero}': cleanTokenValue(file.mediaMeta?.genre, 'General'),
    '{camara}': cleanTokenValue(camera, 'Camara'),
    '{fecha}': `${yyyy}-${mm}-${dd}`,
    '{anio}': metaYear,
    '{año}': metaYear,
    '{mes}': mm,
    '{dia}': dd,
    '{día}': dd,
    '{categoria}': cleanTokenValue(file.category, 'Otros'),
    '{carpeta}': cleanTokenValue(file.folder.split('/').pop() || 'Raiz', 'Raiz'),
    '{ext}': file.extension || '',
    '{num}': String((index ?? 0) + 1).padStart(2, '0'),
  };

  let rendered = template.trim() || '{nombre}';
  for (const [token, value] of Object.entries(tokenMap)) {
    rendered = rendered.split(token).join(value);
  }

  // Collapse repeated separators produced by empty tokens
  rendered = rendered
    .replace(/\s*-\s*-\s*/g, ' - ')
    .replace(/_+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  return sanitizeWindowsFilename(rendered, file.extension);
}

export function previewBulkRenameTemplate(
  files: WorkspaceFile[],
  template: string
): Array<{ fileId: string; currentName: string; newName: string }> {
  const usedNamesInFolder = new Map<string, number>();

  return files.map((file, idx) => {
    let candidate = renderRenameTemplate(file, template, idx);
    const folderKey = `${file.sourceRoot ?? 'primary'}::${file.folder.toLowerCase()}`;
    const ext = file.extension ? `.${file.extension}` : '';
    const stem = ext && candidate.toLowerCase().endsWith(ext.toLowerCase())
      ? candidate.slice(0, -ext.length)
      : candidate;

    const fullKey = `${folderKey}::${candidate.toLowerCase()}`;
    const seen = usedNamesInFolder.get(fullKey) ?? 0;
    if (seen > 0) {
      candidate = sanitizeWindowsFilename(`${stem} (${seen + 1})`, file.extension);
    }
    usedNamesInFolder.set(fullKey, seen + 1);

    return {
      fileId: file.id,
      currentName: file.name,
      newName: candidate,
    };
  });
}
