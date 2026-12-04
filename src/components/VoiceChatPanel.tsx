import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  Mic,
  PlusCircle,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import {
  BankBalance,
  EntityType,
  RecurringCommitment,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  VoiceChatApiResponse,
  VoiceChatApplyPlan,
  VoiceChatHistoryMessage,
  VoiceChatProposedItem,
} from '../types/receipt';
import { fmtBRL, HIDDEN_VALUE_MASK } from '../utils/format';
import { sortTransactionsMostRecentFirst } from '../utils/deduplication';
import { getFirebaseIdToken } from '../services/googleAuth';
import { safeParseApiResponse } from '../utils/safeFetchJson';

interface VoiceChatPanelProps {
  defaultMonth: string;
  availableMonths: string[];
  availableCategories: string[];
  availableAccounts: string[];
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  bankBalances: BankBalance[];
  hideValues: boolean;
  onRevealValues: () => void;
  onApplyVoicePlan: (plan: VoiceChatApplyPlan) => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  fromVoice?: boolean;
  blockedReason?: string;
  proposedItems?: VoiceChatProposedItem[];
  confirmed?: boolean;
  discarded?: boolean;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () =>
      reject(new Error('Não foi possível ler o áudio gravado.'));
    reader.readAsDataURL(blob);
  });
}

function encodePcm16ToWavBlob(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function downsampleMonoLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

async function convertAudioBlobToWav16k(blob: Blob): Promise<Blob> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return blob;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const monoLength = decoded.length;
    const mono = new Float32Array(monoLength);

    if (decoded.numberOfChannels === 1) {
      mono.set(decoded.getChannelData(0));
    } else {
      const channels = decoded.numberOfChannels;
      for (let ch = 0; ch < channels; ch++) {
        const data = decoded.getChannelData(ch);
        for (let i = 0; i < monoLength; i++) {
          mono[i] += data[i] / channels;
        }
      }
    }

    const resampled = downsampleMonoLinear(mono, decoded.sampleRate, targetRate);
    return encodePcm16ToWavBlob(resampled, targetRate);
  } catch {
    // Fallback to original MediaRecorder blob if browser cannot decode its own chunk
    return blob;
  } finally {
    ctx.close().catch(() => {});
  }
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function maskLocalCurrencyText(text: string, hideValues: boolean): string {
  if (!hideValues || !text) return text;
  return text.replace(/-?\s*R\$\s*[\d.,]+/gi, HIDDEN_VALUE_MASK);
}

