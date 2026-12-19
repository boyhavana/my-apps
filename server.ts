import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response } from 'express';
import { createServer as createHttpServer } from 'http';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DECISION_PRIORITY_CRITERIA,
  parseDecisionSummary,
  rankEmbeddedCandidates,
  resolveAudioMimeType,
  resolveDocumentMimeType,
} from './src/utils/geminiHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.use(express.json({ limit: '25mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function getConfiguredApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return apiKey;
}

let cachedKey = '';
let cachedDefaultAi: GoogleGenAI | null = null;
let cachedDecisionsAi: GoogleGenAI | null = null;
let cachedAudioAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;

function ensureClients(apiKey: string) {
  if (cachedKey !== apiKey) {
    cachedKey = apiKey;
    cachedDefaultAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedDecisionsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  ensureClients(apiKey);
  return cachedDefaultAi;
}

function getDecisionsClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  ensureClients(apiKey);
  return cachedDecisionsAi;
}

function getAudioClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  ensureClients(apiKey);
  return cachedAudioAi;
}

function getLiveClient(): GoogleGenAI | null {
  const apiKey = getConfiguredApiKey();
  if (!apiKey) return null;
  ensureClients(apiKey);
  return cachedLiveAi;
}

function handleAiError(res: Response, err: unknown, fallbackMsg: string) {
  console.error('[OrdenaIA API Error]', err);
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
    res.status(403).json({
      error: 'La clave de Gemini API no es válida o no tiene permisos. Verifica tu configuración en Settings > Secrets.',
    });
    return;
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    res.status(429).json({
      error: 'Se alcanzó el límite temporal de solicitudes de la API de Gemini. Intenta nuevamente en unos segundos.',
    });
    return;
  }
  res.status(502).json({
    error: `${fallbackMsg} (${message.slice(0, 180)})`,
  });
}

function extractUrlCitations(interaction: unknown): Array<{ url: string; title: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title: string }> = [];
  const steps = (interaction as { steps?: Array<Record<string, unknown>> })?.steps ?? [];
  for (const step of steps) {
    if (step.type === 'model_output') {
      const content = (step.content as Array<Record<string, unknown>>) ?? [];
      for (const block of content) {
        if (block.type === 'text') {
          const annotations = (block.annotations as Array<Record<string, unknown>>) ?? [];
          for (const ann of annotations) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string' && !seen.has(ann.url)) {
              seen.add(ann.url);
              citations.push({
                url: ann.url,
                title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : ann.url,
              });
            }
          }
        }
      }
    }
  }
  return citations;
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(getGeminiClient()),
  });
});

interface IdentifyBody {
  name?: string;
  relativePath?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  lastModified?: string;
  textSnippet?: string;
  imageBase64?: string;
  imageMimeType?: string;
}

app.post('/api/ai/identify', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para activar la identificación por IA.',
    });
    return;
  }

  const body = req.body as IdentifyBody;
  if (!body || typeof body.name !== 'string' || !body.name.trim()) {
    res.status(400).json({ error: 'Se requiere el nombre del archivo para identificarlo.' });
    return;
  }

  try {
    const metadataLines = [
      `Nombre actual: ${body.name}`,
      body.relativePath ? `Ruta: ${body.relativePath}` : null,
      body.mimeType ? `Tipo MIME: ${body.mimeType}` : null,
      typeof body.sizeBytes === 'number' ? `Tamaño en bytes: ${body.sizeBytes}` : null,
      body.width && body.height ? `Dimensiones: ${body.width}x${body.height}px` : null,
      typeof body.durationSec === 'number' ? `Duración: ${body.durationSec}s` : null,
      body.lastModified ? `Última modificación: ${body.lastModified}` : null,
      body.textSnippet ? `Fragmento de contenido:\n${body.textSnippet.slice(0, 1800)}` : null,
    ].filter(Boolean);

    const promptText = [
      'Analiza este archivo de Windows e identifícalo con precisión aunque su nombre sea genérico o diferente (por ejemplo IMG_WA001, dsc_001, final_v2, copia).',
      'Responde en español con un nombre limpio y descriptivo (manteniendo la extensión original), la carpeta de destino recomendada en Windows, categoría, resumen breve, etiquetas útiles y una consulta ideal para buscar referencias en internet si es multimedia.',
      '',
      ...metadataLines,
    ].join('\n');

    const input: Array<
      { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
    > = [];
    if (body.imageBase64 && typeof body.imageBase64 === 'string') {
      const cleaned = body.imageBase64.replace(/^data:[^;]+;base64,/, '');
      const mime = body.imageMimeType && /^image\/(jpeg|png|webp|gif)$/.test(body.imageMimeType)
        ? body.imageMimeType
        : 'image/jpeg';
      input.push({
        type: 'image',
        mime_type: mime,
        data: cleaned,
      });
    }
    input.push({ type: 'text', text: promptText });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Eres un experto archivista digital para Windows. Analiza archivos por contenido visual y metadatos, evita caracteres inválidos en nombres de Windows (\\ / : * ? " < > |) y devuelve siempre JSON válido.',
      input,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            identifiedTitle: { type: 'string', description: 'Qué es realmente el archivo.' },
            suggestedFilename: { type: 'string', description: 'Nombre limpio con extensión original, sin caracteres inválidos en Windows.' },
            suggestedFolder: { type: 'string', description: 'Ruta relativa sugerida en Windows, ej. Imágenes/Viajes/Barcelona.' },
            category: {
              type: 'string',
              description: 'Categoría principal: Imágenes, Videos, Audio, Documentos, Código, Instaladores, Comprimidos u Otros.',
            },
            summary: { type: 'string', description: 'Descripción clara de 1 a 2 oraciones.' },
            tags: { type: 'array', items: { type: 'string' }, description: 'De 2 a 5 etiquetas cortas.' },
            webSearchQuery: { type: 'string', description: 'Consulta óptima para buscar referencias en internet.' },
            confidence: { type: 'string', description: 'Alta, Media o Baja según la evidencia disponible.' },
          },
          required: [
            'identifiedTitle',
            'suggestedFilename',
            'suggestedFolder',
            'category',
            'summary',
            'tags',
            'webSearchQuery',
            'confidence',
          ],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw);
    res.json({ result: parsed });
  } catch (err) {
    handleAiError(res, err, 'No se pudo identificar el archivo con IA');
  }
});

