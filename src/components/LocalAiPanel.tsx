import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Cpu,
  Download,
  FileText,
  Loader2,
  Play,
  RotateCcw,
  SendHorizontal,
  X,
} from 'lucide-react';
import type { WorkspaceFile } from '../types';
import { formatBytes } from '../utils/fileEngine';
import type { LocalAiAction } from '../utils/localAiAgent';
import {
  OPEN_SOURCE_MODELS,
  type ModelLoadStatus,
  type OpenSourceModelId,
} from '../utils/openSourceAi';

export interface LocalAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  categoryLabel?: string;
  matchedFiles?: WorkspaceFile[];
  action?: LocalAiAction;
  actionStatus?: 'pending' | 'executed' | 'dismissed';
  suggestions?: string[];
}

interface LocalAiPanelProps {
  open: boolean;
  messages: LocalAiMessage[];
  autoExecute: boolean;
  selectedModelId: OpenSourceModelId;
  loadedModelId: OpenSourceModelId | null;
  modelStatus: ModelLoadStatus;
  modelBackend: 'webgpu' | 'wasm' | null;
  modelProgressPct: number;
  modelProgressLabel: string;
  modelError: string | null;
  isGenerating?: boolean;
  onSelectModel: (id: OpenSourceModelId) => void;
  onLoadModel: (id: Exclude<OpenSourceModelId, 'builtin'>) => void;
  onToggleAutoExecute: (val: boolean) => void;
  onSendInstruction: (instruction: string) => void;
  onExecuteAction: (messageId: string, action: LocalAiAction) => Promise<void> | void;
  onDismissAction: (messageId: string) => void;
  onClearMessages: () => void;
  onClose: () => void;
  onInspectFile?: (file: WorkspaceFile) => void;
}

const DEFAULT_QUICK_PROMPTS = [
  '¿Qué puedo limpiar ahora?',
  'Unifica las novelas turcas por temporada',
  'Busca fotos de Canon de 2024',
  'Mueve los temporales a cuarentena',
];