export const VoiceChatPanel: React.FC<VoiceChatPanelProps> = ({
  defaultMonth,
  availableMonths,
  availableCategories,
  availableAccounts,
  transactions,
  recurrings,
  bankBalances,
  hideValues,
  onRevealValues,
  onApplyVoicePlan,
  onBusyChange,
}) => {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isApplyingId, setIsApplyingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pendingTransactions = useMemo(
    () => transactions.filter((t) => t.statusEnum !== 'CONFIRMADO'),
    [transactions]
  );

  const recentConfirmedTransactions = useMemo(
    () =>
      sortTransactionsMostRecentFirst(
        transactions.filter((t) => t.statusEnum === 'CONFIRMADO')
      ).slice(0, 100),
    [transactions]
  );

  const txById = useMemo(() => {
    const map = new Map<string, Transaction>();
    transactions.forEach((t) => map.set(t.id, t));
    return map;
  }, [transactions]);

  const recById = useMemo(() => {
    const map = new Map<string, RecurringCommitment>();
    recurrings.forEach((r) => map.set(r.id, r));
    return map;
  }, [recurrings]);

  const fmtLocalBRL = (value: number) =>
    hideValues ? HIDDEN_VALUE_MASK : fmtBRL(value, { forceVisible: true });

  useEffect(() => {
    onBusyChange?.(isSending || isRecording || Boolean(isApplyingId));
  }, [isSending, isRecording, isApplyingId, onBusyChange]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, isSending]);

  const stopMediaResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingSec(0);
  };

  useEffect(() => {
    return () => {
      cancelRecordingRef.current = true;
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== 'inactive'
      ) {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopMediaResources();
    };
  }, []);

  const buildContextPayload = () => ({
    currentDate: new Date().toLocaleDateString('pt-BR'),
    defaultMonth,
    availableMonths,
    availableCategories,
    availableAccounts,
    pendingTransactions: pendingTransactions.slice(0, 120).map((t) => ({
      id: t.id,
      data: t.data,
      comp: t.comp,
      desc: t.desc,
      tipo: t.tipo,
      cat: t.cat,
      val: t.val,
      ent: t.ent,
      via: t.via,
      status: t.status,
    })),
    recentConfirmed: recentConfirmedTransactions.map((t) => ({
      id: t.id,
      data: t.data,
      comp: t.comp,
      desc: t.desc,
      tipo: t.tipo,
      cat: t.cat,
      val: t.val,
      ent: t.ent,
      via: t.via,
      status: t.status,
    })),
    recurrings: recurrings.slice(0, 80).map((r) => ({
      id: r.id,
      desc: r.desc,
      tipo: r.tipo,
      cat: r.cat,
      val: r.val,
      diaVencimento: r.diaVencimento,
      ent: r.ent,
      via: r.via,
    })),
    bankBalances: bankBalances.slice(0, 40).map((b) => ({
      id: b.id,
      label: b.label,
      institution: b.institution,
      entity: b.entity,
      value: b.value,
    })),
  });

  const sendToAssistant = async (params: {
    text?: string;
    audioBlob?: Blob;
  }) => {
    const trimmedText = (params.text || '').trim();
    if (!trimmedText && !params.audioBlob) return;

    setErrorMsg(null);
    setIsSending(true);

    const historyPayload: VoiceChatHistoryMessage[] = turns
      .slice(-16)
      .map((t) => ({ role: t.role, text: t.text }));

    const optimisticUserTurnId = `turn-u-${Date.now()}`;
    if (trimmedText) {
      setTurns((prev) => [
        ...prev,
        {
          id: optimisticUserTurnId,
          role: 'user',
          text: trimmedText,
          fromVoice: false,
        },
      ]);
      setDraft('');
    }

    try {
      let audioBase64: string | undefined;
      let audioMimeType: string | undefined;

      if (params.audioBlob) {
        const preparedBlob = await convertAudioBlobToWav16k(params.audioBlob);
        audioBase64 = await blobToBase64(preparedBlob);
        audioMimeType = preparedBlob.type || 'audio/wav';
      }

      const idToken = await getFirebaseIdToken();
      if (!idToken) {
        throw new Error('Sessão expirada. Faça login novamente com sua conta Google.');
      }

      const res = await fetch('/api/voice-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          message: trimmedText || undefined,
          audioBase64,
          audioMimeType,
          history: historyPayload,
          context: buildContextPayload(),
        }),
      });

      const parsedRes = await safeParseApiResponse<VoiceChatApiResponse>(
        res,
        'Não foi possível conversar com o assistente agora. Tente novamente.'
      );

      if (!parsedRes.ok || !parsedRes.data) {
        throw new Error(
          parsedRes.errorMessage ||
            'Não foi possível conversar com o assistente agora. Tente novamente.'
        );
      }
      const data = parsedRes.data;

      setTurns((prev) => {
        const next = [...prev];
        if (params.audioBlob && data.transcribedText) {
          next.push({
            id: `turn-uv-${Date.now()}`,
            role: 'user',
            text: data.transcribedText,
            fromVoice: true,
          });
        }
        next.push({
          id: `turn-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: data.reply,
          blockedReason: data.blockedReason || undefined,
          proposedItems:
            data.proposedItems && data.proposedItems.length > 0
              ? data.proposedItems
              : undefined,
        });
        return next;
      });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao processar sua mensagem. Tente novamente.'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleStartRecording = async () => {
    setErrorMsg(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorMsg(
        'Gravação de voz não está disponível neste navegador. Você pode digitar normalmente no chat abaixo.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const wasCancelled = cancelRecordingRef.current;
        const resolvedMime =
          recorder.mimeType || mimeType || 'audio/webm';
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        stopMediaResources();

        if (wasCancelled) return;
        if (chunks.length === 0) {
          setErrorMsg(
            'Nenhum som foi captado. Tente falar novamente mais perto do microfone.'
          );
          return;
        }
        const blob = new Blob(chunks, { type: resolvedMime });
        void sendToAssistant({ audioBlob: blob });
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch (err: unknown) {
      stopMediaResources();
      const isDenied =
        err instanceof Error &&
        /NotAllowedError|PermissionDenied|permission/i.test(
          `${err.name} ${err.message}`
        );
      setErrorMsg(
        isDenied
          ? 'Permissão de microfone bloqueada. Libere o microfone no navegador ou digite sua mensagem no chat.'
          : 'Não foi possível iniciar o microfone. Você pode digitar no chat normalmente.'
      );
    }
  };

  const handleStopAndSendRecording = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      cancelRecordingRef.current = false;
      mediaRecorderRef.current.stop();
    }
  };

  const handleCancelRecording = () => {
    cancelRecordingRef.current = true;
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    } else {
      stopMediaResources();
    }
  };

  const updateProposedItem = (
    turnId: string,
    itemIndex: number,
    updater: (prev: VoiceChatProposedItem) => VoiceChatProposedItem
  ) => {
    setTurns((prev) =>
      prev.map((turn) => {
        if (turn.id !== turnId || !turn.proposedItems) return turn;
        return {
          ...turn,
          proposedItems: turn.proposedItems.map((it, idx) =>
            idx === itemIndex ? updater(it) : it
          ),
        };
      })
    );
  };

  const handleConfirmProposal = async (turn: ChatTurn) => {
    const items = turn.proposedItems;
    if (!items || items.length === 0) return;
    setErrorMsg(null);
    setIsApplyingId(turn.id);
    try {
      await onApplyVoicePlan({ items });
      setTurns((prev) => [
        ...prev.map((t) =>
          t.id === turn.id ? { ...t, confirmed: true } : t
        ),
        {
          id: `turn-done-${Date.now()}`,
          role: 'assistant',
          text: `Pronto! Registrei ${items.length} lançamento(s) manual(is) na planilha como Pendente. Quando tiver o comprovante (ou quiser confirmar manualmente depois), é só concluir na aba Contas do Mês ou enviando o comprovante.`,
        },
      ]);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar na planilha. Tente novamente.'
      );
    } finally {
      setIsApplyingId(null);
    }
  };

  const handleDiscardProposal = (turnId: string) => {
    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, discarded: true } : t))
    );
    inputRef.current?.focus();
  };

  const handleResetChat = () => {
    if (isSending || isRecording || isApplyingId) return;
    setTurns([]);
    setDraft('');
    setErrorMsg(null);
  };

  const quickExamples = [
    'Paguei a conta de internet de 120 reais no C6',
    'Adicionar dívida de 450 reais de manutenção no mês atual',
    'Paguei o aluguel hoje',
  ];

  return (
    <div className="flex flex-col gap-3.5">
      {/* Scope & Safety Notice */}
      <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold">
            <Clock className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>Lançamento manual por voz ou chat</span>
          </div>
          {turns.length > 0 && (
            <button
              type="button"
              onClick={handleResetChat}
              disabled={isSending || isRecording || Boolean(isApplyingId)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 dark:text-amber-300 hover:underline disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" />
              Nova conversa
            </button>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-amber-900/90 dark:text-amber-200/90">
          Você pode <strong>adicionar dívidas</strong> ou{' '}
          <strong>informar pagamentos</strong> falando ou digitando. Exclusões
          não são permitidas aqui. Todo registro entra como{' '}
          <strong>Manual e Pendente</strong> — a conclusão real continua sendo
          feita depois com comprovante ou confirmação manual sua.
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{errorMsg}</span>
        </div>
      )}

      {/* Conversation Area */}
      <div
        ref={scrollRef}
        className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-slate-50/70 dark:bg-slate-950/50 p-3.5 sm:p-4 min-h-[260px] max-h-[420px] overflow-y-auto space-y-3.5"
      >
        {turns.length === 0 ? (
          <div className="py-4 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-400 flex items-center justify-center">
              <Mic className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Fale ou digite o que deseja lançar
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Se faltar algum detalhe (como valor, conta ou qual pendência
                quitar), eu te pergunto aqui no chat antes de preparar a
                confirmação.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
              {quickExamples.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={isSending || isRecording}
                  onClick={() => setDraft(example)}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-600 hover:text-indigo-700 dark:hover:text-indigo-300 rounded-lg transition-colors text-left"
                >
                  &ldquo;{example}&rdquo;
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex flex-col gap-2 ${
                turn.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed ${
                  turn.role === 'user'
                    ? 'bg-indigo-700 dark:bg-indigo-600 text-white rounded-br-md'
                    : turn.blockedReason
                      ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-950 dark:text-rose-200 rounded-bl-md'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-bl-md shadow-2xs'
                }`}
              >
                {turn.fromVoice && (
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide opacity-85 mb-1">
                    <Mic className="w-3 h-3" />
                    <span>Áudio transcrito</span>
                  </div>
                )}
                {turn.blockedReason && (
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-400 mb-1">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>Ação bloqueada por segurança</span>
                  </div>
                )}
                <p className="whitespace-pre-wrap">
                  {maskLocalCurrencyText(turn.text, hideValues)}
                </p>
              </div>

              {/* Proposed Confirmation Card */}
              {turn.role === 'assistant' &&
                turn.proposedItems &&
                turn.proposedItems.length > 0 && (
                  <div className="w-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          Confira antes de lançar na planilha
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                        <Clock className="w-3 h-3" />
                        Manual · Pendente de comprovação
                      </span>
                    </div>

                    {turn.confirmed ? (
                      <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 py-1">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          Lançamento manual salvo como Pendente na planilha.
                        </span>
                      </div>
                    ) : turn.discarded ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                        Proposta descartada — envie uma correção abaixo no chat.
                      </p>
                    ) : (
                      <>
                        <div className="space-y-3">
                          {turn.proposedItems.map((item, idx) => {
                            const matchedTx = item.matchedTransactionId
                              ? txById.get(item.matchedTransactionId)
                              : undefined;
                            const matchedRec = item.matchedRecurringId
                              ? recById.get(item.matchedRecurringId)
                              : undefined;

                            return (
                              <div
                                key={item.tempId}
                                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-3 space-y-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                                      item.intent === 'registrar_pagamento'
                                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-900/60'
                                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/60'
                                    }`}
                                  >
                                    {item.intent === 'registrar_pagamento' ? (
                                      <CheckCircle2 className="w-3 h-3" />
                                    ) : (
                                      <PlusCircle className="w-3 h-3" />
                                    )}
                                    {item.intent === 'registrar_pagamento'
                                      ? 'Informar pagamento (aguardará comprovante)'
                                      : 'Adicionar dívida / conta manual'}
                                  </span>
                                  <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                    {item.tipo === 'Receita' ? '+' : '-'}
                                    {fmtLocalBRL(item.val)}
                                  </span>
                                </div>

                                {(matchedTx || matchedRec) && (
                                  <p className="text-[11px] text-indigo-800 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-900/60 rounded-lg px-2.5 py-1.5">
                                    {matchedTx
                                      ? `Vinculado à conta em aberto: ${matchedTx.desc} (${fmtLocalBRL(matchedTx.val)} · ${matchedTx.comp}) — permanecerá Pendente até confirmação final.`
                                      : `Vinculado à conta fixa: ${matchedRec?.desc} (${fmtLocalBRL(matchedRec?.val || 0)}) — será lançada como Manual e Pendente.`}
                                  </p>
                                )}

                                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                  {maskLocalCurrencyText(
                                    item.reason,
                                    hideValues
                                  )}
                                </p>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  <div className="col-span-2">
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Descrição
                                    </label>
                                    <input
                                      type="text"
                                      value={item.desc}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          desc: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Valor (R$)
                                    </label>
                                    {hideValues ? (
                                      <button
                                        type="button"
                                        onClick={onRevealValues}
                                        className="w-full min-h-[32px] px-2.5 py-1.5 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-lg inline-flex items-center justify-between gap-1"
                                        title="Mostrar valores nesta janela para conferir ou editar"
                                      >
                                        <span>{HIDDEN_VALUE_MASK}</span>
                                        <Eye className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                      </button>
                                    ) : (
                                      <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={item.val}
                                        onChange={(e) =>
                                          updateProposedItem(
                                            turn.id,
                                            idx,
                                            (p) => ({
                                              ...p,
                                              val: Math.max(
                                                0,
                                                Number(e.target.value) || 0
                                              ),
                                            })
                                          )
                                        }
                                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                      />
                                    )}
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Data
                                    </label>
                                    <input
                                      type="text"
                                      value={item.data}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          data: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Mês
                                    </label>
                                    <input
                                      type="text"
                                      list="vc-months-list"
                                      value={item.comp}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          comp: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Tipo
                                    </label>
                                    <select
                                      value={item.tipo}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          tipo: e.target.value as TransactionType,
                                        }))
                                      }
                                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    >
                                      <option value="Despesa">Despesa</option>
                                      <option value="Receita">Receita</option>
                                      <option value="Liquidação">
                                        Liquidação
                                      </option>
                                    </select>
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Categoria
                                    </label>
                                    <input
                                      type="text"
                                      list="vc-categories-list"
                                      value={item.cat}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          cat: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Conta / Cartão
                                    </label>
                                    <input
                                      type="text"
                                      list="vc-accounts-list"
                                      value={item.via}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          via: e.target.value,
                                        }))
                                      }
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Esfera
                                    </label>
                                    <select
                                      value={item.ent}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          ent: e.target.value as EntityType,
                                        }))
                                      }
                                      className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    >
                                      <option value="PF">PF</option>
                                      <option value="PJ">PJ</option>
                                      <option value="Neutra">Neutra</option>
                                    </select>
                                  </div>

                                  <div className="col-span-2 sm:col-span-3">
                                    <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                                      Observação
                                    </label>
                                    <input
                                      type="text"
                                      value={item.obs}
                                      onChange={(e) =>
                                        updateProposedItem(turn.id, idx, (p) => ({
                                          ...p,
                                          obs: e.target.value,
                                        }))
                                      }
                                      placeholder="Opcional"
                                      className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={Boolean(isApplyingId)}
                            onClick={() => handleDiscardProposal(turn.id)}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                          >
                            Corrigir no chat
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isApplyingId)}
                            onClick={() => handleConfirmProposal(turn)}
                            className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-60 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                          >
                            {isApplyingId === turn.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Salvando...</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>
                                  Confirmar lançamento manual
                                  {turn.proposedItems.length > 1
                                    ? ` (${turn.proposedItems.length})`
                                    : ''}
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
            </div>
          ))
        )}

        {isSending && (
          <div className="flex items-start">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400" />
              <span>Entendendo sua mensagem...</span>
            </div>
          </div>
        )}
      </div>

      {/* Composer: Voice Recording or Text Input */}
      {isRecording ? (
        <div className="rounded-xl border-2 border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 dark:bg-rose-500 animate-pulse shrink-0" />
            <div className="text-xs">
              <p className="font-bold text-rose-950 dark:text-rose-200">
                Gravando áudio · {formatSeconds(recordingSec)}
              </p>
              <p className="text-[11px] text-rose-800 dark:text-rose-300">
                Fale normalmente o gasto, dívida ou pagamento
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelRecording}
              className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-800 dark:text-rose-200 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleStopAndSendRecording}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg inline-flex items-center gap-1.5 transition-colors"
            >
              <Square className="w-3 h-3 fill-current" />
              Enviar áudio
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim() || isSending) return;
            void sendToAssistant({ text: draft });
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={handleStartRecording}
            disabled={isSending || Boolean(isApplyingId)}
            title="Gravar mensagem de voz"
            aria-label="Gravar mensagem de voz"
            className="min-h-[44px] px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Falar</span>
          </button>

          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={isSending || Boolean(isApplyingId)}
            placeholder="Digite ou clique em Falar (ex: Paguei 180 de luz no C6)..."
            className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-xs sm:text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={!draft.trim() || isSending || Boolean(isApplyingId)}
            aria-label="Enviar mensagem"
            className="min-h-[44px] min-w-[44px] px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            {isSending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
          </button>
        </form>
      )}

      <datalist id="vc-months-list">
        {availableMonths.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id="vc-categories-list">
        {availableCategories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="vc-accounts-list">
        {availableAccounts.map((a) => (
          <option key={a} value={a} />
        ))}
      </datalist>
    </div>
  );
};