interface BatchFileInput {
  id: string;
  name: string;
  relativePath: string;
  category: string;
  extension: string;
  sizeBytes: number;
  lastModified: string;
  width?: number;
  height?: number;
  durationSec?: number;
  note?: string;
}

app.post('/api/ai/batch-organize', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para generar el plan de organización con IA.',
    });
    return;
  }

  const { files, strategy, renamePattern } = req.body as {
    files?: BatchFileInput[];
    strategy?: string;
    renamePattern?: string;
  };

  if (!Array.isArray(files) || files.length === 0) {
    res.status(400).json({ error: 'Debes enviar al menos un archivo para organizar.' });
    return;
  }

  const trimmedFiles = files.slice(0, 60);

  try {
    const prompt = [
      `Estrategia solicitada: ${strategy || 'Inteligente por contenido y categoría'}.`,
      `Patrón de renombrado: ${renamePattern || 'AAAA-MM-DD_nombre-limpio.ext'}.`,
      'Para cada archivo, propón una carpeta de destino limpia para Windows (sin barra inicial, usando /), un nombre normalizado manteniendo la extensión original (sin caracteres inválidos \\ / : * ? " < > |), una razón breve en español y si detectas que es temporal o basura.',
      'Devuelve exactamente un elemento en "items" por cada archivo recibido conservando su "id".',
      '',
      'Archivos:',
      JSON.stringify(trimmedFiles, null, 2),
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Eres un motor profesional de organización de archivos para Windows. Agrupa archivos relacionados aunque tengan nombres distintos y evita nombres genéricos como IMG_001 o copia(1).',
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  suggestedFilename: { type: 'string' },
                  suggestedFolder: { type: 'string' },
                  reason: { type: 'string' },
                  isJunkCandidate: { type: 'boolean' },
                },
                required: ['id', 'suggestedFilename', 'suggestedFolder', 'reason', 'isJunkCandidate'],
              },
            },
          },
          required: ['summary', 'items'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{"summary":"","items":[]}';
    const parsed = JSON.parse(raw);
    res.json({ plan: parsed });
  } catch (err) {
    handleAiError(res, err, 'No se pudo generar el plan de organización con IA');
  }
});

