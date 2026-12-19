import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  AudioLines,
  Check,
  CheckSquare,
  Copy,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { WorkspaceFile } from '../types';
import { formatBytes } from '../utils/fileEngine';
import type { ParsedFileDecision } from '../utils/geminiHelpers';
import { useGeminiLiveSession } from '../hooks/useGeminiLiveSession';
import { FileMediaThumb } from './FileMediaThumb';

export type StudioSubTab = 'decision' | 'docs' | 'embeddings' | 'live_voice' | 'transcribe';

export interface DecisionBatchEntry {
  id: string;
  decision: ParsedFileDecision;
}

interface VoiceOption {
  id: string;
  displayName: string;
  languageCode?: string;
  gender?: string;
}

interface DocumentAnalysisPayload {
  interactionId: string;
  filename: string;
  mimeType: string;
  analysis: {
    title: string;
    summary: string;
    keyPoints: string[];
    structuredFields: Array<{ label: string; value: string }>;
    answer?: string;
    suggestedFilename: string;
    suggestedFolder: string;
  };
}

interface GeminiStudioViewProps {
  files: WorkspaceFile[];
  initialSubTab?: StudioSubTab;
  onInspectFile: (file: WorkspaceFile) => void;
  onQuarantineFiles: (fileIds: string[], reason: string) => Promise<void> | void;
  onEmbeddingMatchesInExplorer?: (query: string, matches: Array<{ id: string; score: number }>) => void;
}

const DEFAULT_VOICES: VoiceOption[] = [
  { id: 'Zephyr', displayName: 'Zephyr (Natural)' },
  { id: 'Kore', displayName: 'Kore (Clara)' },
  { id: 'Puck', displayName: 'Puck (Dinámica)' },
  { id: 'Charon', displayName: 'Charon (Profunda)' },
  { id: 'Fenrir', displayName: 'Fenrir (Firme)' },
];

const TARGET_LANGUAGES = [
  { code: 'es', label: 'Español (es)' },
  { code: 'en', label: 'Inglés (en)' },
  { code: 'tr', label: 'Turco (tr)' },
  { code: 'fr', label: 'Francés (fr)' },
  { code: 'de', label: 'Alemán (de)' },
  { code: 'pt', label: 'Portugués (pt)' },
  { code: 'it', label: 'Italiano (it)' },
  { code: 'ja', label: 'Japonés (ja)' },
];

const ACTION_BADGE_MAP: Record<
  ParsedFileDecision['recommendedAction'],
  { label: string; cls: string }
