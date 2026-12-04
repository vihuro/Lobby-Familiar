import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Lock, PenLine, X } from 'lucide-react';
import {
  DetectedSheetSchema,
  EntityType,
  RecurringCommitment,
  SheetTabData,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  buildTransactionRowPreview,
  NewTransactionPayload,
} from '../utils/tablePreview';
import { ENUM_LABELS } from '../utils/financeEnums';
import { fmtBRL, parseBRL } from '../utils/format';

interface NewTransactionModalProps {
  isOpen: boolean;
  editingTransaction?: Transaction | null;
  recurringDraft?: {
    recurring: RecurringCommitment;
    monthLabel: string;
  } | null;
  onClose: () => void;
  spreadsheetTitle: string;
  currentUserLabel: string;
  availableTabs: SheetTabData[];
  lancamentosSchema?: DetectedSheetSchema;
  availableMonths: string[];
  availableCategories: string[];
  onConfirmAppend: (
    tabTitle: string,
    rowValues: Array<string | number>,
    meta?: { recurringId?: string }
  ) => Promise<void>;
  onConfirmUpdateRow: (
    tabTitle: string,
    rowIndex1Based: number,
    rowValues: Array<string | number>,
    originalTx?: Transaction
  ) => Promise<void>;
}

const STANDARD_CATEGORIES = Object.values(ENUM_LABELS.cat);
const STANDARD_VIAS = Object.values(ENUM_LABELS.via);

