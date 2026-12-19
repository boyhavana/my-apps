import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkspaceFile } from '../types';
import {
  buildFileSemanticText,
  INTENT_PROTOTYPES,
  type ModelLoadStatus,
  type OpenSourceModelId,
  rankByCosineEmbeddings,
  type RankedSemanticHit,
} from '../utils/openSourceAi';

type PendingResolver = {
  resolve: (val: unknown) => void;
  reject: (err: Error) => void;
};

export function useOpenSourceModel() {
  const [selectedModelId, setSelectedModelId] = useState<OpenSourceModelId>('builtin');
  const [loadedModelId, setLoadedModelId] = useState<OpenSourceModelId | null>(null);
  const [status, setStatus] = useState<ModelLoadStatus>('idle');
  const [backend, setBackend] = useState<'webgpu' | 'wasm' | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef<Map<string, PendingResolver>>(new Map());
  const intentVectorsCacheRef = useRef<number[][] | null>(null);

  const rejectAllPending = useCallback((reason: string) => {
    for (const [, p] of pendingRef.current) {
      p.reject(new Error(reason));
    }
    pendingRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      rejectAllPending('Worker detenido');
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [rejectAllPending]);

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL('../workers/localModel.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as Record<string, unknown>;
      const type = String(msg.type || '');
      const requestId = typeof msg.requestId === 'string' ? msg.requestId : '';

      if (type === 'PROGRESS') {
        const pct = typeof msg.progress === 'number' ? msg.progress : 0;
        const file = typeof msg.file === 'string' ? msg.file : 'modelo';
        setProgressPct(pct);
        setProgressLabel(file);
        return;
      }

      const pending = requestId ? pendingRef.current.get(requestId) : undefined;
      if (!pending) return;
      pendingRef.current.delete(requestId);

      if (type === 'ERROR') {
        pending.reject(new Error(typeof msg.error === 'string' ? msg.error : 'Error en modelo IA abierto.'));
      } else {
        pending.resolve(msg);
      }
    };

    worker.onerror = (err) => {
      rejectAllPending(err.message || 'Error inesperado en el motor Web Worker.');
      setStatus('error');
      setErrorMessage(
        'No se pudo inicializar el motor WebAssembly/WebGPU del modelo. Puedes seguir usando el motor instantáneo.'
      );
    };

    workerRef.current = worker;
    return worker;
  }, [rejectAllPending]);

  const sendWorkerRequest = useCallback(
    <T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> => {
      const worker = ensureWorker();
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return new Promise<T>((resolve, reject) => {
        pendingRef.current.set(requestId, {
          resolve: (v) => resolve(v as T),
          reject,
        });
        worker.postMessage({ ...payload, requestId });
      });
    },
    [ensureWorker]
  );

  const loadModel = useCallback(
    async (modelId: Exclude<OpenSourceModelId, 'builtin'>): Promise<boolean> => {
      setSelectedModelId(modelId);
      setStatus('loading');
      setErrorMessage(null);
      setProgressPct(4);
      setProgressLabel('Inicializando entorno ONNX…');
      intentVectorsCacheRef.current = null;

      try {
        const res = await sendWorkerRequest<{ backend?: 'webgpu' | 'wasm' }>({
          type: 'LOAD',
          modelId,
        });
        setLoadedModelId(modelId);
        setBackend(res.backend || 'wasm');
        setStatus('ready');
        setProgressPct(100);
        setProgressLabel('');
        return true;
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'No se pudo descargar el modelo.';
        const friendly =
          /fetch|network|failed|offline|timeout|ERR_/i.test(raw)
            ? 'No se pudo descargar el modelo desde Hugging Face (sin acceso a red o bloqueado). El motor instantáneo sigue activo.'
            : raw;
        setStatus('error');
        setErrorMessage(friendly);
        setLoadedModelId(null);
        setBackend(null);
        return false;
      }
    },
    [sendWorkerRequest]
  );

  const selectModel = useCallback(
    (modelId: OpenSourceModelId) => {
      setSelectedModelId(modelId);
      setErrorMessage(null);
      if (modelId === 'builtin') {
        intentVectorsCacheRef.current = null;
        if (workerRef.current) {
          void sendWorkerRequest({ type: 'UNLOAD' }).catch(() => {});
        }
        setLoadedModelId(null);
        setBackend(null);
        setStatus('idle');
        setProgressPct(0);
        setProgressLabel('');
      } else if (loadedModelId !== modelId) {
        setStatus('idle');
        setProgressPct(0);
        setProgressLabel('');
      } else {
        setStatus('ready');
      }
    },
    [loadedModelId, sendWorkerRequest]
  );

  const semanticRankFiles = useCallback(
    async (query: string, files: WorkspaceFile[]): Promise<RankedSemanticHit[]> => {
      if (loadedModelId !== 'minilm' || status !== 'ready') return [];
      const docs = files.map((f) => ({
        key: `${f.id}:${f.name}:${f.folder}:${f.aiInfo?.identifiedTitle || ''}`,
        id: f.id,
        text: buildFileSemanticText(f),
      }));

      const res = await sendWorkerRequest<{
        queryEmbedding: number[];
        docs: Array<{ id: string; embedding: number[] }>;
      }>({
        type: 'EMBED_QUERY_AND_DOCS',
        query,
        docs,
      });

      return rankByCosineEmbeddings(res.queryEmbedding, res.docs, { minScore: 0.24, topK: 10 });
    },
    [loadedModelId, sendWorkerRequest, status]
  );

  const matchIntentWithEmbeddings = useCallback(
    async (query: string): Promise<{ command: string; label: string; score: number } | null> => {
      if (loadedModelId !== 'minilm' || status !== 'ready') return null;

      if (!intentVectorsCacheRef.current) {
        const res = await sendWorkerRequest<{ vectors: number[][] }>({
          type: 'EMBED_TEXTS',
          texts: INTENT_PROTOTYPES.map((p) => p.utterance),
        });
        intentVectorsCacheRef.current = res.vectors;
      }

      const queryRes = await sendWorkerRequest<{ vectors: number[][] }>({
        type: 'EMBED_TEXTS',
        texts: [query],
      });
      const qVec = queryRes.vectors[0] || [];
      const docs = INTENT_PROTOTYPES.map((p, idx) => ({
        id: String(idx),
        embedding: intentVectorsCacheRef.current?.[idx] || [],
      }));

      const hits = rankByCosineEmbeddings(qVec, docs, { minScore: 0.36, topK: 1 });
      if (hits.length === 0) return null;
      const proto = INTENT_PROTOTYPES[Number(hits[0].id)];
      return proto ? { command: proto.command, label: proto.label, score: hits[0].percent } : null;
    },
    [loadedModelId, sendWorkerRequest, status]
  );

  const generateReply = useCallback(
    async (messages: Array<{ role: 'system' | 'user'; content: string }>): Promise<string> => {
      if (loadedModelId !== 'smollm2' || status !== 'ready') {
        throw new Error('SmolLM2-135M no está cargado.');
      }
      const res = await sendWorkerRequest<{ text: string }>({
        type: 'GENERATE',
        messages,
      });
      return res.text || '';
    },
    [loadedModelId, sendWorkerRequest, status]
  );

  const classifyImageWithClip = useCallback(
    async (
      imageUrl: string,
      candidateLabels: string[]
    ): Promise<Array<{ label: string; score: number }>> => {
      if (loadedModelId !== 'clip' || status !== 'ready') {
        throw new Error('CLIP ViT-B/32 no está cargado.');
      }
      const res = await sendWorkerRequest<{ scores: Array<{ label: string; score: number }> }>({
        type: 'CLASSIFY_IMAGE',
        imageUrl,
        candidateLabels,
      });
      return res.scores || [];
    },
    [loadedModelId, sendWorkerRequest, status]
  );

  const transcribeAudioWithWhisper = useCallback(
    async (audioPcm: Float32Array): Promise<string> => {
      if (loadedModelId !== 'whisper' || status !== 'ready') {
        throw new Error('Whisper-Tiny no está cargado.');
      }
      const res = await sendWorkerRequest<{ text: string }>({
        type: 'TRANSCRIBE_AUDIO',
        audioPcm,
      });
      return res.text || '';
    },
    [loadedModelId, sendWorkerRequest, status]
  );

  return {
    selectedModelId,
    loadedModelId,
    status,
    backend,
    progressPct,
    progressLabel,
    errorMessage,
    selectModel,
    loadModel,
    semanticRankFiles,
    matchIntentWithEmbeddings,
    generateReply,
    classifyImageWithClip,
    transcribeAudioWithWhisper,
  };
}
