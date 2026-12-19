import type { AiIdentification, WorkspaceFile } from '../types';
import { sanitizeWindowsFilename } from './fileEngine';

export type OpenSourceModelId = 'builtin' | 'minilm' | 'smollm2' | 'clip' | 'whisper';

export type ModelLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface OpenSourceModelSpec {
  id: OpenSourceModelId;
  label: string;
  shortName: string;
  hfModelId?: string;
  task?:
    | 'feature-extraction'
    | 'text-generation'
    | 'zero-shot-image-classification'
    | 'automatic-speech-recognition';
  dtype?: string;
  sizeLabel: string;
  license: string;
  description: string;
}

export const OPEN_SOURCE_MODELS: Record<OpenSourceModelId, OpenSourceModelSpec> = {
  builtin: {
    id: 'builtin',
    label: 'Motor instantáneo (Reglas · 0 MB)',
    shortName: 'Motor instantáneo',
    sizeLabel: '0 MB',
    license: 'Integrado',
    description: 'Motor determinista integrado en OrdenaIA. Responde en 0 ms sin descargas ni red.',
  },
  minilm: {
    id: 'minilm',
    label: 'all-MiniLM-L6-v2 (Semántico · 23 MB)',
    shortName: 'all-MiniLM-L6-v2',
    hfModelId: 'Xenova/all-MiniLM-L6-v2',
    task: 'feature-extraction',
    dtype: 'q8',
    sizeLabel: '~23 MB',
    license: 'Apache-2.0',
    description:
      'Modelo neuronal abierto de embeddings (Sentence-Transformers). Mejora la búsqueda semántica por significado en tu navegador.',
  },
  clip: {
    id: 'clip',
    label: 'CLIP ViT-Base-Patch32 (Visión · 90 MB)',
    shortName: 'CLIP ViT-B/32',
    hfModelId: 'Xenova/clip-vit-base-patch32',
    task: 'zero-shot-image-classification',
    dtype: 'q8',
    sizeLabel: '~90 MB',
    license: 'MIT',
    description:
      'Modelo visual abierto para etiquetar, clasificar y renombrar fotos sin nombre 100% en local.',
  },
  whisper: {
    id: 'whisper',
    label: 'Whisper-Tiny (Audio y Voz · 42 MB)',
    shortName: 'Whisper-Tiny',
    hfModelId: 'Xenova/whisper-tiny',
    task: 'automatic-speech-recognition',
    dtype: 'q8',
    sizeLabel: '~42 MB',
    license: 'MIT',
    description:
      'Modelo abierto de reconocimiento de voz para transcribir notas de voz y grabaciones en local.',
  },
  smollm2: {
    id: 'smollm2',
    label: 'SmolLM2-135M-Instruct (LLM · 105 MB)',
    shortName: 'SmolLM2-135M',
    hfModelId: 'onnx-community/SmolLM2-135M-Instruct-ONNX',
    task: 'text-generation',
    dtype: 'q4',
    sizeLabel: '~105 MB',
    license: 'Apache-2.0',
    description:
      'Modelo de lenguaje generativo ligero (135M parámetros, Hugging Face) ejecutado localmente por WebGPU o WebAssembly.',
  },
};

export interface ClipCategoryMapping {
  prompt: string;
  titleEs: string;
  slug: string;
  folder: string;
  tags: string[];
}