export const NewTransactionModal: React.FC<NewTransactionModalProps> = ({
  isOpen,
  editingTransaction,
  recurringDraft,
  onClose,
  spreadsheetTitle,
  currentUserLabel,
  availableTabs,
  lancamentosSchema,
  availableMonths,
  availableCategories,
  onConfirmAppend,
  onConfirmUpdateRow,
}) => {
  const isEditing = Boolean(editingTransaction);
  const isRecurringMonthAdjust = Boolean(!editingTransaction && recurringDraft);
  const isDbMode = /sqlite|postgresql|banco de dados/i.test(spreadsheetTitle);
  const todayFormatted = new Date().toLocaleDateString('pt-BR');
  const defaultTab =
    lancamentosSchema?.tabTitle || availableTabs[0]?.title || 'Lançamentos';

  const monthOptions = useMemo(() => {
    const set = new Set<string>(availableMonths);
    if (set.size === 0) {
      const m = new Date().toLocaleDateString('pt-BR', {
        month: 'long',
        year: 'numeric',
      });
      set.add(m.replace(' de ', '/').toLowerCase());
    }
    return Array.from(set);
  }, [availableMonths]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>([
      ...availableCategories,
      ...STANDARD_CATEGORIES,
    ]);
    return Array.from(set);
  }, [availableCategories]);

  const [targetTab, setTargetTab] = useState(defaultTab);
  const [data, setData] = useState(todayFormatted);
  const [comp, setComp] = useState(monthOptions[0] || '');
  const [desc, setDesc] = useState('');
  const [tipo, setTipo] = useState<TransactionType>('Despesa');
  const [cat, setCat] = useState(categoryOptions[0] || 'Outros');
  const [valStr, setValStr] = useState('');
  const [ent, setEnt] = useState<EntityType>('PF');
  const [via, setVia] = useState('Conta C6');
  const [status, setStatus] = useState('Pendente');
  const [obs, setObs] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep('form');
    setError(null);
    if (editingTransaction) {
      setTargetTab(editingTransaction.tabTitle || defaultTab);
      setData(editingTransaction.data || todayFormatted);
      setComp(editingTransaction.comp || monthOptions[0] || '');
      setDesc(editingTransaction.desc);
      setTipo(editingTransaction.tipo);
      setCat(editingTransaction.cat || 'Outros');
      setValStr(String(Math.abs(editingTransaction.val)));
      setEnt(editingTransaction.ent);
      setVia(editingTransaction.via || 'Conta C6');
      setStatus(editingTransaction.status || 'Confirmado');
      setObs(editingTransaction.obsLimpa ?? editingTransaction.obs ?? '');
    } else if (recurringDraft) {
      const rec = recurringDraft.recurring;
      setTargetTab(defaultTab);
      setData(todayFormatted);
      setComp(recurringDraft.monthLabel || monthOptions[0] || '');
      setDesc(rec.desc);
      setTipo(rec.tipo);
      setCat(rec.cat || categoryOptions[0] || 'Outros');
      setValStr(String(Math.abs(rec.val)));
      setEnt(rec.ent.toUpperCase().includes('PJ') ? 'PJ' : 'PF');
      setVia(rec.via || 'Conta C6');
      setStatus('Pendente');
      setObs(rec.obs || '');
    } else {
      setTargetTab(defaultTab);
      setData(todayFormatted);
      setComp(monthOptions[0] || '');
      setDesc('');
      setTipo('Despesa');
      setCat(categoryOptions[0] || 'Alimentação');
      setValStr('');
      setEnt('PF');
      setVia('Conta C6');
      setStatus('Pendente');
      setObs('');
    }
  }, [isOpen, editingTransaction, recurringDraft, defaultTab]);

  const existingRawRow = useMemo(() => {
    if (!editingTransaction) return undefined;
    const tab = availableTabs.find((t) => t.title === targetTab);
    return tab?.rows?.[editingTransaction.sheetRowNumber - 1];
  }, [editingTransaction, availableTabs, targetTab]);

  if (!isOpen) return null;

  const isExportedEdit = Boolean(
    editingTransaction &&
      editingTransaction.origem === 'EXPORTADO' &&
      editingTransaction.statusEnum === 'CONFIRMADO'
  );

  const parsedVal =
    isExportedEdit && editingTransaction
      ? Math.abs(editingTransaction.val)
      : parseBRL(valStr);
  const isFormValid =
    desc.trim().length > 0 && Number.isFinite(parsedVal) && parsedVal > 0;

  const activeSchema =
    lancamentosSchema && lancamentosSchema.tabTitle === targetTab
      ? lancamentosSchema
      : undefined;

  const resolvedOrigem =
    status !== 'Confirmado'
      ? 'MANUAL'
      : editingTransaction
        ? editingTransaction.origem
        : 'MANUAL';

  const txPayload: NewTransactionPayload = {
    data: data.trim() || todayFormatted,
    comp: comp || monthOptions[0] || '',
    desc: desc.trim(),
    tipo,
    cat,
    val: Number.isFinite(parsedVal) ? parsedVal : 0,
    ent,
    via: via.trim() || 'Conta C6',
    status,
    origem: resolvedOrigem,
    obs: obs.trim(),
    usuario: currentUserLabel,
    existingAutor: editingTransaction?.autor,
    auditMode: editingTransaction ? 'edit' : 'create',
    lockValue: isExportedEdit,
  };

  const preview = buildTransactionRowPreview(
    activeSchema,
    txPayload,
    existingRawRow
  );

  const resetAndClose = () => {
    setStep('form');
    setError(null);
    onClose();
  };

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isFormValid) {
      setError('Informe a descrição e um valor maior que zero.');
      return;
    }
    setStep('confirm');
  };

  const handleConfirmWrite = async () => {
    setSubmitting(true);
    setError(null);
    try {
      if (editingTransaction) {
        await onConfirmUpdateRow(
          targetTab,
          editingTransaction.sheetRowNumber,
          preview.values,
          editingTransaction
        );
      } else {
        await onConfirmAppend(
          targetTab,
          preview.values,
          recurringDraft
            ? { recurringId: recurringDraft.recurring.id }
            : undefined
        );
      }
      resetAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isDbMode
            ? 'Erro ao gravar o lançamento no banco de dados.'
            : 'Erro ao gravar o lançamento no Google Sheets.'
      );
      setStep('form');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-tx-title"
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="new-tx-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {step === 'confirm'
                ? isEditing
                  ? isDbMode
                    ? 'Confirmar edição no banco de dados'
                    : 'Confirmar edição na planilha'
                  : isRecurringMonthAdjust
                    ? `Confirmar ajuste em ${recurringDraft?.monthLabel}`
                    : isDbMode
                      ? 'Confirmar lançamento no banco de dados'
                      : 'Confirmar lançamento na planilha'
                : isEditing
                  ? isDbMode
                    ? 'Editar Lançamento'
                    : `Editar Lançamento (Linha ${editingTransaction?.sheetRowNumber})`
                  : isRecurringMonthAdjust
                    ? `Ajustar só para ${recurringDraft?.monthLabel}`
                    : 'Novo Lançamento Manual'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {step === 'confirm'
                ? 'Confira exatamente o que será gravado antes de enviar.'
                : `${isDbMode ? 'Base ativa' : 'Planilha'}: ${spreadsheetTitle}`}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Fechar"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {step === 'confirm' ? (
            <div className="space-y-5">
              <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-950 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">
                    {isEditing
                      ? isDbMode
                        ? 'Esta ação atualizará este lançamento no banco de dados.'
                        : `Esta ação atualizará a linha ${editingTransaction?.sheetRowNumber} na sua planilha do Google Sheets.`
                      : isDbMode
                        ? 'Esta ação gravará 1 novo lançamento (Origem: MANUAL) no banco de dados.'
                        : 'Esta ação adicionará 1 nova linha (Origem: MANUAL) na sua planilha do Google Sheets.'}
                  </p>
                  <p>
                    {isDbMode ? 'Base:' : 'Planilha:'}{' '}
                    <strong>{spreadsheetTitle}</strong> ·{' '}
                    {isDbMode ? 'Tabela:' : 'Aba:'} <strong>{targetTab}</strong>
                  </p>
                  {currentUserLabel && (
                    <p>
                      {isEditing ? 'Alteração registrada por:' : 'Lançado por:'}{' '}
                      <strong>{currentUserLabel}</strong>
                    </p>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {preview.headers.map((header, i) => {
                  const val = preview.values[i];
                  if (val === '' || val === undefined) return null;
                  return (
                    <div
                      key={`${header}-${i}`}
                      className="px-4 py-2.5 flex justify-between gap-4"
                    >
                      <span className="text-slate-500 dark:text-slate-400">{header}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100 text-right font-mono tabular-nums">
                        {typeof val === 'number' ? fmtBRL(val) : String(val)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800/60 text-xs text-red-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('form')}
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Voltar e editar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmWrite}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {isDbMode ? 'Salvando no banco de dados...' : 'Gravando na planilha...'}
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Confirmar e gravar
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleReview} className="space-y-4">
              {error && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800/60 text-xs text-red-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              {isRecurringMonthAdjust && recurringDraft && (
                <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-[11px] text-indigo-900 dark:text-indigo-200">
                  <strong>Ajuste pontual para {recurringDraft.monthLabel}:</strong>{' '}
                  ao salvar, este valor/status vale apenas para este mês e{' '}
                  <strong>não altera</strong> a conta fixa dos próximos meses.
                </div>
              )}

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  {editingTransaction?.origem === 'EXPORTADO' ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
                      <span>
                        Origem <strong>EXPORTADO</strong> — registro comprovado
                        em extrato oficial: <strong>valor e exclusão</strong>{' '}
                        ficam bloqueados; você pode ajustar categoria, descrição,
                        entidade, status ou observações.
                      </span>
                    </>
                  ) : (
                    <>
                      <PenLine className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>
                        Origem <strong>MANUAL</strong> — pode ser editado ou
                        excluído com confirmação até ser conciliado por CSV.
                      </span>
                    </>
                  )}
                </div>
                {currentUserLabel && (
                  <p className="text-slate-500 dark:text-slate-400 pl-5">
                    {isEditing ? (
                      <>
                        {editingTransaction?.autor ? (
                          <>
                            Criado por{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {editingTransaction.autor}
                            </strong>
                            {' · '}
                          </>
                        ) : null}
                        Editando como{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {currentUserLabel}
                        </strong>
                      </>
                    ) : (
                      <>
                        Será registrado automaticamente como{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {currentUserLabel}
                        </strong>
                      </>
                    )}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Aba de destino
                  </label>
                  <select
                    value={targetTab}
                    disabled={isEditing}
                    onChange={(e) => setTargetTab(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:bg-slate-50 dark:disabled:bg-slate-800/50 disabled:text-slate-500 dark:disabled:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  >
                    {availableTabs.map((t) => (
                      <option key={t.sheetId} value={t.title}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Data
                  </label>
                  <input
                    type="text"
                    value={data}
                    onChange={(e) => setData(e.target.value)}
                    placeholder="DD/MM/AAAA"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Competência
                  </label>
                  <input
                    type="text"
                    list="competencia-options"
                    value={comp}
                    onChange={(e) => setComp(e.target.value)}
                    placeholder="dezembro/2026"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                  <datalist id="competencia-options">
                    {monthOptions.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Descrição
                </label>
                <input
                  type="text"
                  required
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder="Ex: Supermercado, Pagamento DAS, Fatura C6..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <span>Valor (R$)</span>
                    {isExportedEdit && (
                      <span
                        title="Valor bloqueado porque este lançamento veio de extrato/documento oficial"
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400"
                      >
                        <Lock className="w-3 h-3" />
                        Fixo
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    disabled={isExportedEdit}
                    readOnly={isExportedEdit}
                    value={valStr}
                    onChange={(e) => {
                      if (!isExportedEdit) setValStr(e.target.value);
                    }}
                    placeholder="0,00"
                    className={`w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500 ${
                      isExportedEdit
                        ? 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50 text-slate-500 dark:text-slate-500 cursor-not-allowed'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500'
                    }`}
                  />
                  {isExportedEdit && (
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                      Bloqueado por prova de extrato
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tipo
                  </label>
                  <select
                    value={tipo}
                    onChange={(e) => setTipo(e.target.value as TransactionType)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  >
                    <option value="Despesa">Despesa</option>
                    <option value="Receita">Receita</option>
                    <option value="Liquidação">Liquidação</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Entidade
                  </label>
                  <select
                    value={ent}
                    onChange={(e) => setEnt(e.target.value as EntityType)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  >
                    <option value="PF">PF</option>
                    <option value="PJ">PJ</option>
                    <option value="Neutra">Neutra</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Categoria
                  </label>
                  <input
                    type="text"
                    list="category-options"
                    value={cat}
                    onChange={(e) => setCat(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                  <datalist id="category-options">
                    {categoryOptions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Conta / Cartão
                  </label>
                  <input
                    type="text"
                    list="via-options"
                    value={via}
                    onChange={(e) => setVia(e.target.value)}
                    placeholder="Conta C6, Cartão Santander, Conta PJ..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                  <datalist id="via-options">
                    {STANDARD_VIAS.map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  >
                    <option value="Confirmado">Confirmado</option>
                    <option value="Pendente">Pendente</option>
                    <option value="Projetado">Projetado</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Observação
                  </label>
                  <input
                    type="text"
                    value={obs}
                    onChange={(e) => setObs(e.target.value)}
                    placeholder="Comprovante, nota..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!isFormValid}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-lg transition-colors"
                >
                  Revisar e confirmar
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
