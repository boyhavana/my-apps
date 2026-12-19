import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, Volume2 } from 'lucide-react';
import type { WorkspaceFile } from '../types';
import { formatDuration } from '../utils/fileEngine';

interface MediaInspectorPlayerProps {
  file: WorkspaceFile;
  onTranscribeAudio?: (file: WorkspaceFile) => Promise<void>;
  isTranscribing?: boolean;
  whisperLoaded?: boolean;
  onTranscribeGeminiAudio?: (file: WorkspaceFile) => Promise<void>;
  isTranscribingGemini?: boolean;
}

export function MediaInspectorPlayer({
  file,
  onTranscribeAudio,
  isTranscribing = false,
  whisperLoaded = false,
  onTranscribeGeminiAudio,
  isTranscribingGemini = false,
}: MediaInspectorPlayerProps) {
  const [demoPlaying, setDemoPlaying] = useState(false);
  const [demoElapsed, setDemoElapsed] = useState(0);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const stopDemoAudio = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      gainRef.current?.disconnect();
      void audioCtxRef.current?.close();
    } catch {
      // ignore Web Audio cleanup error
    }
    gainRef.current = null;
    audioCtxRef.current = null;
    setDemoPlaying(false);
  };

  useEffect(() => {
    stopDemoAudio();
    setDemoElapsed(0);
    return () => stopDemoAudio();
  }, [file.id]);

  const toggleDemoPlayback = () => {
    if (demoPlaying) {
      stopDemoAudio();
      return;
    }
    setDemoPlaying(true);
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = file.category === 'Audio' ? 293.66 : 220;
        gain.gain.value = 0.025;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        audioCtxRef.current = ctx;
        gainRef.current = gain;
      }
    } catch {
      // headless browser or autoplay blocked; timer still advances
    }

    const total = file.durationSec || 180;
    timerRef.current = window.setInterval(() => {
      setDemoElapsed((prev) => (prev + 1 >= total ? 0 : prev + 1));
    }, 1000);
  };

  if (file.category !== 'Audio' && file.category !== 'Videos') {
    return null;
  }

  return (
    <div className="border-t border-line pt-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5 text-accent" />
          Reproductor integrado
        </span>
        {file.durationSec ? (
          <span className="text-[11px] font-mono tabular-nums text-ink-subtle">
            {formatDuration(file.durationSec)}
          </span>
        ) : null}
      </div>

      {file.mediaUrl ? (
        file.category === 'Videos' ? (
          <video
            controls
            playsInline
            preload="metadata"
            poster={file.thumbnailUrl}
            src={file.mediaUrl}
            aria-label={`Reproducir video ${file.name}`}
            className="w-full rounded-md bg-black max-h-48 border border-line"
          />
        ) : (
          <audio
            controls
            preload="metadata"
            src={file.mediaUrl}
            aria-label={`Reproducir audio ${file.name}`}
            className="w-full h-9"
          />
        )
      ) : (
        <div className="bg-surface-hover border border-line rounded-md p-2.5 space-y-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleDemoPlayback}
              aria-label={demoPlaying ? `Pausar vista previa de ${file.name}` : `Reproducir vista previa de ${file.name}`}
              className="w-8 h-8 rounded-md bg-[#0067C0] hover:bg-[#00559E] text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              {demoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-ink truncate">
                {file.mediaMeta?.title || file.name}
              </div>
              <div className="mt-1 h-1.5 w-full bg-surface-subtle rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0067C0] transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((demoElapsed / Math.max(1, file.durationSec || 180)) * 100))}%`,
                  }}
                />
              </div>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-ink-subtle shrink-0">
              {formatDuration(demoElapsed)}
            </span>
          </div>
          <p className="text-[11px] text-ink-subtle leading-snug">
            Archivo de ejemplo. Al conectar una carpeta de Windows se reproduce el audio/video real del disco.
          </p>
        </div>
      )}

      {(onTranscribeAudio || onTranscribeGeminiAudio) && (
        <div className="space-y-2">
          {onTranscribeAudio && (
            <button
              type="button"
              disabled={isTranscribing || isTranscribingGemini}
              onClick={() => void onTranscribeAudio(file)}
              className="w-full h-8 px-3 bg-surface hover:bg-surface-hover disabled:opacity-60 border border-line text-ink text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isTranscribing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-accent" />
              )}
              <span>
                {isTranscribing
                  ? 'Transcribiendo con Whisper…'
                  : whisperLoaded
                    ? 'Transcribir audio (Whisper local)'
                    : 'Transcribir audio (cargar Whisper · 42 MB)'}
              </span>
            </button>
          )}

          {onTranscribeGeminiAudio && file.category === 'Audio' && (
            <button
              type="button"
              disabled={isTranscribing || isTranscribingGemini}
              onClick={() => void onTranscribeGeminiAudio(file)}
              className="w-full h-8 px-3 bg-surface hover:bg-surface-hover disabled:opacity-60 border border-line text-ink text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isTranscribingGemini ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-[#0067C0]" />
              )}
              <span>
                {isTranscribingGemini
                  ? 'Transcribiendo con Gemini 3.5…'
                  : 'Transcribir con Gemini 3.5'}
              </span>
            </button>
          )}

          {file.transcript && (
            <div className="bg-surface-hover border border-line rounded-md p-2.5 space-y-1">
              <div className="text-[11px] font-semibold text-accent">Transcripción</div>
              <p className="text-xs text-ink leading-relaxed">{file.transcript}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