app.post('/api/ai/search-reference', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para buscar referencias en internet.',
    });
    return;
  }

  const { query, filename, category, metadataHint, imageBase64, imageMimeType } = req.body as {
    query?: string;
    filename?: string;
    category?: string;
    metadataHint?: string;
    imageBase64?: string;
    imageMimeType?: string;
  };

  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Ingresa una consulta o selecciona un archivo multimedia.' });
    return;
  }

  try {
    const promptLines = [
      `Busca referencias reales en internet para identificar y documentar este archivo multimedia de Windows.`,
      filename ? `Archivo: ${filename}` : null,
      category ? `Tipo: ${category}` : null,
      metadataHint ? `Pistas o metadatos: ${metadataHint}` : null,
      `Consulta principal: ${query.trim()}`,
      '',
      'Organiza la respuesta en español con secciones claras y concisas:',
      '1. Identificación probable (título oficial, autor/artista/ubicación, año o contexto).',
      '2. Ficha sugerida para metadatos y renombrado.',
      '3. Detalles de referencia encontrados en fuentes confiables (Wikipedia, sitios oficiales, bases de datos culturales, técnicas o de software).',
      'Al final añade exactamente este bloque para que la app pueda aplicar el nombre y carpeta automáticamente (sin caracteres inválidos de Windows \\ / : * ? " < > |):',
      '<<<ORDENAIA_META>>>',
      '{"suggestedTitle":"Título oficial corto","suggestedFilename":"nombre-limpio-con-extension","suggestedFolder":"Categoria/Subcarpeta"}',
      '<<<END_META>>>',
      'No inventes datos que no estén respaldados por la búsqueda.',
    ].filter((line): line is string => line !== null);

    const input: Array<
      { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
    > = [];
    if (imageBase64 && typeof imageBase64 === 'string') {
      const cleaned = imageBase64.replace(/^data:[^;]+;base64,/, '');
      const mime = imageMimeType && /^image\/(jpeg|png|webp|gif)$/.test(imageMimeType)
        ? imageMimeType
        : 'image/jpeg';
      input.push({
        type: 'image',
        mime_type: mime,
        data: cleaned,
      });
    }
    input.push({ type: 'text', text: promptLines.join('\n') });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input,
      tools: [{ type: 'google_search' }],
      store: false,
      generation_config: { thinking_level: 'low' },
    });

    const rawText = interaction.output_text?.trim() || 'No se encontraron referencias suficientes para esta consulta.';
    const sources = extractUrlCitations(interaction);

    let suggestedTitle: string | undefined;
    let suggestedFilename: string | undefined;
    let suggestedFolder: string | undefined;
    let cleanSummary = rawText;

    const metaMatch = rawText.match(/<<<ORDENAIA_META>>>\s*([\s\S]*?)\s*<<<END_META>>>/);
    if (metaMatch) {
      cleanSummary = rawText.replace(metaMatch[0], '').trim();
      try {
        const jsonText = metaMatch[1].replace(/^```json\s*|\s*```$/g, '').trim();
        const meta = JSON.parse(jsonText) as Record<string, unknown>;
        if (typeof meta.suggestedTitle === 'string') suggestedTitle = meta.suggestedTitle.trim();
        if (typeof meta.suggestedFilename === 'string') suggestedFilename = meta.suggestedFilename.trim();
        if (typeof meta.suggestedFolder === 'string') suggestedFolder = meta.suggestedFolder.trim();
      } catch {
        // leave suggestions empty if model returned malformed block
      }
    }

    res.json({
      summary: cleanSummary,
      sources,
      suggestedTitle,
      suggestedFilename,
      suggestedFolder,
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo buscar referencias en internet');
  }
});

app.post('/api/ai/semantic-search', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para usar la búsqueda semántica.',
    });
    return;
  }

  const { query, files } = req.body as {
    query?: string;
    files?: Array<{
      id: string;
      name: string;
      folder: string;
      category: string;
      extension: string;
      sizeBytes: number;
      note?: string;
      aiTitle?: string;
      tags?: string[];
      mediaMeta?: string;
    }>;
  };

  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'Escribe una consulta en lenguaje natural.' });
    return;
  }
  if (!Array.isArray(files) || files.length === 0) {
    res.json({ matches: [] });
    return;
  }

  try {
    const prompt = [
      `Consulta del usuario: "${query.trim()}"`,
      'Selecciona todos los archivos que coincidan semánticamente con la intención del usuario (aunque el nombre del archivo sea distinto o críptico).',
      'Si la consulta pide archivos pesados, temporales, música, fotos de un lugar, duplicados o documentos concretos, evalúa todos los metadatos y devuelve una razón breve en español para cada coincidencia.',
      '',
      'Catálogo:',
      JSON.stringify(files.slice(0, 100), null, 2),
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: 'Eres un motor de búsqueda semántica para archivos de Windows. Devuelve únicamente coincidencias relevantes en formato JSON.',
      input: prompt,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            matches: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['id', 'reason'],
              },
            },
          },
          required: ['matches'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{"matches":[]}');
    res.json({ matches: Array.isArray(parsed.matches) ? parsed.matches : [] });
  } catch (err) {
    handleAiError(res, err, 'No se pudo completar la búsqueda semántica');
  }
});