> = {
  quarantine: { label: 'Cuarentena', cls: 'bg-danger-soft text-danger border-danger/30' },
  archive: { label: 'Archivar', cls: 'bg-accent-soft text-accent border-accent/30' },
  rename: { label: 'Renombrar', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  keep: { label: 'Conservar', cls: 'bg-success-soft text-success border-success/30' },
};

export function GeminiStudioView({
  files,
  initialSubTab = 'decision',
  onInspectFile,
  onQuarantineFiles,
  onEmbeddingMatchesInExplorer,
}: GeminiStudioViewProps) {
  const [subTab, setSubTab] = useState<StudioSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const activeFiles = useMemo(() => files.filter((f) => !f.trashedAt), [files]);
  const fileMap = useMemo(() => new Map(activeFiles.map((f) => [f.id, f])), [activeFiles]);

  // --- 1. Decision 2 state ---
  const [decisionScope, setDecisionScope] = useState<'all' | 'root' | 'candidates' | 'docs_media'>('all');
  const [isRunningDecision, setIsRunningDecision] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionResults, setDecisionResults] = useState<DecisionBatchEntry[]>([]);

  // --- 2. Document analyzer (Helium) state ---
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docInitialQuestion, setDocInitialQuestion] = useState('');
  const [isAnalyzingDoc, setIsAnalyzingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docAnalysis, setDocAnalysis] = useState<DocumentAnalysisPayload | null>(null);
  const [docFollowUpInput, setDocFollowUpInput] = useState('');
  const [isAskingFollowUp, setIsAskingFollowUp] = useState(false);
  const [docQaHistory, setDocQaHistory] = useState<Array<{ q: string; a: string }>>([]);

  // --- 3. Embedding 2 state ---
  const embedFileInputRef = useRef<HTMLInputElement | null>(null);
  const [embedQuery, setEmbedQuery] = useState('');
  const [embedMediaRef, setEmbedMediaRef] = useState<{
    name: string;
    mimeType: string;
    data: string;
  } | null>(null);
  const [isEmbedding, setIsEmbedding] = useState(false);
  const [embedError, setEmbedError] = useState<string | null>(null);
  const [embedResults, setEmbedResults] = useState<Array<{ file: WorkspaceFile; score: number }>>([]);

  // --- 4. Live Voice & Live Translate state ---
  const live = useGeminiLiveSession();
  const [liveModeChoice, setLiveModeChoice] = useState<'voice' | 'translate'>('voice');
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [selectedVoice, setSelectedVoice] = useState('Zephyr');
  const [translateTargetLang, setTranslateTargetLang] = useState('es');
  const [translateVoice, setTranslateVoice] = useState('mirror');
  const [liveTextDraft, setLiveTextDraft] = useState('');

  // --- 5. Audio Transcribe (File + Live) state ---
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [isTranscribingFile, setIsTranscribingFile] = useState(false);
  const [transcribeFileError, setTranscribeFileError] = useState<string | null>(null);
  const [fileTranscript, setFileTranscript] = useState('');
  const [liveTranscribeLang, setLiveTranscribeLang] = useState('');
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/live/voices')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { voices?: VoiceOption[] } | null) => {
        if (active && Array.isArray(data?.voices) && data.voices.length > 0) {
          setVoices(data.voices);
        }
      })
      .catch(() => {
        // retain built-in preset voice list
      });
    return () => {
      active = false;
    };
  }, []);

  // --- Handlers: Decision 2 ---
  const decisionCandidates = useMemo(() => {
    if (decisionScope === 'root') {
      return activeFiles.filter((f) => !f.folder).slice(0, 20);
    }
    if (decisionScope === 'candidates') {
      return activeFiles
        .filter((f) => f.isJunk || f.visualQuality?.isBlurry || f.visualQuality?.isScreenshot)
        .slice(0, 20);
    }
    if (decisionScope === 'docs_media') {
      return activeFiles
        .filter((f) => f.category === 'Documentos' || f.category === 'Imágenes' || f.category === 'Audio')
        .slice(0, 20);
    }
    return activeFiles.slice(0, 20);
  }, [activeFiles, decisionScope]);

  const handleRunDecisionTriage = async () => {
    if (decisionCandidates.length === 0) return;
    setIsRunningDecision(true);
    setDecisionError(null);
    try {
      const res = await fetch('/api/ai/decision-triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: decisionCandidates.map((f) => ({
            id: f.id,
            name: f.name,
            folder: f.folder,
            category: f.category,
            extension: f.extension,
            sizeBytes: f.sizeBytes,
            lastModified: f.lastModified,
            isJunk: f.isJunk,
            note: f.note,
            visualQuality: f.visualQuality,
            mediaMeta: f.mediaMeta,
          })),
        }),
      });
      const data = (await res.json()) as { results?: DecisionBatchEntry[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo completar el triaje con Decision 2.');
      }
      setDecisionResults(data.results ?? []);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Error al ejecutar Decision 2.');
    } finally {
      setIsRunningDecision(false);
    }
  };

  const quarantineSuggestedIds = useMemo(
    () =>
      decisionResults
        .filter((r) => r.decision.recommendedAction === 'quarantine' && fileMap.has(r.id))
        .map((r) => r.id),
    [decisionResults, fileMap]
  );

  // --- Handlers: Document Analyzer ---
  const handleAnalyzeDocument = async () => {
    if (!docFile) {
      setDocError('Selecciona primero un archivo PDF, Word (.docx), Excel (.xlsx) o PowerPoint (.pptx).');
      return;
    }
    setIsAnalyzingDoc(true);
    setDocError(null);
    setDocQaHistory([]);
    try {
      const formData = new FormData();
      formData.append('file', docFile);
      if (docInitialQuestion.trim()) {
        formData.append('question', docInitialQuestion.trim());
      }
      const res = await fetch('/api/ai/analyze-document', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as DocumentAnalysisPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo analizar el documento.');
      }
      setDocAnalysis(data);
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Error al analizar el documento.');
    } finally {
      setIsAnalyzingDoc(false);
    }
  };

  const handleAskDocFollowUp = async () => {
    const q = docFollowUpInput.trim();
    if (!q || !docAnalysis?.interactionId) return;
    setIsAskingFollowUp(true);
    setDocError(null);
    try {
      const res = await fetch('/api/ai/analyze-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previousInteractionId: docAnalysis.interactionId,
          question: q,
        }),
      });
      const data = (await res.json()) as { interactionId?: string; answer?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo responder la pregunta sobre el documento.');
      }
      setDocQaHistory((prev) => [...prev, { q, a: data.answer || '' }]);
      if (data.interactionId) {
        setDocAnalysis((prev) => (prev ? { ...prev, interactionId: data.interactionId! } : prev));
      }
      setDocFollowUpInput('');
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Error en la consulta.');
    } finally {
      setIsAskingFollowUp(false);
    }
  };

  // --- Handlers: Embedding 2 ---
  const handleSelectEmbedMedia = async (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setEmbedMediaRef({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          data: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunEmbeddingMatch = async () => {
    if (!embedQuery.trim() && !embedMediaRef) {
      setEmbedError('Escribe una descripción o adjunta una imagen/audio de referencia.');
      return;
    }
    setIsEmbedding(true);
    setEmbedError(null);
    try {
      const candidates = activeFiles.slice(0, 60).map((f) => ({
        id: f.id,
        text: [
          f.name,
          f.folder ? `Carpeta: ${f.folder}` : 'Raíz',
          `Categoría: ${f.category}`,
          f.aiInfo?.identifiedTitle,
          f.aiInfo?.summary,
          f.aiInfo?.tags?.join(', '),
          f.mediaMeta?.artist,
          f.mediaMeta?.album,
          f.mediaMeta?.title,
          f.mediaMeta?.genre,
          f.mediaMeta?.cameraModel,
          f.textSnippet,
          f.transcript,
          f.note,
        ]
          .filter(Boolean)
          .join(' · '),
        media:
          f.thumbnailUrl && f.thumbnailUrl.startsWith('data:image/')
            ? {
                data: f.thumbnailUrl,
                mimeType: f.thumbnailUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg',
              }
            : undefined,
      }));

      const res = await fetch('/api/ai/embed-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: embedQuery.trim(),
          queryMedia: embedMediaRef
            ? { data: embedMediaRef.data, mimeType: embedMediaRef.mimeType }
            : undefined,
          candidates,
          topK: 15,
          minScore: 0.2,
        }),
      });
      const data = (await res.json()) as {
        matches?: Array<{ id: string; score: number }>;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo ejecutar la búsqueda con Embedding 2.');
      }

      const matched = (data.matches ?? [])
        .map((m) => {
          const f = fileMap.get(m.id);
          return f ? { file: f, score: m.score } : null;
        })
        .filter((x): x is { file: WorkspaceFile; score: number } => x !== null);

      setEmbedResults(matched);
      if (onEmbeddingMatchesInExplorer && data.matches) {
        onEmbeddingMatchesInExplorer(embedQuery.trim() || embedMediaRef?.name || 'Embedding 2', data.matches);
      }
    } catch (err) {
      setEmbedError(err instanceof Error ? err.message : 'Error al buscar similitudes.');
    } finally {
      setIsEmbedding(false);
    }
  };

  // --- Handlers: File Audio Transcribe ---
  const handleTranscribeAudioFile = async () => {
    if (!audioFile) {
      setTranscribeFileError('Selecciona un archivo de audio (.mp3, .wav, .webm, .ogg, .m4a o .flac).');
      return;
    }
    setIsTranscribingFile(true);
    setTranscribeFileError(null);
    try {
      const formData = new FormData();
      formData.append('file', audioFile);
      const res = await fetch('/api/ai/transcribe-file', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { transcript?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo transcribir el archivo de audio.');
      }
      setFileTranscript(data.transcript || '');
    } catch (err) {
      setTranscribeFileError(err instanceof Error ? err.message : 'Error al transcribir audio.');
    } finally {
      setIsTranscribingFile(false);
    }
  };

  const liveWorkspaceContext = useMemo(() => {
    const counts = activeFiles.reduce<Record<string, number>>((acc, f) => {
      acc[f.category] = (acc[f.category] || 0) + 1;
      return acc;
    }, {});
    const summary = Object.entries(counts)
      .map(([cat, n]) => `${cat}: ${n}`)
      .join(', ');
    return `Eres el asistente de voz en tiempo real de OrdenaIA para Windows. En la carpeta actual hay ${activeFiles.length} archivos (${summary}). Responde en español con claridad y brevedad.`;
  }, [activeFiles]);

  const TABS: Array<{ id: StudioSubTab; label: string; icon: typeof Sparkles }> = [
    { id: 'decision', label: 'Triaje Decision 2', icon: CheckSquare },
    { id: 'docs', label: 'Documentos', icon: FileText },
    { id: 'embeddings', label: 'Búsqueda Vectorial', icon: Search },
    { id: 'live_voice', label: 'Voz y Traducción', icon: Languages },
    { id: 'transcribe', label: 'Transcripción', icon: Mic },
  ];

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="bg-surface border border-line rounded-lg p-2 flex flex-wrap gap-1.5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              aria-pressed={active}
              className={`h-9 px-3.5 rounded-md text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#0067C0] text-white'
                  : 'text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. DECISION 2 TRIAGE */}
      {subTab === 'decision' && (
        <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-ink">
                Clasificación y puntuación calibrada (Gemini Decision 2)
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Evalúa probabilidad de basura/temporal, acción recomendada, ámbito y puntuación de prioridad sin tokens generados.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Lote a evaluar con Decision 2"
                value={decisionScope}
                onChange={(e) =>
                  setDecisionScope(e.target.value as 'all' | 'root' | 'candidates' | 'docs_media')
                }
                className="h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
              >
                <option value="all">Primeros 20 archivos ({Math.min(20, activeFiles.length)})</option>
                <option value="root">Solo carpeta raíz</option>
                <option value="candidates">Temporales / borrosas / capturas</option>
                <option value="docs_media">Documentos, imágenes y audio</option>
              </select>
              <button
                type="button"
                disabled={isRunningDecision || decisionCandidates.length === 0}
                onClick={handleRunDecisionTriage}
                className="h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center gap-2 cursor-pointer"
              >
                {isRunningDecision ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckSquare className="w-3.5 h-3.5" />
                )}
                {isRunningDecision ? 'Evaluando…' : `Evaluar ${decisionCandidates.length} archivos`}
              </button>
            </div>
          </div>

          {decisionError && (
            <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{decisionError}</span>
            </div>
          )}

          {decisionResults.length > 0 && (
            <div className="space-y-3">
              {quarantineSuggestedIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-md bg-surface-hover border border-line">
                  <span className="text-xs text-ink">
                    Decision 2 marcó <strong>{quarantineSuggestedIds.length}</strong> archivo(s) para cuarentena reversible.
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void onQuarantineFiles(
                        quarantineSuggestedIds,
                        `Triaje Decision 2 (${quarantineSuggestedIds.length} archivo(s))`
                      )
                    }
                    className="h-8 px-3 bg-danger text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Mover sugeridos a cuarentena
                  </button>
                </div>
              )}

              <div className="overflow-x-auto border border-line rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-surface-subtle border-b border-line text-ink-muted">
                      <th className="py-2.5 px-3 font-medium">Archivo</th>
                      <th className="py-2.5 px-3 font-medium">Acción</th>
                      <th className="py-2.5 px-3 font-medium">Prioridad</th>
                      <th className="py-2.5 px-3 font-medium">P(Temporal)</th>
                      <th className="py-2.5 px-3 font-medium">Ámbito</th>
                      <th className="py-2.5 px-3 font-medium text-right">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {decisionResults.map(({ id, decision }) => {
                      const f = fileMap.get(id);
                      if (!f) return null;
                      const badge = ACTION_BADGE_MAP[decision.recommendedAction];
                      return (
                        <tr key={id} className="hover:bg-surface-hover">
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-ink truncate max-w-[230px]" title={f.name}>
                              {f.name}
                            </div>
                            <div className="text-[11px] text-ink-subtle truncate max-w-[230px]">
                              {f.folder || 'Raíz'} · {formatBytes(f.sizeBytes)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-medium ${badge.cls}`}
                            >
                              {badge.label} ({Math.round(decision.actionConfidence * 100)}%)
                            </span>
                          </td>
                          <td className="py-2.5 px-3 min-w-[160px]">
                            <div className="flex items-center gap-2">
                              <div className="w-20 h-1.5 bg-surface-subtle rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#0067C0]"
                                  style={{ width: `${decision.priorityNormalizedPct}%` }}
                                />
                              </div>
                              <span className="font-mono tabular-nums text-ink">
                                {decision.priorityNormalizedPct}%
                              </span>
                            </div>
                            <div className="text-[11px] text-ink-subtle truncate max-w-[220px]" title={decision.priorityLabel}>
                              {decision.priorityLabel}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-ink">
                            {Math.round(decision.isJunkProbability * 100)}%
                          </td>
                          <td className="py-2.5 px-3 capitalize text-ink-muted">
                            {decision.scopeChoice}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onInspectFile(f)}
                              className="text-xs font-medium text-accent hover:underline cursor-pointer"
                            >
                              Ver
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {decisionResults.length === 0 && !isRunningDecision && (
            <div className="border border-dashed border-line rounded-md p-6 text-center text-xs text-ink-subtle">
              Pulsa <strong>Evaluar archivos</strong> para obtener probabilidades calibradas con Gemini Decision 2.
            </div>
          )}
        </section>
      )}

      {/* 2. DOCUMENT ANALYZER (HELIUM) */}
      {subTab === 'docs' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-display font-semibold text-ink">
                Analizar PDF, Word, Excel y PowerPoint
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Sube archivos <code>.pdf</code>, <code>.docx</code>, <code>.xlsx</code> o <code>.pptx</code> (hasta 25 MB) para resumir, extraer campos estructurados y consultar su contenido con Gemini Helium.
              </p>
            </div>

            <input
              ref={docInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0] ?? null;
                setDocFile(picked);
                setDocError(null);
              }}
            />

            <button
              type="button"
              onClick={() => docInputRef.current?.click()}
              className="w-full border border-dashed border-line hover:border-accent rounded-lg p-5 text-center bg-surface-subtle hover:bg-surface-hover transition-colors cursor-pointer"
            >
              <Upload className="w-6 h-6 text-accent mx-auto mb-2" />
              <div className="text-xs font-semibold text-ink">
                {docFile ? docFile.name : 'Seleccionar PDF, DOCX, XLSX o PPTX'}
              </div>
              <div className="text-[11px] text-ink-subtle mt-1">
                {docFile
                  ? `${formatBytes(docFile.size)} · Listo para analizar`
                  : 'Archivos > 8 MB usan Files API automáticamente'}
              </div>
            </button>

            <div className="space-y-1.5">
              <label htmlFor="doc-initial-q" className="text-xs font-medium text-ink block">
                Pregunta o enfoque inicial (opcional)
              </label>
              <input
                id="doc-initial-q"
                type="text"
                value={docInitialQuestion}
                onChange={(e) => setDocInitialQuestion(e.target.value)}
                placeholder="Ej. Extrae importes totales, fechas límite y responsables"
                className="w-full h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
              />
            </div>

            <button
              type="button"
              disabled={!docFile || isAnalyzingDoc}
              onClick={() => void handleAnalyzeDocument()}
              className="w-full h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer"
            >
              {isAnalyzingDoc ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              {isAnalyzingDoc ? 'Analizando documento…' : 'Analizar con Gemini Helium'}
            </button>

            {docError && (
              <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{docError}</span>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-4">
            {docAnalysis ? (
              <>
                <div className="border-b border-line pb-3">
                  <div className="text-[11px] font-mono text-ink-subtle">{docAnalysis.filename}</div>
                  <h3 className="text-base font-display font-semibold text-ink mt-0.5">
                    {docAnalysis.analysis.title || docAnalysis.filename}
                  </h3>
                  <p className="text-xs text-ink leading-relaxed mt-2">
                    {docAnalysis.analysis.summary}
                  </p>
                </div>

                {docAnalysis.analysis.keyPoints?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-ink">Puntos clave</div>
                    <ul className="space-y-1 text-xs text-ink-muted list-disc pl-4">
                      {docAnalysis.analysis.keyPoints.map((pt, idx) => (
                        <li key={idx}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {docAnalysis.analysis.structuredFields?.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-ink">Datos estructurados</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {docAnalysis.analysis.structuredFields.map((field, idx) => (
                        <div key={idx} className="p-2.5 rounded-md bg-surface-subtle border border-line">
                          <div className="text-[11px] text-ink-subtle">{field.label}</div>
                          <div className="text-xs font-medium text-ink mt-0.5">{field.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-md bg-surface-hover border border-line text-xs flex flex-wrap gap-4">
                  <div>
                    <span className="text-ink-subtle">Nombre sugerido: </span>
                    <span className="font-mono text-ink">{docAnalysis.analysis.suggestedFilename}</span>
                  </div>
                  <div>
                    <span className="text-ink-subtle">Carpeta Windows: </span>
                    <span className="font-mono text-ink">{docAnalysis.analysis.suggestedFolder}</span>
                  </div>
                </div>

                {docAnalysis.analysis.answer && (
                  <div className="p-3 rounded-md bg-accent-soft border border-accent/20 text-xs text-ink">
                    <strong>Respuesta inicial:</strong> {docAnalysis.analysis.answer}
                  </div>
                )}

                {/* Grounded follow-up Q&A */}
                <div className="border-t border-line pt-3 space-y-2.5">
                  <div className="text-xs font-semibold text-ink">Preguntas sobre este archivo</div>
                  {docQaHistory.map((turn, idx) => (
                    <div key={idx} className="space-y-1 text-xs">
                      <div className="font-medium text-accent">Tú: {turn.q}</div>
                      <div className="p-2.5 rounded-md bg-surface-subtle border border-line text-ink leading-relaxed">
                        {turn.a}
                      </div>
                    </div>
                  ))}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAskDocFollowUp();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={docFollowUpInput}
                      onChange={(e) => setDocFollowUpInput(e.target.value)}
                      placeholder="Pregunta un dato concreto del documento…"
                      className="flex-1 h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
                    />
                    <button
                      type="submit"
                      disabled={isAskingFollowUp || !docFollowUpInput.trim()}
                      className="h-9 px-3.5 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                    >
                      {isAskingFollowUp ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      Consultar
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-xs text-ink-subtle p-6">
                <FileText className="w-8 h-8 mb-2 text-ink-subtle/70" />
                Sube cualquier documento PDF u Office a la izquierda para ver su resumen estructurado y hacerle preguntas.
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3. EMBEDDING 2 VECTOR SEARCH */}
      {subTab === 'embeddings' && (
        <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-display font-semibold text-ink">
              Búsqueda y emparejamiento multimodal (Gemini Embedding 2)
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Calcula embeddings vectoriales en el servidor y ordena los archivos por similitud coseno usando texto o una imagen/audio de referencia.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={embedQuery}
              onChange={(e) => setEmbedQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRunEmbeddingMatch();
              }}
              placeholder="Ej. arquitectura modernista en Barcelona, presupuesto vivienda, rock progresivo 1973"
              className="flex-1 h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
            />
            <input
              ref={embedFileInputRef}
              type="file"
              accept="image/*,audio/*"
              className="hidden"
              onChange={(e) => void handleSelectEmbedMedia(e.target.files?.[0] ?? null)}
            />
            <button
              type="button"
              onClick={() => embedFileInputRef.current?.click()}
              className="h-9 px-3 bg-surface-subtle hover:bg-surface-hover border border-line text-xs font-medium text-ink rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-accent" />
              {embedMediaRef ? embedMediaRef.name : 'Referencia imagen/audio'}
            </button>
            {embedMediaRef && (
              <button
                type="button"
                onClick={() => setEmbedMediaRef(null)}
                className="h-9 px-2.5 border border-line rounded-md text-xs text-ink-muted hover:text-ink cursor-pointer"
              >
                Quitar ref.
              </button>
            )}
            <button
              type="button"
              disabled={isEmbedding}
              onClick={() => void handleRunEmbeddingMatch()}
              className="h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {isEmbedding ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              {isEmbedding ? 'Calculando vectores…' : 'Buscar similitud'}
            </button>
          </div>

          {embedError && (
            <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{embedError}</span>
            </div>
          )}

          {embedResults.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {embedResults.map(({ file, score }) => (
                <div
                  key={file.id}
                  className="p-3 rounded-lg border border-line bg-surface-subtle flex items-center gap-3"
                >
                  <FileMediaThumb file={file} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-ink truncate" title={file.name}>
                      {file.name}
                    </div>
                    <div className="text-[11px] text-ink-subtle truncate">
                      {file.folder || 'Raíz'} · {file.category}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono font-semibold text-accent">
                        Similitud {Math.round(score * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectFile(file)}
                        className="text-[11px] font-medium text-ink hover:text-accent flex items-center gap-1 cursor-pointer"
                      >
                        Abrir <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !isEmbedding && (
              <div className="border border-dashed border-line rounded-md p-6 text-center text-xs text-ink-subtle">
                Escribe una consulta o adjunta un archivo multimedia para emparejar con tus archivos usando <code>gemini-embedding-2</code>.
              </div>
            )
          )}
        </section>
      )}

      {/* 4. LIVE VOICE & LIVE TRANSLATION */}
      {subTab === 'live_voice' && (
        <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-semibold text-ink">
                Conversación por voz y traducción simultánea en vivo
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Audio bidireccional en tiempo real mediante Gemini Live API (16 kHz micrófono / 24 kHz respuesta).
              </p>
            </div>
            <div className="flex bg-surface-subtle p-1 rounded-md border border-line">
              <button
                type="button"
                onClick={() => {
                  if (live.status === 'active') live.stopSession();
                  setLiveModeChoice('voice');
                }}
                className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                  liveModeChoice === 'voice'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Voz (Gemini 4 Live)
              </button>
              <button
                type="button"
                onClick={() => {
                  if (live.status === 'active') live.stopSession();
                  setLiveModeChoice('translate');
                }}
                className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer ${
                  liveModeChoice === 'translate'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                Traductor en vivo
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 p-3 rounded-md bg-surface-subtle border border-line">
            {liveModeChoice === 'voice' ? (
              <label className="text-xs text-ink flex items-center gap-2">
                <span>Voz:</span>
                <select
                  value={selectedVoice}
                  onChange={(e) => setSelectedVoice(e.target.value)}
                  disabled={live.status === 'active' || live.status === 'connecting'}
                  className="h-8 px-2.5 bg-surface border border-line rounded-md text-xs text-ink"
                >
                  {voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.displayName}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label className="text-xs text-ink flex items-center gap-2">
                  <span>Traducir al:</span>
                  <select
                    value={translateTargetLang}
                    onChange={(e) => setTranslateTargetLang(e.target.value)}
                    disabled={live.status === 'active' || live.status === 'connecting'}
                    className="h-8 px-2.5 bg-surface border border-line rounded-md text-xs text-ink"
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-ink flex items-center gap-2">
                  <span>Voz salida:</span>
                  <select
                    value={translateVoice}
                    onChange={(e) => setTranslateVoice(e.target.value)}
                    disabled={live.status === 'active' || live.status === 'connecting'}
                    className="h-8 px-2.5 bg-surface border border-line rounded-md text-xs text-ink"
                  >
                    <option value="mirror">Reflejar voz del hablante</option>
                    {voices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.displayName}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            <div className="flex-1" />

            {live.status === 'active' || live.status === 'connecting' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => live.setMicMuted((m) => !m)}
                  className="h-9 px-3 bg-surface border border-line rounded-md text-xs font-medium text-ink flex items-center gap-1.5 cursor-pointer"
                >
                  {live.micMuted ? <MicOff className="w-3.5 h-3.5 text-danger" /> : <Mic className="w-3.5 h-3.5 text-success" />}
                  {live.micMuted ? 'Reactivar micro' : 'Silenciar micro'}
                </button>
                <button
                  type="button"
                  onClick={live.stopSession}
                  className="h-9 px-4 bg-danger text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Detener sesión
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  void live.startSession(
                    liveModeChoice === 'voice'
                      ? {
                          mode: 'voice',
                          voice: selectedVoice,
                          system: liveWorkspaceContext,
                        }
                      : {
                          mode: 'translate',
                          targetLang: translateTargetLang,
                          voice: translateVoice,
                        }
                  )
                }
                className="h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-2 cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
                {liveModeChoice === 'voice' ? 'Iniciar conversación' : 'Iniciar traducción en vivo'}
              </button>
            )}
          </div>

          {live.error && (
            <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{live.error}</span>
            </div>
          )}

          <div className="border border-line rounded-md bg-surface-subtle p-4 min-h-[220px] max-h-[340px] overflow-y-auto space-y-2.5">
            {live.items.length === 0 ? (
              <div className="text-center text-xs text-ink-subtle py-10">
                {live.status === 'active'
                  ? 'Sesión activa. Habla por tu micrófono…'
                  : 'Pulsa el botón superior para conectar tu micrófono en tiempo real.'}
              </div>
            ) : (
              live.items.map((item) => (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-md text-xs leading-relaxed ${
                    item.role === 'user'
                      ? 'bg-surface border border-line text-ink'
                      : 'bg-accent-soft border border-accent/20 text-ink'
                  }`}
                >
                  <span className="font-semibold text-[11px] uppercase tracking-wide text-ink-subtle mr-2">
                    {item.role === 'user'
                      ? 'Tú:'
                      : item.role === 'translation'
                        ? 'Traducción:'
                        : 'Gemini:'}
                  </span>
                  {item.text}
                </div>
              ))
            )}
          </div>

          {liveModeChoice === 'voice' && live.status === 'active' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!liveTextDraft.trim()) return;
                live.sendTextTurn(liveTextDraft);
                setLiveTextDraft('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={liveTextDraft}
                onChange={(e) => setLiveTextDraft(e.target.value)}
                placeholder="También puedes escribir un mensaje durante la llamada…"
                className="flex-1 h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
              />
              <button
                type="submit"
                className="h-9 px-3.5 bg-[#0067C0] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Enviar
              </button>
            </form>
          )}
        </section>
      )}

      {/* 5. AUDIO TRANSCRIPTION (FILE + LIVE STREAMING) */}
      {subTab === 'transcribe' && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Pre-recorded audio transcription (gemini-3.5-transcribe) */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div>
              <h2 className="text-base font-display font-semibold text-ink">
                Transcribir archivo de audio (Gemini 3.5 Transcribe)
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Sube notas de voz, entrevistas o grabaciones (<code>.mp3</code>, <code>.wav</code>, <code>.webm</code>, <code>.ogg</code>, <code>.m4a</code>, <code>.flac</code>).
              </p>
            </div>

            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.webm,.ogg,.m4a,.flac"
              className="hidden"
              onChange={(e) => {
                setAudioFile(e.target.files?.[0] ?? null);
                setTranscribeFileError(null);
              }}
            />

            <button
              type="button"
              onClick={() => audioInputRef.current?.click()}
              className="w-full border border-dashed border-line hover:border-accent rounded-lg p-5 text-center bg-surface-subtle hover:bg-surface-hover cursor-pointer"
            >
              <AudioLines className="w-6 h-6 text-accent mx-auto mb-2" />
              <div className="text-xs font-semibold text-ink">
                {audioFile ? audioFile.name : 'Seleccionar audio para transcribir'}
              </div>
              <div className="text-[11px] text-ink-subtle mt-1">
                {audioFile ? formatBytes(audioFile.size) : 'Hasta 25 MB por archivo'}
              </div>
            </button>

            <button
              type="button"
              disabled={!audioFile || isTranscribingFile}
              onClick={() => void handleTranscribeAudioFile()}
              className="w-full h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center justify-center gap-2 cursor-pointer"
            >
              {isTranscribingFile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderOpen className="w-3.5 h-3.5" />
              )}
              {isTranscribingFile ? 'Transcribiendo audio…' : 'Transcribir archivo'}
            </button>

            {transcribeFileError && (
              <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{transcribeFileError}</span>
              </div>
            )}

            {fileTranscript && (
              <div className="p-3 rounded-md bg-surface-subtle border border-line space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-accent">Transcripción</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(fileTranscript);
                      setCopiedTranscript(true);
                      setTimeout(() => setCopiedTranscript(false), 1800);
                    }}
                    className="text-[11px] text-ink-muted hover:text-ink flex items-center gap-1 cursor-pointer"
                  >
                    {copiedTranscript ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
                    {copiedTranscript ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
                <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap">{fileTranscript}</p>
              </div>
            )}
          </div>

          {/* Live microphone transcription (gemini-3.5-transcribe-live) */}
          <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-semibold text-ink">
                  Dictado en tiempo real (3.5 Transcribe Live)
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  Transcribe tu voz en directo con resultados parciales y finales por WebSocket.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Idioma de transcripción en vivo"
                value={liveTranscribeLang}
                onChange={(e) => setLiveTranscribeLang(e.target.value)}
                disabled={live.status === 'active' || live.status === 'connecting'}
                className="h-9 px-3 bg-surface-subtle border border-line rounded-md text-xs text-ink"
              >
                <option value="">Detección automática</option>
                <option value="es-ES">Español (es-ES)</option>
                <option value="en-US">Inglés (en-US)</option>
                <option value="tr-TR">Turco (tr-TR)</option>
                <option value="fr-FR">Francés (fr-FR)</option>
                <option value="pt-BR">Portugués (pt-BR)</option>
              </select>

              {live.status === 'active' && live.activeMode === 'transcribe' ? (
                <button
                  type="button"
                  onClick={live.stopSession}
                  className="h-9 px-4 bg-danger text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Detener dictado
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void live.startSession({
                      mode: 'transcribe',
                      lang: liveTranscribeLang,
                    })
                  }
                  className="h-9 px-4 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Iniciar micrófono
                </button>
              )}

              {live.items.length > 0 && (
                <button
                  type="button"
                  onClick={live.clearTranscripts}
                  className="h-9 px-3 border border-line rounded-md text-xs text-ink-muted hover:text-ink cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>

            {live.error && (
              <div className="p-3 rounded-md bg-danger-soft border border-danger/30 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{live.error}</span>
              </div>
            )}

            <div className="border border-line rounded-md bg-surface-subtle p-4 min-h-[200px] max-h-[300px] overflow-y-auto text-xs text-ink leading-relaxed">
              {live.items
                .filter((i) => i.role === 'transcript')
                .map((i) => i.text)
                .join(' ')}
              {live.interimText && (
                <span className="text-ink-subtle italic"> {live.interimText}</span>
              )}
              {live.items.filter((i) => i.role === 'transcript').length === 0 && !live.interimText && (
                <span className="text-ink-subtle">
                  {live.status === 'active' && live.activeMode === 'transcribe'
                    ? 'Escuchando… empieza a hablar.'
                    : 'Pulsa "Iniciar micrófono" para transcribir voz en tiempo real.'}
                </span>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