export const CLIP_PHOTO_LABELS: ClipCategoryMapping[] = [
  {
    prompt: 'architecture building cathedral landmark',
    titleEs: 'Arquitectura y monumento urbano',
    slug: 'arquitectura_urbana',
    folder: 'Fotos/Arquitectura',
    tags: ['arquitectura', 'urbano', 'monumento'],
  },
  {
    prompt: 'mountain lake landscape nature scenery',
    titleEs: 'Paisaje natural y montaña',
    slug: 'paisaje_naturaleza',
    folder: 'Fotos/Paisajes',
    tags: ['paisaje', 'naturaleza', 'exterior'],
  },
  {
    prompt: 'music studio synthesizer instrument vinyl record',
    titleEs: 'Estudio musical e instrumento',
    slug: 'estudio_musica',
    folder: 'Fotos/Musica',
    tags: ['musica', 'estudio', 'audio'],
  },
  {
    prompt: 'portrait selfie person smiling indoors',
    titleEs: 'Retrato de persona',
    slug: 'retrato_persona',
    folder: 'Fotos/Retratos',
    tags: ['retrato', 'personas'],
  },
  {
    prompt: 'document receipt invoice paper scan text',
    titleEs: 'Documento o recibo escaneado',
    slug: 'documento_escaneado',
    folder: 'Documentos/Escaneos',
    tags: ['documento', 'escaneo', 'texto'],
  },
  {
    prompt: 'computer screen software interface screenshot',
    titleEs: 'Captura de pantalla de software',
    slug: 'captura_pantalla',
    folder: 'Fotos/Capturas',
    tags: ['captura', 'pantalla', 'interfaz'],
  },
  {
    prompt: 'food meal restaurant dish plate',
    titleEs: 'Comida y gastronomía',
    slug: 'gastronomia_plato',
    folder: 'Fotos/Comida',
    tags: ['comida', 'gastronomia'],
  },
  {
    prompt: 'pet dog cat animal indoors',
    titleEs: 'Mascota o animal',
    slug: 'mascota_animal',
    folder: 'Fotos/Mascotas',
    tags: ['mascota', 'animal'],
  },
];

export function buildAiIdentificationFromClip(
  file: WorkspaceFile,
  scores: Array<{ label: string; score: number }>
): AiIdentification {
  const sorted = [...scores].sort((a, b) => b.score - a.score);
  const best = sorted[0];
  const mapping =
    CLIP_PHOTO_LABELS.find((m) => m.prompt === best?.label) ?? CLIP_PHOTO_LABELS[0];
  const pct = Math.round((best?.score ?? 0.5) * 100);
  const datePart = (file.mediaMeta?.dateTaken || file.lastModified).slice(0, 10).replace(/[^0-9-]/g, '');
  const suggestedFilename = sanitizeWindowsFilename(
    `${mapping.slug}_${datePart || 'local'}`,
    file.extension || 'jpg'
  );

  return {
    identifiedTitle: mapping.titleEs,
    suggestedFilename,
    suggestedFolder: mapping.folder,
    category: mapping.folder.startsWith('Documentos') ? 'Documentos' : 'Imágenes',
    summary: `Etiquetado visualmente en local por CLIP ViT-B/32 (${pct}% de afinidad).`,
    tags: [...mapping.tags, 'ia-visual-local'],
    webSearchQuery: mapping.titleEs,
    confidence: pct >= 45 ? 'Alta (CLIP local)' : 'Media (CLIP local)',
  };
}