app.post('/api/ai/auto-consolidate', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para activar la consolidación automática multi-idioma.',
    });
    return;
  }

  const { files, namingPreference } = req.body as {
    files?: Array<{
      id: string;
      name: string;
      folder: string;
      category: string;
      extension: string;
      sizeBytes: number;
      width?: number;
      height?: number;
      durationSec?: number;
      note?: string;
      mediaMeta?: Record<string, string | undefined>;
    }>;
    namingPreference?: 'spanish' | 'original' | 'both';
  };

  if (!Array.isArray(files) || files.length === 0) {
    res.status(400).json({ error: 'No hay archivos para analizar.' });
    return;
  }

  const validIds = new Set(files.map((f) => f.id));
  const namingInstruction =
    namingPreference === 'original'
      ? 'Usa el título original oficial como nombre de carpeta (por ejemplo: Uzak Sehir).'
      : namingPreference === 'both'
        ? 'Usa ambos títulos en el nombre de carpeta: "Español (Original)" (por ejemplo: Lejos de mi (Uzak Sehir)).'
        : 'Usa el título oficial más conocido en español como nombre de carpeta (por ejemplo: Lejos de mi).';

  try {
    const prompt = [
      'Eres un motor experto de organización y deduplicación multimedia multi-idioma para Windows.',
      'Tu tarea es detectar archivos y carpetas que corresponden a LA MISMA obra (novela turca, serie, película, álbum, canción, documental, libro, documento o colección de fotos), AUNQUE estén en idiomas diferentes (ej. español vs turco/inglés/japonés/coreano), tengan nombres de archivo completamente diferentes y estén en formatos distintos (ej. .mp4 vs .mkv vs .avi, .mp3 vs .flac, .jpg vs .png).',
      'Usa búsqueda en Google si es necesario para confirmar títulos equivalentes en otros idiomas (por ejemplo confirmar que "Uzak Şehir" es "Lejos de mi", etc.).',
      namingInstruction,
      'Reglas estrictas:',
      '1. Crea un "group" solo cuando haya 2 o más archivos de la misma serie/obra/álbum/colección (especialmente si provienen de carpetas diferentes o tienen versiones duplicadas en distintos formatos/nombres).',
      '2. Dentro de cada grupo, agrupa los archivos en "items" que sean el MISMO episodio/canción/foto/documento (por ejemplo Capítulo 01 en .mp4 y Bölüm 01 en .mkv van juntos en un mismo item). Los episodios únicos del mismo título van en su propio item de 1 archivo para también moverse a la carpeta unificada.',
      '3. Para cada item NO inventes un nombre diferente: se conservará automáticamente el nombre original del mejor archivo elegido por calidad.',
      '4. No uses caracteres inválidos de Windows (\\ / : * ? " < > |) en targetFolder.',
      '5. Devuelve tu respuesta final con un resumen breve en español y EXACTAMENTE este bloque JSON delimitado:',
      '<<<ORDENAIA_CONSOLIDATE>>>',
      '{',
      '  "summary": "Resumen breve en español de lo encontrado",',
      '  "groups": [',
      '    {',
      '      "canonicalTitle": "Título unificado",',
      '      "detectedAliases": ["Alias 1", "Alias 2"],',
      '      "sourceFolders": ["Carpeta A", "Carpeta B"],',
      '      "targetFolder": "Novelas Turcas/Lejos de mi",',
      '      "mediaType": "Novela / Serie",',
      '      "confidence": "Alta",',
      '      "explanation": "Por qué estas carpetas o archivos son la misma obra",',
      '      "items": [',
      '        {',
      '          "itemLabel": "Capítulo 01",',
      '          "targetFilename": "",',
      '          "fileIds": ["id1", "id2"],',
      '          "reason": "Mismo episodio en distinto idioma y formato"',
      '        }',
      '      ]',
      '    }',
      '  ]',
      '}',
      '<<<END_CONSOLIDATE>>>',
      '',
      'Archivos a analizar:',
      JSON.stringify(files.slice(0, 80), null, 2),
    ].join('\n');

    let interaction;
    let usedSearch = true;
    try {
      interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
        generation_config: { thinking_level: 'low' },
      });
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        // Retry once without search grounding when google_search quota is temporarily exhausted
        usedSearch = false;
        interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          store: false,
          generation_config: { thinking_level: 'low' },
        });
      } else {
        throw firstErr;
      }
    }

    const rawText = interaction.output_text?.trim() || '';
    const match = rawText.match(/<<<ORDENAIA_CONSOLIDATE>>>\s*([\s\S]*?)\s*<<<END_CONSOLIDATE>>>/);
    if (!match) {
      res.json({
        summary: rawText.slice(0, 260) || 'No se detectaron carpetas o archivos equivalentes en distintos idiomas o formatos.',
        groups: [],
        usedSearch,
      });
      return;
    }

    const jsonText = match[1].replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(jsonText) as {
      summary?: string;
      groups?: Array<{
        canonicalTitle?: string;
        detectedAliases?: string[];
        sourceFolders?: string[];
        targetFolder?: string;
        mediaType?: string;
        confidence?: string;
        explanation?: string;
        items?: Array<{
          itemLabel?: string;
          targetFilename?: string;
          fileIds?: string[];
          reason?: string;
        }>;
      }>;
    };

    const sanitizedGroups = (Array.isArray(parsed.groups) ? parsed.groups : [])
      .map((g, gIdx) => {
        const items = (Array.isArray(g.items) ? g.items : [])
          .map((item) => ({
            itemLabel: String(item.itemLabel || 'Archivo').trim(),
            targetFilename: String(item.targetFilename || '').trim(),
            fileIds: Array.isArray(item.fileIds)
              ? Array.from(new Set(item.fileIds.filter((id) => validIds.has(id))))
              : [],
            reason: String(item.reason || '').trim(),
          }))
          .filter((item) => item.fileIds.length > 0);

        return {
          id: `cons-${gIdx}-${Date.now()}`,
          canonicalTitle: String(g.canonicalTitle || 'Colección unificada').trim(),
          detectedAliases: Array.isArray(g.detectedAliases) ? g.detectedAliases.map(String) : [],
          sourceFolders: Array.isArray(g.sourceFolders) ? g.sourceFolders.map(String) : [],
          targetFolder: String(g.targetFolder || g.canonicalTitle || 'Organizados').trim(),
          mediaType: String(g.mediaType || 'Multimedia').trim(),
          confidence: String(g.confidence || 'Media').trim(),
          explanation: String(g.explanation || '').trim(),
          items,
        };
      })
      .filter((g) => g.items.length > 0);

    res.json({
      summary: String(parsed.summary || '').trim(),
      groups: sanitizedGroups,
      usedSearch,
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo completar la consolidación automática con IA');
  }
});

