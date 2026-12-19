import { useCallback, useEffect, useRef, useState } from 'react';
import { buildLiveWsUrl } from '../utils/geminiHelpers';
import { encodeFloat32ChunkToBase64Pcm16k, Pcm24kPlayer } from '../utils/pcmAudio';

export type LiveSessionMode = 'voice' | 'translate' | 'transcribe';
export type LiveSessionStatus = 'idle' | 'connecting' | 'active' | 'error';

export interface LiveTranscriptItem {
  id: string;
  role: 'user' | 'assistant' | 'translation' | 'transcript';
  text: string;
}

export interface StartLiveOptions {
  mode: LiveSessionMode;
  voice?: string;
  targetLang?: string;
  lang?: string;
  system?: string;
}

export function useGeminiLiveSession() {
  const [status, setStatus] = useState<LiveSessionStatus>('idle');
  const [activeMode, setActiveMode] = useState<LiveSessionMode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<LiveTranscriptItem[]>([]);
  const [interimText, setInterimText] = useState('');
  const [micMuted, setMicMuted] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<Pcm24kPlayer | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mutedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = micMuted;
  }, [micMuted]);

  const stopSession = useCallback(() => {
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore disconnect
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (inputCtxRef.current && inputCtxRef.current.state !== 'closed') {
      void inputCtxRef.current.close();
    }
    inputCtxRef.current = null;

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
          wsRef.current.close();
        }
      } catch {
        // ignore close
      }
      wsRef.current = null;
    }

    playerRef.current?.dispose();
    playerRef.current = null;
    setInterimText('');
    setStatus('idle');
    setActiveMode(null);
  }, []);

  useEffect(() => () => stopSession(), [stopSession]);

  const appendTranscript = useCallback(
    (role: LiveTranscriptItem['role'], chunk: string) => {
      const cleaned = chunk.trim();
      if (!cleaned) return;
      setItems((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === role) {
          const joined = `${last.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
          return [...prev.slice(0, -1), { ...last, text: joined }];
        }
        return [
          ...prev,
          {
            id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role,
            text: cleaned,
          },
        ];
      });
    },
    []
  );

  const startSession = useCallback(
    async (opts: StartLiveOptions) => {
      stopSession();
      setError(null);
      setInterimText('');
      setStatus('connecting');
      setActiveMode(opts.mode);

      let micStream: MediaStream;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = micStream;
      } catch (err) {
        setStatus('error');
        setActiveMode(null);
        setError(
          err instanceof Error
            ? `No se pudo acceder al micrófono: ${err.message}`
            : 'Permiso de micrófono denegado.'
        );
        return;
      }

      const path =
        opts.mode === 'voice'
          ? '/ws/live-voice'
          : opts.mode === 'translate'
            ? '/ws/live-translate'
            : '/ws/live-transcribe';

      const params: Record<string, string> = {};
      if (opts.voice) params.voice = opts.voice;
      if (opts.targetLang) params.targetLang = opts.targetLang;
      if (opts.lang) params.lang = opts.lang;
      if (opts.system) params.system = opts.system;

      const wsUrl = buildLiveWsUrl(path, params);
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      if (opts.mode !== 'transcribe') {
        playerRef.current = new Pcm24kPlayer();
      }

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as {
            ready?: boolean;
            error?: string;
            audio?: string;
            interrupted?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
            interimTranscript?: string;
            transcript?: string;
          };

          if (data.error) {
            setError(data.error);
            setStatus('error');
            return;
          }
          if (data.ready) {
            setStatus('active');
          }
          if (data.interrupted) {
            playerRef.current?.clearQueue();
          }
          if (data.audio && playerRef.current) {
            playerRef.current.enqueueBase64Chunk(data.audio);
          }
          if (data.inputTranscript) {
            appendTranscript('user', data.inputTranscript);
          }
          if (data.outputTranscript) {
            appendTranscript(opts.mode === 'translate' ? 'translation' : 'assistant', data.outputTranscript);
          }
          if (typeof data.interimTranscript === 'string') {
            setInterimText(data.interimTranscript);
          }
          if (data.transcript) {
            setInterimText('');
            appendTranscript('transcript', data.transcript);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setError('Error de conexión WebSocket con Gemini Live API.');
        setStatus('error');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
        setActiveMode(null);
      };

      ws.onopen = () => {
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const inputCtx = new AudioCtx({ sampleRate: 16000 });
          inputCtxRef.current = inputCtx;
          const source = inputCtx.createMediaStreamSource(micStream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          processorRef.current = processor;

          source.connect(processor);
          processor.connect(inputCtx.destination);

          processor.onaudioprocess = (e) => {
            if (mutedRef.current) return;
            if (ws.readyState !== WebSocket.OPEN) return;
            const channel = e.inputBuffer.getChannelData(0);
            const audioB64 = encodeFloat32ChunkToBase64Pcm16k(channel, inputCtx.sampleRate);
            ws.send(JSON.stringify({ audio: audioB64 }));
          };
        } catch (err) {
          setError(
            err instanceof Error ? err.message : 'No se pudo inicializar el audio de entrada.'
          );
          setStatus('error');
        }
      };
    },
    [appendTranscript, stopSession]
  );

  const sendTextTurn = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      appendTranscript('user', cleaned);
      wsRef.current.send(JSON.stringify({ text: cleaned }));
    },
    [appendTranscript]
  );

  const clearTranscripts = useCallback(() => {
    setItems([]);
    setInterimText('');
  }, []);

  return {
    status,
    activeMode,
    error,
    items,
    interimText,
    micMuted,
    setMicMuted,
    startSession,
    stopSession,
    sendTextTurn,
    clearTranscripts,
  };
}
