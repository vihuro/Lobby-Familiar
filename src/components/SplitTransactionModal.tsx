import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Split,
  Trash2,
  X,
} from 'lucide-react';
import {
  EntityType,
  RecurringCommitment,
  Transaction,
} from '../types/finance';
import {
  fmtBRL,
  HIDDEN_VALUE_MASK,
  normalizeText,
  parseBRL,
} from '../utils/format';

export type SplitTarget =
  | { kind: 'transaction'; transaction: Transaction }
  | { kind: 'recurring'; recurring: RecurringCommitment };

export interface SplitPartDraft {
  id: string;
  desc: string;
  val: string;
  via: string;
  cat: string;
  ent: EntityType;
  data: string;
  comp: string;
  diaVencimento: string;
  obs: string;
}

export interface SplitConfirmPayload {
  target: SplitTarget;
  parts: Array<{
    desc: string;
    val: number;
    via: string;
    cat: string;
    ent: EntityType;
    data: string;
    comp: string;
    diaVencimento: string;
    obs: string;
  }>;
}

interface SplitTransactionModalProps {
  target: SplitTarget | null;
  spreadsheetTitle: string;
  initialHideValues?: boolean;
  availableCategories: string[];
  availableAccounts: string[];
  onClose: () => void;
  onConfirmSplit: (payload: SplitConfirmPayload) => Promise<void>;
}

/**
 * Heuristic helper to detect when a bill title looks like two or more accounts grouped together
 * (e.g. "Mercado Pago + Next", "Cartão MP / Next", "Luz e Água").
 */
export function looksLikeCombinedAccount(title: string): boolean {
  const trimmed = (title || '').trim();
  if (!trimmed) return false;
  if (/\s*\+\s*/.test(trimmed)) return true;
  if (/\s*&\s*/.test(trimmed)) return true;
  const norm = normalizeText(trimmed);
  if (
    (norm.includes('mercado pago') || /\bmp\b/.test(norm)) &&
    /\bnext\b/.test(norm)
  ) {
    return true;
  }
  if (/\s+\/\s+/.test(trimmed) && !/\d+\s*\/\s*\d+/.test(trimmed)) {
    return true;
  }
  return false;
}

function inferViaForSplitPart(
  partDesc: string,
  originalVia: string,
  isCardLike: boolean
): string {
  const norm = normalizeText(partDesc);
  if (/\bnext\b/.test(norm)) {
    return isCardLike ? 'Cartão Next' : 'Conta Next';
  }
  if (norm.includes('mercado pago') || /\bmp\b/.test(norm)) {
    return isCardLike ? 'Cartão Mercado Pago' : 'Mercado Pago';
  }
  if (norm.includes('nubank')) {
    return isCardLike ? 'Cartão Nubank' : 'Conta Nubank';
  }
  if (norm.includes('santander')) {
    return isCardLike ? 'Cartão Santander' : 'Conta Santander';
  }
  if (norm.includes('c6')) {
    return isCardLike ? 'Cartão C6' : 'Conta C6';
  }
  if (norm.includes('btg')) {
    return isCardLike ? 'Cartão BTG' : 'Conta BTG';
  }
  // Avoid carrying over a combined "MP / Next" label into a clean split part
  const normOrig = normalizeText(originalVia);
  if (normOrig.includes('mp') && normOrig.includes('next')) {
    return isCardLike ? 'Cartão de Crédito' : 'Conta';
  }
  return originalVia || 'Conta';
}