// --- Gemini Decision 2: Calibrated triage, categorization & priority scoring ---
app.post('/api/ai/decision-triage', async (req: Request, res: Response) => {
  const decisionsAi = getDecisionsClient();
  if (!decisionsAi) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para usar Gemini Decision 2.',
    });
    return;
  }

  const { items } = req.body as {
    items?: Array<{
      id: string;
      name: string;
      folder: string;
      category: string;
      extension: string;
      sizeBytes: number;
      lastModified: string;
      isJunk?: boolean;
      note?: string;
      visualQuality?: { sharpnessScore?: number; isBlurry?: boolean; isScreenshot?: boolean };
      mediaMeta?: Record<string, string | undefined>;
    }>;
  };

  if (!Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Envía al menos un archivo para evaluar con Decision 2.' });
    return;
  }

  const batch = items.slice(0, 20);

  try {
    const results: Array<{ id: string; decision: ReturnType<typeof parseDecisionSummary> }> = [];
    const CONCURRENCY = 5;

    for (let i = 0; i < batch.length; i += CONCURRENCY) {
      const slice = batch.slice(i, i + CONCURRENCY);
      const chunkResults = await Promise.all(
        slice.map(async (item) => {
          const response = await decisionsAi.decisions.create({
            model: 'gemini-decision-2',
            input: [
              {
                type: 'text',
                text: JSON.stringify({
                  name: item.name,
                  folder: item.folder || 'Raíz',
                  category: item.category,
                  extension: item.extension,
                  sizeBytes: item.sizeBytes,
                  lastModified: item.lastModified,
                  flaggedTemporal: Boolean(item.isJunk),
                  note: item.note,
                  visualQuality: item.visualQuality,
                  mediaMeta: item.mediaMeta,
                }),
              },
            ],
            questions: {
              is_junk: {
                type: 'noul',
                instructions:
                  'Is this Windows file temporary, cache clutter, incomplete download, or safe to quarantine?',
                criteria: {
                  true_description:
                    'Temporary file, Thumbs.db, .crdownload, ~$ lock file, blurry junk, or redundant copy.',
                  false_description: 'Legitimate personal, media, work, or software file.',
                },
              },
              keep_action: {
                type: 'choice',
                instructions: 'What is the best file-management action for this Windows file?',
                criteria: {
                  archive: 'Move cleanly into a structured archive folder by topic or year.',
                  keep: 'Keep in place as a clean active file.',
                  quarantine: 'Move to reversible quarantine for cleanup.',
                  rename: 'Keep file but normalize a cryptic or messy filename.',
                },
              },
              priority_score: {
                type: 'score',
                instructions: 'How important is this file to preserve?',
                criteria: DECISION_PRIORITY_CRITERIA,
              },
              document_scope: {
                type: 'choice',
                instructions: 'Which domain best describes this file?',
                criteria: {
                  multimedia: 'Photos, songs, videos, subtitles, or cover art.',
                  personal: 'General personal files, backups, or miscellaneous items.',
                  sistema: 'Installers, cache, temporary or system artifacts.',
                  trabajo: 'Documents, budgets, reports, code, PDFs, or spreadsheets.',
                },
              },
            },
          });

          if (!response.answers) {
            throw new Error(
              `Decision 2 no devolvió respuestas para "${item.name}".`
            );
          }

          return {
            id: item.id,
            decision: parseDecisionSummary(response.answers as Record<string, unknown>),
          };
        })
      );
      results.push(...chunkResults);
    }

    res.json({ results });
  } catch (err) {
    handleAiError(res, err, 'No se pudo completar el triaje con Gemini Decision 2');
  }
});