export function buildTranscriptSnippet(rawTranscript: string, maxChars = 420): string {
  const cleaned = rawTranscript.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars - 1)}…` : cleaned;
}

export interface IntentPrototype {
  command: string;
  utterance: string;
  label: string;
}

export const INTENT_PROTOTYPES: IntentPrototype[] = [
  {
    command: 'Mueve los archivos temporales a cuarentena',
    utterance: 'limpiar archivos basura temporales cache thums crdownload liberar espacio rapido',
    label: 'Cuarentena de temporales',
  },
  {
    command: 'Mueve los duplicados a cuarentena',
    utterance: 'eliminar copias repetidas archivos duplicados quedarme con el mejor',
    label: 'Limpieza de duplicados',
  },
  {
    command: 'Unifica las novelas turcas por temporada',
    utterance: 'agrupar episodios de series novelas en otro idioma y formato con subtitulos',
    label: 'Consolidación multi-idioma',
  },
  {
    command: 'Organiza toda la carpeta por categoría',
    utterance: 'clasificar y ordenar todos los archivos en subcarpetas limpias',
    label: 'Plan de organización',
  },
  {
    command: 'Dame un resumen de la carpeta',
    utterance: 'diagnostico estado espacio disponible cuantos archivos hay que puedo limpiar',
    label: 'Diagnóstico del espacio',
  },
  {
    command: 'Abre Duplicados',
    utterance: 'ver copias repetidas comparar fotos y videos duplicados',
    label: 'Ir a Duplicados',
  },
  {
    command: 'Abre Referencias Web',
    utterance: 'buscar informacion de peliculas musica o fotos en internet',
    label: 'Ir a Referencias Web',
  },
];

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return 0;
  return dot / denom;
}

export function buildFileSemanticText(file: WorkspaceFile): string {
  const parts = [
    file.name.replace(/[_.-]+/g, ' '),
    file.folder ? `carpeta ${file.folder.replace(/\//g, ' ')}` : 'carpeta raiz',
    `categoria ${file.category}`,
    file.extension ? `formato ${file.extension}` : '',
    file.note || '',
    file.textSnippet || '',
    file.transcript || '',
    file.aiInfo?.identifiedTitle || '',
    file.aiInfo?.tags?.join(' ') || '',
    file.mediaMeta?.cameraMake ? `camara ${file.mediaMeta.cameraMake}` : '',
    file.mediaMeta?.cameraModel || '',
    file.mediaMeta?.dateTaken ? `fecha ${file.mediaMeta.dateTaken}` : '',
    file.mediaMeta?.artist ? `artista ${file.mediaMeta.artist}` : '',
    file.mediaMeta?.album ? `album ${file.mediaMeta.album}` : '',
    file.mediaMeta?.genre ? `genero ${file.mediaMeta.genre}` : '',
    file.mediaMeta?.title || '',
    file.mediaMeta?.year ? `ano ${file.mediaMeta.year}` : '',
    file.visualQuality?.isBlurry ? 'foto borrosa baja nitidez' : '',
    file.visualQuality?.isScreenshot ? 'captura de pantalla screenshot' : '',
    file.isJunk ? 'archivo temporal basura cache' : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

export interface EmbeddedDoc {
  id: string;
  embedding: number[];
}

export interface RankedSemanticHit {
  id: string;
  score: number;
  percent: number;
}

export function rankByCosineEmbeddings(
  queryEmbedding: number[],
  docs: EmbeddedDoc[],
  options?: { minScore?: number; topK?: number }
): RankedSemanticHit[] {
  const minScore = options?.minScore ?? 0.22;
  const topK = options?.topK ?? 12;

  return docs
    .map((doc) => {
      const score = cosineSimilarity(queryEmbedding, doc.embedding);
      return {
        id: doc.id,
        score,
        percent: Math.max(0, Math.min(100, Math.round(score * 100))),
      };
    })
    .filter((item) => item.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export interface SmolLmWorkspaceSummary {
  rootPath: string;
  activeCount: number;
  totalSizeText: string;
  dupCount: number;
  junkCount: number;
  sampleFiles: string[];
}

export function buildSmolLmMessages(
  userPrompt: string,
  summary: SmolLmWorkspaceSummary
): Array<{ role: 'system' | 'user'; content: string }> {
  const sampleText =
    summary.sampleFiles.length > 0 ? summary.sampleFiles.slice(0, 8).join(', ') : 'ninguno';

  const systemContent = [
    'Eres OrdenaIA, un asistente local conciso en español para organizar carpetas de Windows.',
    `Carpeta actual: ${summary.rootPath}. Archivos activos: ${summary.activeCount} (${summary.totalSizeText}).`,
    `Duplicados detectados: ${summary.dupCount}. Temporales: ${summary.junkCount}.`,
    `Ejemplos de archivos: ${sampleText}.`,
    'Responde en máximo 2 oraciones claras y prácticas en español. Si corresponde a una acción directa (limpiar temporales, quitar duplicados, organizar por categoría o unificar series), sugiere el comando exacto al final entre corchetes así: [CMD: Mueve los temporales a cuarentena].',
  ].join(' ');

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userPrompt.trim() },
  ];
}

export function parseSmolLmReply(rawText: string): {
  reply: string;
  suggestedCommand?: string;
} {
  let cleaned = rawText
    .replace(/<\|im_end\|>|<\|endoftext\|>|assistant\s*:/gi, '')
    .trim();

  let suggestedCommand: string | undefined;
  const cmdMatch = cleaned.match(/\[CMD:\s*([^\]]+)\]/i);
  if (cmdMatch) {
    suggestedCommand = cmdMatch[1].trim();
    cleaned = cleaned.replace(cmdMatch[0], '').trim();
  }

  if (!cleaned) {
    cleaned = 'No pude generar una respuesta útil para esa consulta.';
  }

  return { reply: cleaned, suggestedCommand };
}