function buildInitialSplitParts(target: SplitTarget): SplitPartDraft[] {
  const rawDesc =
    target.kind === 'transaction'
      ? target.transaction.desc
      : target.recurring.desc;
  const totalVal = Math.abs(
    target.kind === 'transaction'
      ? target.transaction.val
      : target.recurring.val
  );
  const origVia =
    target.kind === 'transaction'
      ? target.transaction.via
      : target.recurring.via;
  const origCat =
    target.kind === 'transaction'
      ? target.transaction.cat
      : target.recurring.cat;
  const origEnt: EntityType =
    target.kind === 'transaction'
      ? target.transaction.ent
      : normalizeText(target.recurring.ent).includes('pj')
        ? 'PJ'
        : 'PF';
  const origData =
    target.kind === 'transaction'
      ? target.transaction.data
      : new Date().toLocaleDateString('pt-BR');
  const origComp =
    target.kind === 'transaction' ? target.transaction.comp : '';
  const origDia =
    target.kind === 'recurring' ? target.recurring.diaVencimento : '-';
  const origObs =
    target.kind === 'transaction'
      ? target.transaction.obsLimpa ?? target.transaction.obs
      : target.recurring.obs;

  const isCardLike =
    (target.kind === 'transaction' && target.transaction.isCartao) ||
    normalizeText(`${rawDesc} ${origVia} ${origCat}`).includes('cart') ||
    normalizeText(`${rawDesc} ${origVia} ${origCat}`).includes('fatur');

  // Split by "+", "&", or spaced "/" (avoiding installment ratios like "2/10")
  let tokens: string[] = [];
  if (/\+/.test(rawDesc)) {
    tokens = rawDesc
      .split(/\s*\+\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (/&/.test(rawDesc)) {
    tokens = rawDesc
      .split(/\s*&\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else if (/\s+\/\s+/.test(rawDesc) && !/\d+\s*\/\s*\d+/.test(rawDesc)) {
    tokens = rawDesc
      .split(/\s+\/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // If the first token had a shared prefix like "Fatura Mercado Pago" + "Next", preserve clarity
  if (tokens.length >= 2) {
    const prefixMatch = tokens[0].match(
      /^(fatura|cart[aã]o|conta|boleto)\s+(.+)$/i
    );
    if (prefixMatch) {
      const prefix = prefixMatch[1];
      tokens = tokens.map((tok, i) =>
        i === 0
          ? tok
          : /^(fatura|cart[aã]o|conta|boleto)\s+/i.test(tok)
            ? tok
            : `${prefix} ${tok}`
      );
    }
  } else {
    tokens = [`${rawDesc} (Parte 1)`, `${rawDesc} (Parte 2)`];
  }

  const count = tokens.length;
  const totalCents = Math.round(totalVal * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainderCents = totalCents - baseCents * count;

  return tokens.map((partDesc, idx) => {
    const partCents = idx === count - 1 ? baseCents + remainderCents : baseCents;
    return {
      id: `split-part-${idx + 1}-${Date.now()}`,
      desc: partDesc,
      val: (partCents / 100).toFixed(2),
      via: inferViaForSplitPart(partDesc, origVia, isCardLike),
      cat: origCat,
      ent: origEnt,
      data: origData,
      comp: origComp,
      diaVencimento: origDia,
      obs: origObs,
    };
  });
}

export const SplitTransactionModal: React.FC<SplitTransactionModalProps> = ({
  target,
  spreadsheetTitle,
  initialHideValues = false,
  availableCategories,
  availableAccounts,
  onClose,
  onConfirmSplit,
}) => {
  const [parts, setParts] = useState<SplitPartDraft[]>([]);
  const [modalHideValues, setModalHideValues] = useState(initialHideValues);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setParts(buildInitialSplitParts(target));
      setModalHideValues(initialHideValues);
      setError(null);
    }
  }, [target, initialHideValues]);

  const accountSuggestions = useMemo(() => {
    const set = new Set<string>([
      'Cartão Mercado Pago',
      'Mercado Pago',
      'Cartão Next',
      'Conta Next',
      'Cartão C6',
      'Conta C6',
      'Cartão Nubank',
      'Conta Nubank',
      'Cartão Santander',
      'Conta Santander',
      ...availableAccounts,
    ]);
    return Array.from(set).filter(Boolean);
  }, [availableAccounts]);

  if (!target) return null;

  const originalDesc =
    target.kind === 'transaction'
      ? target.transaction.desc
      : target.recurring.desc;
  const originalVal = Math.abs(
    target.kind === 'transaction'
      ? target.transaction.val
      : target.recurring.val
  );
  const originalRowNumber =
    target.kind === 'transaction'
      ? target.transaction.sheetRowNumber
      : target.recurring.sheetRowNumber;

  const fmtLocalBRL = (val: number) =>
    modalHideValues ? HIDDEN_VALUE_MASK : fmtBRL(val, { forceVisible: true });

  const parsedParts = parts.map((p) => {
    const num = parseBRL(String(p.val));
    return {
      ...p,
      numericVal: Number.isFinite(num) ? Math.max(0, Math.round(num * 100) / 100) : 0,
    };
  });

  const sumParts =
    Math.round(parsedParts.reduce((acc, p) => acc + p.numericVal, 0) * 100) /
    100;
  const diff = Math.round((sumParts - originalVal) * 100) / 100;

  const isValid =
    parsedParts.length >= 2 &&
    parsedParts.every((p) => p.desc.trim().length > 0 && p.numericVal > 0);

  const updatePart = (
    idx: number,
    updater: (prev: SplitPartDraft) => SplitPartDraft
  ) => {
    setParts((prev) => prev.map((p, i) => (i === idx ? updater(p) : p)));
  };

  const handleAddPart = () => {
    const last = parts[parts.length - 1];
    setParts((prev) => [
      ...prev,
      {
        id: `split-part-${Date.now()}-${prev.length + 1}`,
        desc: '',
        val: '0.00',
        via: last?.via || 'Conta',
        cat: last?.cat || 'Outros',
        ent: last?.ent || 'PF',
        data: last?.data || new Date().toLocaleDateString('pt-BR'),
        comp: last?.comp || '',
        diaVencimento: last?.diaVencimento || '-',
        obs: '',
      },
    ]);
  };

  const handleRemovePart = (idx: number) => {
    if (parts.length <= 2) return;
    setParts((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isValid) {
      setError(
        'Preencha a descrição e um valor maior que zero para cada conta separada.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onConfirmSplit({
        target,
        parts: parsedParts.map((p) => ({
          desc: p.desc.trim(),
          val: p.numericVal,
          via: p.via.trim() || 'Conta',
          cat: p.cat.trim() || 'Outros',
          ent: p.ent,
          data: p.data.trim(),
          comp: p.comp.trim(),
          diaVencimento: p.diaVencimento.trim() || '-',
          obs: p.obs.trim(),
        })),
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível separar a conta na planilha. Tente novamente.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="split-tx-title"
        className="bg-white dark:bg-slate-900 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Split className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="split-tx-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                Separar conta em lançamentos individuais
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {spreadsheetTitle} · Linha {originalRowNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setModalHideValues((prev) => !prev)}
              aria-pressed={!modalHideValues}
              title={
                modalHideValues
                  ? 'Mostrar valores nesta janela'
                  : 'Ocultar valores nesta janela'
              }
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold border rounded-lg transition-colors shrink-0 ${
                modalHideValues
                  ? 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-900/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
              }`}
            >
              {modalHideValues ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Mostrar</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Ocultar</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label="Fechar"
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4"
        >
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Original vs Split Sum Banner */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Registro atual na planilha
                </p>
                <p className="font-bold text-slate-900 dark:text-slate-100">{originalDesc}</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Total original
                </p>
                <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtLocalBRL(originalVal)}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                Soma das {parts.length} contas separadas:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {fmtLocalBRL(sumParts)}
                </strong>
              </span>
              {Math.abs(diff) <= 0.01 ? (
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Soma igual ao valor original
                </span>
              ) : (
                <span className="font-semibold text-amber-800 dark:text-amber-300">
                  Diferença de {diff > 0 ? '+' : '-'}
                  {fmtLocalBRL(Math.abs(diff))} (permitido se quiser corrigir o
                  valor)
                </span>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {target.kind === 'transaction' ? (
              <>
                A linha <strong>{originalRowNumber}</strong> será atualizada
                para a 1ª conta e as demais serão adicionadas como novas linhas{' '}
                <strong>Manual e Pendente</strong> na planilha, para você
                pagar cada uma separadamente com seu próprio comprovante.
              </>
            ) : (
              <>
                A conta fixa da linha <strong>{originalRowNumber}</strong> será
                atualizada para a 1ª conta e as demais serão adicionadas como
                novas contas fixas separadas na aba de Recorrentes.
              </>
            )}
          </p>

          {/* Parts Editor */}
          <div className="space-y-3">
            {parts.map((part, idx) => (
              <div
                key={part.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-800 dark:text-indigo-300">
                    Conta {idx + 1}
                    {idx === 0
                      ? ' (substitui a linha atual)'
                      : ' (nova linha na planilha)'}
                  </span>
                  {parts.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemovePart(idx)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remover
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Descrição
                    </label>
                    <input
                      type="text"
                      value={part.desc}
                      onChange={(e) =>
                        updatePart(idx, (p) => ({ ...p, desc: e.target.value }))
                      }
                      placeholder="Ex: Fatura Mercado Pago"
                      className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Valor (R$)
                    </label>
                    {modalHideValues ? (
                      <button
                        type="button"
                        onClick={() => setModalHideValues(false)}
                        className="w-full min-h-[34px] px-2.5 py-2 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-lg inline-flex items-center justify-between gap-1"
                      >
                        <span>{HIDDEN_VALUE_MASK}</span>
                        <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      </button>
                    ) : (
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={part.val}
                        onChange={(e) =>
                          updatePart(idx, (p) => ({
                            ...p,
                            val: e.target.value,
                          }))
                        }
                        className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Esfera
                    </label>
                    <select
                      value={part.ent}
                      onChange={(e) =>
                        updatePart(idx, (p) => ({
                          ...p,
                          ent: e.target.value as EntityType,
                        }))
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="PF">PF</option>
                      <option value="PJ">PJ</option>
                      <option value="Neutra">Neutra</option>
                    </select>
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Conta / Cartão
                    </label>
                    <input
                      type="text"
                      list="split-accounts-list"
                      value={part.via}
                      onChange={(e) =>
                        updatePart(idx, (p) => ({ ...p, via: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Categoria
                    </label>
                    <input
                      type="text"
                      list="split-categories-list"
                      value={part.cat}
                      onChange={(e) =>
                        updatePart(idx, (p) => ({ ...p, cat: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={handleAddPart}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar mais uma conta separada
          </button>

          <datalist id="split-accounts-list">
            {accountSuggestions.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
          <datalist id="split-categories-list">
            {availableCategories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>

          {/* Footer inside form */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 rounded-xl transition-colors"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={!isValid || submitting}
              className="min-h-[42px] px-5 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Atualizando planilha...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Separar em {parts.length} contas na planilha</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