// --- Gemini Embedding 2: Multimodal semantic search & similarity matching ---
app.post('/api/ai/embed-match', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para usar Gemini Embedding 2.',
    });
    return;
  }

  const { query, queryMedia, candidates, topK, minScore } = req.body as {
    query?: string;
    queryMedia?: { data: string; mimeType: string };
    candidates?: Array<{
      id: string;
      text: string;
      media?: { data: string; mimeType: string };
    }>;
    topK?: number;
    minScore?: number;
  };

  if ((!query || !query.trim()) && !queryMedia?.data) {
    res.status(400).json({ error: 'Ingresa una consulta o archivo de referencia para buscar.' });
    return;
  }

  if (!Array.isArray(candidates) || candidates.length === 0) {
    res.json({ matches: [] });
    return;
  }

  const cleanCandidates = candidates.slice(0, 60);

  const buildContentEntry = (text: string, media?: { data: string; mimeType: string }) => {
    const parts: Array<{ text: string } | { inlineData: { data: string; mimeType: string } }> = [];
    if (text.trim()) {
      parts.push({ text: text.trim() });
    }
    if (media?.data && media?.mimeType) {
      const cleanedData = media.data.replace(/^data:[^;]+;base64,/, '');
      parts.push({ inlineData: { data: cleanedData, mimeType: media.mimeType } });
    }
    if (parts.length === 0) {
      parts.push({ text: 'archivo' });
    }
    return { role: 'user', parts };
  };

  try {
    const queryEntry = buildContentEntry(query || '', queryMedia);
    const queryRes = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: [queryEntry],
    });
    const queryVector = queryRes.embeddings?.[0]?.values ?? [];
    if (queryVector.length === 0) {
      throw new Error('No se recibió vector de embedding para la consulta.');
    }

    const embeddedPairs: Array<{ item: { id: string }; vector: number[] }> = [];
    const CHUNK_SIZE = 20;
    for (let i = 0; i < cleanCandidates.length; i += CHUNK_SIZE) {
      const chunk = cleanCandidates.slice(i, i + CHUNK_SIZE);
      const candRes = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: chunk.map((c) => buildContentEntry(c.text, c.media)),
      });
      const embeddings = candRes.embeddings ?? [];
      for (let idx = 0; idx < chunk.length; idx++) {
        const vec = embeddings[idx]?.values;
        if (Array.isArray(vec) && vec.length > 0) {
          embeddedPairs.push({ item: { id: chunk[idx].id }, vector: vec });
        }
      }
    }

    const ranked = rankEmbeddedCandidates(
      queryVector,
      embeddedPairs,
      typeof topK === 'number' ? topK : 15,
      typeof minScore === 'number' ? minScore : 0.25
    );

    res.json({
      matches: ranked.map((r) => ({
        id: r.item.id,
        score: Number(r.score.toFixed(4)),
      })),
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo calcular la similitud con Gemini Embedding 2');
  }
});

// --- Gemini Helium: Analyze uploaded PDF / DOCX / XLSX / PPTX & grounded follow-up Q&A ---
app.post('/api/ai/analyze-document', upload.single('file'), async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para analizar documentos.',
    });
    return;
  }

  try {
    const uploadedFile = req.file;
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const previousInteractionId =
      typeof req.body?.previousInteractionId === 'string' ? req.body.previousInteractionId.trim() : '';

    if (previousInteractionId && question && !uploadedFile) {
      const followUp = await ai.interactions.create({
        model: 'gemini-helium',
        previous_interaction_id: previousInteractionId,
        input: question,
        system_instruction:
          'Responde en español basándote estrictamente en el documento previamente analizado. Si algo no aparece en el archivo, indícalo con claridad.',
        generation_config: { thinking_level: 'low' },
      });
      res.json({
        interactionId: followUp.id,
        answer: followUp.output_text?.trim() || 'No se obtuvo respuesta para esa pregunta.',
      });
      return;
    }

    let docBuffer: Buffer | null = uploadedFile ? uploadedFile.buffer : null;
    let filename = uploadedFile?.originalname || String(req.body?.filename || '');
    let providedMime = uploadedFile?.mimetype || String(req.body?.mimeType || '');

    if (!docBuffer && typeof req.body?.fileBase64 === 'string' && req.body.fileBase64.trim()) {
      const cleaned = req.body.fileBase64.replace(/^data:[^;]+;base64,/, '');
      docBuffer = Buffer.from(cleaned, 'base64');
    }

    if (!docBuffer || docBuffer.length === 0 || !filename) {
      res.status(400).json({
        error: 'Sube o adjunta un archivo PDF (.pdf), Word (.docx), Excel (.xlsx) o PowerPoint (.pptx).',
      });
      return;
    }

    const docMime = resolveDocumentMimeType(filename, providedMime);
    if (!docMime) {
      res.status(400).json({
        error: 'Formato no compatible. Solo se admiten documentos .pdf, .docx, .xlsx y .pptx.',
      });
      return;
    }

    let docBlock:
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; uri: string };

    if (docBuffer.length > 8 * 1024 * 1024) {
      const uploaded = await ai.files.upload({
        file: new Blob([new Uint8Array(docBuffer)], { type: docMime }),
        config: { mimeType: docMime },
      });
      if (!uploaded.uri) {
        throw new Error('No se recibió URI al subir el documento mediante Files API.');
      }
      docBlock = {
        type: 'document',
        mime_type: docMime,
        uri: uploaded.uri,
      };
    } else {
      docBlock = {
        type: 'document',
        mime_type: docMime,
        data: docBuffer.toString('base64'),
      };
    }

    const promptText = [
      `Analiza el archivo "${filename}" (${docMime}).`,
      question
        ? `Pregunta específica del usuario: "${question}".`
        : 'Extrae sus puntos clave, datos estructurados importantes (fechas, montos, entidades, métricas o tablas) y sugiere cómo archivarlo en Windows.',
      'Responde en español con JSON válido.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Eres un analista documental experto. Resume, extrae datos estructurados reales del documento y propón nombre y carpeta limpios para Windows (sin caracteres \\ / : * ? " < > |). No inventes datos ausentes en el archivo.',
      input: [docBlock, { type: 'text', text: promptText }],
      store: true,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            summary: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            structuredFields: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  value: { type: 'string' },
                },
                required: ['label', 'value'],
              },
            },
            answer: { type: 'string' },
            suggestedFilename: { type: 'string' },
            suggestedFolder: { type: 'string' },
          },
          required: ['title', 'summary', 'keyPoints', 'structuredFields', 'suggestedFilename', 'suggestedFolder'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    res.json({
      interactionId: interaction.id,
      mimeType: docMime,
      filename,
      analysis: parsed,
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo analizar el documento con Gemini Helium');
  }
});

