import { env, pipeline } from '@huggingface/transformers';
import { OPEN_SOURCE_MODELS, type OpenSourceModelId } from '../utils/openSourceAi';

env.allowLocalModels = false;
if (!self.crossOriginIsolated && env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

type ActiveModelId = Exclude<OpenSourceModelId, 'builtin'>;

type FeaturePipeline = (
  texts: string | string[],
  options?: { pooling?: 'mean' | 'cls' | 'none'; normalize?: boolean }
) => Promise<{ tolist: () => number[][] | number[] }>;

type TextGenPipeline = (
  messages: Array<{ role: string; content: string }>,
  options?: {
    max_new_tokens?: number;
    temperature?: number;
    do_sample?: boolean;
    repetition_penalty?: number;
  }
) => Promise<
  Array<{
    generated_text?: Array<{ role?: string; content?: string }> | string;
  }>
>;

type ZeroShotImagePipeline = (
  imageUrl: string,
  candidateLabels: string[]
) => Promise<Array<{ label: string; score: number }>>;

type AsrPipeline = (
  audio: Float32Array,
  options?: { language?: string; task?: string }
) => Promise<{ text?: string }>;

let loadedModelId: ActiveModelId | null = null;
let loadedBackend: 'webgpu' | 'wasm' = 'wasm';
let featureExtractor: FeaturePipeline | null = null;
let textGenerator: TextGenPipeline | null = null;
let imageClassifier: ZeroShotImagePipeline | null = null;
let speechRecognizer: AsrPipeline | null = null;
const docEmbeddingCache = new Map<string, number[]>();

async function detectPreferredDevice(): Promise<'webgpu' | 'wasm'> {
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown | null> } };
    if (nav?.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch {
    // WebGPU unavailable inside this browser context
  }
  return 'wasm';
}

function normalizeProgress(info: Record<string, unknown>): {
  file: string;
  progress: number;
  status: string;
} {
  const file = typeof info.file === 'string' ? info.file.split('/').pop() || info.file : 'modelo';
  const rawProgress = typeof info.progress === 'number' ? info.progress : 0;
  const status = typeof info.status === 'string' ? info.status : 'loading';
  return {
    file,
    progress: Math.max(0, Math.min(100, Math.round(rawProgress))),
    status,
  };
}