export function LocalAiPanel({
  open,
  messages,
  autoExecute,
  selectedModelId,
  loadedModelId,
  modelStatus,
  modelBackend,
  modelProgressPct,
  modelProgressLabel,
  modelError,
  isGenerating,
  onSelectModel,
  onLoadModel,
  onToggleAutoExecute,
  onSendInstruction,
  onExecuteAction,
  onDismissAction,
  onClearMessages,
  onClose,
  onInspectFile,
}: LocalAiPanelProps) {
  const [draft, setDraft] = useState('');
  const [runningMsgId, setRunningMsgId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 60);
      return () => clearTimeout(timer);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !streamRef.current) return;
    streamRef.current.scrollTop = streamRef.current.scrollHeight;
  }, [messages.length, isGenerating, open]);

  if (!open) return null;

  const selectedSpec = OPEN_SOURCE_MODELS[selectedModelId];
  const isLoadedSelected =
    selectedModelId !== 'builtin' &&
    loadedModelId === selectedModelId &&
    modelStatus === 'ready';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned || isGenerating) return;
    onSendInstruction(cleaned);
    setDraft('');
  };

  const handleRunAction = async (msgId: string, action: LocalAiAction) => {
    setRunningMsgId(msgId);
    try {
      await onExecuteAction(msgId, action);
    } finally {
      setRunningMsgId(null);
    }
  };

  return (
    <>
      {/* Mobile / Tablet overlay backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/45 lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label="Asistente de IA local"
        className="fixed inset-y-0 right-0 z-50 w-full max-w-[390px] lg:static lg:z-auto lg:w-[368px] lg:max-w-none lg:h-screen lg:sticky lg:top-0 bg-surface border-l border-line flex flex-col shrink-0 shadow-xl lg:shadow-none"
      >
        {/* Header */}
        <div className="h-16 px-4 border-b border-line flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Cpu className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-display font-semibold text-ink truncate">
                IA Local
              </h2>
              <p className="text-[11px] text-ink-subtle truncate">
                {loadedModelId && modelStatus === 'ready'
                  ? `${OPEN_SOURCE_MODELS[loadedModelId].shortName} · ${modelBackend === 'webgpu' ? 'WebGPU' : 'WASM'}`
                  : 'Motor en tu equipo · sin cuota ni internet'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onClearMessages}
                aria-label="Limpiar historial de IA local"
                title="Nueva conversación"
                className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-hover rounded-md cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar asistente IA local"
              className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-hover rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Open-Source Model Selector */}
        <div className="px-4 py-2.5 border-b border-line bg-surface-hover space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="open-source-model-select"
              className="text-[11px] font-medium text-ink-muted"
            >
              Modelo abierto en navegador
            </label>
            <span className="text-[10px] font-mono text-ink-subtle">
              {selectedSpec.license}
            </span>
          </div>

          <select
            id="open-source-model-select"
            aria-label="Modelo de IA local"
            value={selectedModelId}
            disabled={modelStatus === 'loading'}
            onChange={(e) => onSelectModel(e.target.value as OpenSourceModelId)}
            className="w-full h-8 px-2.5 bg-surface border border-line rounded-md text-xs text-ink outline-none focus:border-accent"
          >
            <option value="builtin">{OPEN_SOURCE_MODELS.builtin.label}</option>
            <option value="minilm">{OPEN_SOURCE_MODELS.minilm.label}</option>
            <option value="clip">{OPEN_SOURCE_MODELS.clip.label}</option>
            <option value="whisper">{OPEN_SOURCE_MODELS.whisper.label}</option>
            <option value="smollm2">{OPEN_SOURCE_MODELS.smollm2.label}</option>
          </select>

          {selectedModelId !== 'builtin' && (
            <div className="space-y-2">
              <p className="text-[11px] text-ink-subtle leading-snug">
                {selectedSpec.description}
              </p>

              {modelStatus === 'loading' ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="flex items-center gap-1.5 truncate">
                      <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
                      <span className="truncate">
                        Descargando {modelProgressLabel || 'pesos ONNX'}…
                      </span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">{modelProgressPct}%</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={modelProgressPct}
                    className="h-1.5 w-full rounded-full bg-surface-subtle overflow-hidden"
                  >
                    <div
                      className="h-full bg-[#0067C0] transition-all duration-200"
                      style={{ width: `${Math.max(4, modelProgressPct)}%` }}
                    />
                  </div>
                </div>
              ) : isLoadedSelected ? (
                <div className="flex items-center justify-between gap-2 text-[11px] text-ok font-medium">
                  <span className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    Modelo activo en caché ({modelBackend === 'webgpu' ? 'WebGPU' : 'WebAssembly'})
                  </span>
                </div>
              ) : modelStatus === 'error' ? (
                <div className="bg-danger-soft border border-danger-border rounded-md p-2 space-y-1.5">
                  <div className="flex items-start gap-1.5 text-[11px] text-danger leading-snug">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{modelError || 'No se pudo cargar el modelo.'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onLoadModel(selectedModelId)}
                      className="h-7 px-2.5 bg-[#0067C0] hover:bg-[#00559E] text-white text-[11px] font-medium rounded cursor-pointer"
                    >
                      Reintentar
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectModel('builtin')}
                      className="h-7 px-2.5 bg-surface border border-line text-ink-muted hover:text-ink text-[11px] font-medium rounded cursor-pointer"
                    >
                      Usar instantáneo
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onLoadModel(selectedModelId)}
                  className="w-full h-8 px-3 bg-[#0067C0] hover:bg-[#00559E] text-white text-xs font-semibold rounded-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Cargar modelo ({selectedSpec.sizeLabel})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Execution preference bar */}
        <div className="px-4 py-2 border-b border-line bg-surface flex items-center justify-between gap-2 shrink-0">
          <label className="flex items-center gap-2 text-[11px] text-ink-muted cursor-pointer min-w-0">
            <input
              type="checkbox"
              checked={autoExecute}
              onChange={(e) => onToggleAutoExecute(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#0067C0] shrink-0"
            />
            <span className="truncate">Ejecutar cambios sin confirmar</span>
          </label>
          <span className="font-mono text-[10px] text-ink-subtle shrink-0">
            Ctrl+K
          </span>
        </div>

        {/* Conversation stream */}
        <div ref={streamRef} className="flex-1 overflow-y-auto p-4 pb-6 flex flex-col gap-3">
          {messages.length === 0 ? (
            <div className="flex flex-col gap-4 py-2">
              <div className="bg-surface-hover border border-line rounded-md p-3.5 space-y-1.5">
                <div className="text-xs font-semibold text-ink">
                  Controla OrdenaIA con instrucciones directas
                </div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Interpreto tus órdenes localmente al instante y puedes activar modelos abiertos (all-MiniLM, CLIP visual, Whisper voz o SmolLM2) para etiquetar fotos, transcribir audio y buscar por significado.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-medium text-ink-subtle">
                  Prueba una instrucción:
                </div>
                <div className="flex flex-col gap-1.5">
                  {DEFAULT_QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSendInstruction(prompt)}
                      className="text-left px-3 py-2 rounded-md bg-surface hover:bg-surface-hover border border-line text-xs text-ink transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div
                  key={msg.id}
                  className="ml-6 bg-accent-soft border border-line rounded-md px-3 py-2 text-xs font-medium text-ink self-end max-w-[90%]"
                >
                  {msg.text}
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="bg-surface-hover border border-line rounded-md p-3 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-accent">
                      {msg.categoryLabel || 'IA Local'}
                    </span>
                    {msg.actionStatus === 'executed' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ok">
                        <Check className="w-3 h-3" />
                        Ejecutado
                      </span>
                    )}
                    {msg.actionStatus === 'dismissed' && (
                      <span className="text-[11px] text-ink-subtle">
                        Cancelado
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-ink leading-relaxed">{msg.text}</p>

                  {msg.matchedFiles && msg.matchedFiles.length > 0 && (
                    <div className="bg-surface border border-line rounded p-2 flex flex-col gap-1">
                      {msg.matchedFiles.slice(0, 4).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onInspectFile?.(f)}
                          className="flex items-center justify-between gap-2 text-left text-[11px] py-0.5 px-1 rounded hover:bg-surface-hover cursor-pointer min-w-0"
                        >
                          <span className="flex items-center gap-1.5 min-w-0 text-ink">
                            <FileText className="w-3 h-3 text-ink-subtle shrink-0" />
                            <span className="truncate font-medium">{f.name}</span>
                          </span>
                          <span className="font-mono text-ink-subtle tabular-nums shrink-0">
                            {formatBytes(f.sizeBytes)}
                          </span>
                        </button>
                      ))}
                      {msg.matchedFiles.length > 4 && (
                        <div className="text-[10px] text-ink-subtle px-1 pt-0.5 font-mono tabular-nums">
                          +{msg.matchedFiles.length - 4} archivos más
                        </div>
                      )}
                    </div>
                  )}

                  {msg.action && msg.actionStatus === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={runningMsgId === msg.id}
                        onClick={() => void handleRunAction(msg.id, msg.action!)}
                        className="h-8 px-3 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-60 text-white text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Ejecutar instrucción
                      </button>
                      <button
                        type="button"
                        disabled={runningMsgId === msg.id}
                        onClick={() => onDismissAction(msg.id)}
                        className="h-8 px-2.5 bg-surface hover:bg-surface-subtle border border-line text-ink-muted text-xs font-medium rounded-md cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}

                  {msg.suggestions && msg.suggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-line-soft">
                      {msg.suggestions.map((sug) => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => onSendInstruction(sug)}
                          className="px-2 py-1 rounded bg-surface hover:bg-surface-subtle border border-line text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                        >
                          {sug}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            )
          )}

          {isGenerating && (
            <div className="bg-surface-hover border border-line rounded-md px-3 py-2.5 flex items-center gap-2 text-xs text-ink-muted">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
              <span>Procesando con modelo abierto en tu navegador…</span>
            </div>
          )}
        </div>

        {/* Bottom Command Input */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-line bg-surface shrink-0 flex items-center gap-2"
        >
          <label htmlFor="local-ai-input" className="sr-only">
            Instrucción para la IA local
          </label>
          <input
            ref={inputRef}
            id="local-ai-input"
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Escribe una instrucción para la app…"
            className="flex-1 min-w-0 h-9 px-3 bg-surface border border-line rounded-md text-xs text-ink placeholder:text-ink-subtle outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={!draft.trim() || Boolean(isGenerating)}
            aria-label="Enviar instrucción a la IA local"
            className="h-9 w-9 bg-[#0067C0] hover:bg-[#00559E] disabled:opacity-45 text-white rounded-md flex items-center justify-center shrink-0 cursor-pointer"
          >
            <SendHorizontal className="w-4 h-4" />
          </button>
        </form>
      </aside>
    </>
  );
}