// --- Gemini 3.5 Transcribe: Pre-recorded / uploaded audio transcription ---
app.post('/api/ai/transcribe-file', upload.single('file'), async (req: Request, res: Response) => {
  const audioAi = getAudioClient();
  if (!audioAi) {
    res.status(503).json({
      error:
        'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets para transcribir audios.',
    });
    return;
  }

  try {
    const uploadedFile = req.file;
    let audioBuffer: Buffer | null = uploadedFile ? uploadedFile.buffer : null;
    const filename = uploadedFile?.originalname || String(req.body?.filename || 'audio.mp3');
    const providedMime = uploadedFile?.mimetype || String(req.body?.mimeType || '');

    if (!audioBuffer && typeof req.body?.audioBase64 === 'string' && req.body.audioBase64.trim()) {
      const cleaned = req.body.audioBase64.replace(/^data:[^;]+;base64,/, '');
      audioBuffer = Buffer.from(cleaned, 'base64');
    }

    if (!audioBuffer || audioBuffer.length === 0) {
      res.status(400).json({ error: 'Adjunta o selecciona un archivo de audio válido.' });
      return;
    }

    const audioMime = resolveAudioMimeType(filename, providedMime);
    if (!audioMime) {
      res.status(400).json({
        error: 'Formato de audio no compatible. Usa MP3, WAV, WEBM, OGG, M4A o FLAC.',
      });
      return;
    }

    let audioBlock:
      | { type: 'audio'; data: string; mime_type: string }
      | { type: 'audio'; uri: string; mime_type: string };

    if (audioBuffer.length > 8 * 1024 * 1024) {
      const uploaded = await audioAi.files.upload({
        file: new Blob([new Uint8Array(audioBuffer)], { type: audioMime }),
        config: { mimeType: audioMime },
      });
      if (!uploaded.uri) {
        throw new Error('No se recibió URI al subir el audio.');
      }
      audioBlock = {
        type: 'audio',
        uri: uploaded.uri,
        mime_type: audioMime,
      };
    } else {
      audioBlock = {
        type: 'audio',
        data: audioBuffer.toString('base64'),
        mime_type: audioMime,
      };
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        audioBlock,
        {
          type: 'text',
          text:
            typeof req.body?.prompt === 'string' && req.body.prompt.trim()
              ? req.body.prompt.trim()
              : 'Transcribe this audio accurately in its original spoken language with clear punctuation.',
        },
      ],
      store: false,
    });

    res.json({
      transcript: interaction.output_text?.trim() || '',
      mimeType: audioMime,
      filename,
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo transcribir el audio con Gemini 3.5 Transcribe');
  }
});

// --- Gemini Live Voices list ---
app.get('/api/live/voices', async (_req: Request, res: Response) => {
  const liveAi = getLiveClient();
  if (!liveAi) {
    res.status(503).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor.',
    });
    return;
  }

  try {
    const { voices = [] } = await liveAi.voices.list({
      type: ['prebuilt'],
      page_size: 100,
    });
    res.json({
      voices: voices.map((v) => ({
        id: v.id,
        displayName: v.display_name || v.id,
        languageCode: v.language_code,
        gender: v.gender,
      })),
    });
  } catch (err) {
    handleAiError(res, err, 'No se pudo obtener la lista de voces de Live API');
  }
});

function sendWsJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