async function initModel(modelId: ActiveModelId, requestId: string) {
  const spec = OPEN_SOURCE_MODELS[modelId];
  if (!spec.hfModelId || !spec.task) {
    throw new Error('Modelo no compatible.');
  }

  featureExtractor = null;
  textGenerator = null;
  imageClassifier = null;
  speechRecognizer = null;
  docEmbeddingCache.clear();
  loadedModelId = null;

  const preferred = await detectPreferredDevice();
  const candidates: Array<'webgpu' | 'wasm'> =
    preferred === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'];

  let lastError: unknown = null;
  for (const device of candidates) {
    try {
      const onProgress = (info: Record<string, unknown>) => {
        const p = normalizeProgress(info);
        self.postMessage({
          type: 'PROGRESS',
          requestId,
          modelId,
          file: p.file,
          progress: p.progress,
          status: p.status,
        });
      };

      const pipeFactory = pipeline as unknown as (
        task: string,
        model: string,
        opts: Record<string, unknown>
      ) => Promise<unknown>;

      if (spec.task === 'feature-extraction') {
        featureExtractor = (await pipeFactory(spec.task, spec.hfModelId, {
          device,
          dtype: spec.dtype || 'q8',
          progress_callback: onProgress,
        })) as FeaturePipeline;
      } else if (spec.task === 'zero-shot-image-classification') {
        imageClassifier = (await pipeFactory(spec.task, spec.hfModelId, {
          device,
          dtype: spec.dtype || 'q8',
          progress_callback: onProgress,
        })) as ZeroShotImagePipeline;
      } else if (spec.task === 'automatic-speech-recognition') {
        speechRecognizer = (await pipeFactory(spec.task, spec.hfModelId, {
          device,
          dtype: spec.dtype || 'q8',
          progress_callback: onProgress,
        })) as AsrPipeline;
      } else {
        textGenerator = (await pipeFactory(spec.task, spec.hfModelId, {
          device,
          dtype: spec.dtype || 'q4',
          progress_callback: onProgress,
        })) as TextGenPipeline;
      }

      loadedModelId = modelId;
      loadedBackend = device;
      self.postMessage({
        type: 'LOADED',
        requestId,
        modelId,
        backend: device,
      });
      return;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('No se pudo cargar el modelo abierto.');
}

async function computeEmbeddings(texts: string[]): Promise<number[][]> {
  if (!featureExtractor) {
    throw new Error('El modelo de embeddings no está cargado.');
  }
  const out = await featureExtractor(texts, { pooling: 'mean', normalize: true });
  const raw = out.tolist();
  if (Array.isArray(raw) && typeof raw[0] === 'number') {
    return [raw as number[]];
  }
  return raw as number[][];
}

self.addEventListener('message', async (event: MessageEvent) => {
  const msg = event.data as {
    type: string;
    requestId: string;
    modelId?: ActiveModelId;
    query?: string;
    docs?: Array<{ key: string; id: string; text: string }>;
    texts?: string[];
    messages?: Array<{ role: string; content: string }>;
    imageUrl?: string;
    candidateLabels?: string[];
    audioPcm?: Float32Array;
  };

  const { type, requestId } = msg;

  try {
    if (type === 'LOAD' && msg.modelId) {
      await initModel(msg.modelId, requestId);
      return;
    }

    if (type === 'UNLOAD') {
      featureExtractor = null;
      textGenerator = null;
      imageClassifier = null;
      speechRecognizer = null;
      docEmbeddingCache.clear();
      loadedModelId = null;
      self.postMessage({ type: 'UNLOADED', requestId });
      return;
    }

    if (type === 'EMBED_QUERY_AND_DOCS') {
      if (loadedModelId !== 'minilm' || !featureExtractor) {
        throw new Error('all-MiniLM-L6-v2 no está cargado.');
      }
      const query = msg.query || '';
      const docs = msg.docs || [];

      const [queryVec] = await computeEmbeddings([query]);
      const missing = docs.filter((d) => !docEmbeddingCache.has(d.key));
      if (missing.length > 0) {
        const missingVecs = await computeEmbeddings(missing.map((d) => d.text));
        missing.forEach((d, idx) => {
          docEmbeddingCache.set(d.key, missingVecs[idx] || []);
        });
      }

      const embeddedDocs = docs.map((d) => ({
        id: d.id,
        embedding: docEmbeddingCache.get(d.key) || [],
      }));

      self.postMessage({
        type: 'EMBED_RESULT',
        requestId,
        queryEmbedding: queryVec,
        docs: embeddedDocs,
        backend: loadedBackend,
      });
      return;
    }

    if (type === 'EMBED_TEXTS') {
      if (loadedModelId !== 'minilm' || !featureExtractor) {
        throw new Error('all-MiniLM-L6-v2 no está cargado.');
      }
      const vectors = await computeEmbeddings(msg.texts || []);
      self.postMessage({
        type: 'EMBED_TEXTS_RESULT',
        requestId,
        vectors,
        backend: loadedBackend,
      });
      return;
    }

    if (type === 'CLASSIFY_IMAGE') {
      if (loadedModelId !== 'clip' || !imageClassifier) {
        throw new Error('CLIP ViT-B/32 no está cargado.');
      }
      if (!msg.imageUrl || !msg.candidateLabels?.length) {
        throw new Error('Falta la imagen o las etiquetas candidatas.');
      }
      const scores = await imageClassifier(msg.imageUrl, msg.candidateLabels);
      self.postMessage({
        type: 'CLASSIFY_IMAGE_RESULT',
        requestId,
        scores,
        backend: loadedBackend,
      });
      return;
    }

    if (type === 'TRANSCRIBE_AUDIO') {
      if (loadedModelId !== 'whisper' || !speechRecognizer) {
        throw new Error('Whisper-Tiny no está cargado.');
      }
      if (!msg.audioPcm || msg.audioPcm.length === 0) {
        throw new Error('Audio vacío para transcripción.');
      }
      const res = await speechRecognizer(msg.audioPcm, {
        language: 'spanish',
        task: 'transcribe',
      });
      self.postMessage({
        type: 'TRANSCRIBE_RESULT',
        requestId,
        text: (res?.text || '').trim(),
        backend: loadedBackend,
      });
      return;
    }

    if (type === 'GENERATE') {
      if (loadedModelId !== 'smollm2' || !textGenerator) {
        throw new Error('SmolLM2-135M no está cargado.');
      }
      const result = await textGenerator(msg.messages || [], {
        max_new_tokens: 140,
        temperature: 0.35,
        do_sample: true,
        repetition_penalty: 1.15,
      });

      const first = result?.[0]?.generated_text;
      let text = '';
      if (Array.isArray(first)) {
        text = String(first[first.length - 1]?.content || '');
      } else if (typeof first === 'string') {
        text = first;
      }

      self.postMessage({
        type: 'GENERATE_RESULT',
        requestId,
        text,
        backend: loadedBackend,
      });
      return;
    }
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      requestId,
      error: err instanceof Error ? err.message : 'Error ejecutando el modelo local.',
    });
  }
});