async function handleLiveWebSocket(
  clientWs: WebSocket,
  pathname: string,
  searchParams: URLSearchParams
) {
  const liveAi = getLiveClient();
  if (!liveAi) {
    sendWsJson(clientWs, {
      error:
        'GEMINI_API_KEY no está configurada en el servidor. Configúrala en Settings > Secrets.',
    });
    clientWs.close(1011, 'API key missing');
    return;
  }

  let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      session?.close();
    } catch {
      // ignore close error
    }
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);

  try {
    if (pathname === '/ws/live-voice') {
      const voiceName = searchParams.get('voice') || 'Zephyr';
      const systemContext =
        searchParams.get('system')?.slice(0, 1200) ||
        'Eres el asistente de voz de OrdenaIA para organizar archivos en Windows. Responde en español de manera clara, breve y práctica.';

      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          systemInstruction: systemContext,
        },
        callbacks: {
          onopen: () => {
            sendWsJson(clientWs, { ready: true, mode: 'voice', model: 'gemini-4-live' });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendWsJson(clientWs, { inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendWsJson(clientWs, { outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendWsJson(clientWs, { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendWsJson(clientWs, { interrupted: true });
            }
            if (content?.turnComplete) {
              sendWsJson(clientWs, { turnComplete: true });
            }
          },
          onerror: (err: unknown) => {
            sendWsJson(clientWs, {
              error: err instanceof Error ? err.message : 'Error en sesión de voz en vivo.',
            });
          },
          onclose: () => {
            if (!closed && clientWs.readyState === 1) {
              clientWs.close();
            }
          },
        },
      });
    } else if (pathname === '/ws/live-translate') {
      const targetLanguageCode = searchParams.get('targetLang') || 'es';
      const voiceName = searchParams.get('voice') || '';

      session = await liveAi.live.connect({
        model: 'gemini-4-live-translate',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
          ...(voiceName && voiceName !== 'mirror'
            ? {
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName } },
                },
              }
            : {}),
        },
        callbacks: {
          onopen: () => {
            sendWsJson(clientWs, {
              ready: true,
              mode: 'translate',
              model: 'gemini-4-live-translate',
              targetLanguageCode,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              sendWsJson(clientWs, { inputTranscript: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              sendWsJson(clientWs, { outputTranscript: content.outputTranscription.text });
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendWsJson(clientWs, { audio: part.inlineData.data });
              }
            }
            if (content?.interrupted) {
              sendWsJson(clientWs, { interrupted: true });
            }
          },
          onerror: (err: unknown) => {
            sendWsJson(clientWs, {
              error: err instanceof Error ? err.message : 'Error en traducción simultánea.',
            });
          },
          onclose: () => {
            if (!closed && clientWs.readyState === 1) {
              clientWs.close();
            }
          },
        },
      });
    } else if (pathname === '/ws/live-transcribe') {
      const lang = searchParams.get('lang') || '';
      session = await liveAi.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: lang ? [lang] : [],
          },
        },
        callbacks: {
          onopen: () => {
            sendWsJson(clientWs, {
              ready: true,
              mode: 'transcribe',
              model: 'gemini-3.5-transcribe-live',
            });
          },
          onmessage: (message: LiveServerMessage) => {
            const content = message.serverContent as
              | (LiveServerMessage['serverContent'] & {
                  interimInputTranscription?: { text?: string };
                })
              | undefined;
            if (content?.interimInputTranscription?.text) {
              sendWsJson(clientWs, {
                interimTranscript: content.interimInputTranscription.text,
              });
            }
            if (content?.inputTranscription?.text) {
              sendWsJson(clientWs, {
                transcript: content.inputTranscription.text,
              });
            }
          },
          onerror: (err: unknown) => {
            sendWsJson(clientWs, {
              error: err instanceof Error ? err.message : 'Error en transcripción en vivo.',
            });
          },
          onclose: () => {
            if (!closed && clientWs.readyState === 1) {
              clientWs.close();
            }
          },
        },
      });
    }

    clientWs.on('message', (raw) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (typeof msg.audio === 'string' && msg.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof msg.text === 'string' && msg.text.trim() && pathname === '/ws/live-voice') {
          session.sendRealtimeInput({ text: msg.text.trim() });
        }
      } catch {
        // ignore malformed frames
      }
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendWsJson(clientWs, { error: message });
    cleanup();
    if (clientWs.readyState === 1) {
      clientWs.close(1011, 'Gemini Live connection failed');
    }
  }
}

async function startServer() {
  const httpServer = createHttpServer(app);
  const liveWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (
        reqUrl.pathname === '/ws/live-voice' ||
        reqUrl.pathname === '/ws/live-translate' ||
        reqUrl.pathname === '/ws/live-transcribe'
      ) {
        liveWss.handleUpgrade(request, socket, head, (ws) => {
          void handleLiveWebSocket(ws, reqUrl.pathname, reqUrl.searchParams);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`OrdenaIA server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
