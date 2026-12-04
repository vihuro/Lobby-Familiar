import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Landmark, Loader2, X } from 'lucide-react';
import {
  BankAccountCategory,
  BankBalance,
  DetectedSheetSchema,
  SheetTabData,
} from '../types/finance';
import {
  AccountBalancePayload,
  buildAccountBalanceRowPreview,
  SALDOS_DEFAULT_TAB_TITLE,
} from '../utils/tablePreview';
import { fmtBRL, parseBRL } from '../utils/format';

interface AccountBalanceModalProps {
  isOpen: boolean;
  editingAccount?: BankBalance | null;
  defaultCategory?: BankAccountCategory;
  onClose: () => void;
  spreadsheetTitle: string;
  currentUserLabel: string;
  saldosSchema?: DetectedSheetSchema;
  availableTabs: SheetTabData[];
  onSaveAccountBalance: (params: {
    editingAccount?: BankBalance | null;
    payload: AccountBalancePayload;
    rowValues: Array<string | number>;
    targetTabTitle: string;
    needsCreateTab: boolean;
  }) => Promise<void>;
}

interface BankPreset {
  label: string;
  entity: 'PF' | 'PJ';
  category: BankAccountCategory;
}

const BANK_PRESETS: BankPreset[] = [
  { label: 'C6 Bank (PF)', entity: 'PF', category: 'Conta Corrente' },
  { label: 'Santander (PF)', entity: 'PF', category: 'Conta Corrente' },
  { label: 'BTG Pactual', entity: 'PF', category: 'Investimento' },
  { label: 'Nubank (Conta)', entity: 'PF', category: 'Conta Corrente' },
  { label: 'Conta PJ', entity: 'PJ', category: 'Conta Corrente' },
  { label: 'Itaú', entity: 'PF', category: 'Conta Corrente' },
  { label: 'Banco Inter', entity: 'PF', category: 'Conta Corrente' },
  { label: 'XP Investimentos', entity: 'PF', category: 'Investimento' },
  { label: 'Mercado Pago', entity: 'PF', category: 'Conta Corrente' },
  { label: 'Swile (VA)', entity: 'PF', category: 'Benefício / Carteira' },
];

const CATEGORIES: BankAccountCategory[] = [
  'Conta Corrente',
  'Investimento',
  'Reserva',
  'Benefício / Carteira',
  'Outro',
];

export const AccountBalanceModal: React.FC<AccountBalanceModalProps> = ({
  isOpen,
  editingAccount,
  defaultCategory = 'Conta Corrente',
  onClose,
  spreadsheetTitle,
  currentUserLabel,
  saldosSchema,
  availableTabs,
  onSaveAccountBalance,
}) => {
  const isDbMode = /sqlite|postgresql|banco de dados/i.test(spreadsheetTitle);
  const [label, setLabel] = useState('');
  const [entity, setEntity] = useState<'PF' | 'PJ'>('PF');
  const [category, setCategory] = useState<BankAccountCategory>(defaultCategory);
  const [valStr, setValStr] = useState('');
  const [obs, setObs] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep('form');
    setError(null);
    if (editingAccount) {
      setLabel(editingAccount.label);
      setEntity(editingAccount.entity);
      setCategory(editingAccount.category);
      setValStr(String(editingAccount.value));
      // Strip auto-generated detail prefix/date if present so user edits clean observation
      const cleanObs = editingAccount.detail
        .replace(/Atualizado em \d{2}\/\d{2}\/\d{4}(\s+\d{2}:\d{2})?/gi, '')
        .replace(/(Resumo Geral|Conciliação & Auditoria|Saldos Contas)/gi, '')
        .replace(/^\s*·\s*|\s*·\s*$/g, '')
        .trim();
      setObs(cleanObs);
    } else {
      setLabel('');
      setEntity('PF');
      setCategory(defaultCategory);
      setValStr('');
      setObs('');
    }
  }, [isOpen, editingAccount, defaultCategory]);

  if (!isOpen) return null;

  const isUpdatingSaldosRow = Boolean(
    editingAccount &&
      editingAccount.source === 'saldos_tab' &&
      editingAccount.sheetRowNumber
  );

  const targetTabTitle = saldosSchema?.tabTitle || SALDOS_DEFAULT_TAB_TITLE;
  const tabAlreadyExists = availableTabs.some((t) => t.title === targetTabTitle);
  const needsCreateTab = !tabAlreadyExists;

  const parsedVal = /\d/.test(valStr) ? parseBRL(valStr) : NaN;
  const isFormValid = label.trim().length > 0 && Number.isFinite(parsedVal);

  const nowStr = new Date().toLocaleDateString('pt-BR');
  const payload: AccountBalancePayload = {
    label: label.trim(),
    entity,
    category,
    value: Number.isFinite(parsedVal) ? Number(parsedVal.toFixed(2)) : 0,
    updatedAt: nowStr,
    updatedBy: currentUserLabel || undefined,
    obs: obs.trim() || undefined,
  };

  const existingRawRow =
    isUpdatingSaldosRow && editingAccount?.sheetRowNumber
      ? availableTabs.find((t) => t.title === targetTabTitle)?.rows?.[
          editingAccount.sheetRowNumber - 1
        ]
      : undefined;

  const preview = buildAccountBalanceRowPreview(
    saldosSchema,
    payload,
    existingRawRow
  );

  const handleApplyPreset = (preset: BankPreset) => {
    setLabel(preset.label);
    setEntity(preset.entity);
    setCategory(preset.category);
  };

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isFormValid) {
      setError('Informe o nome da conta e um saldo numérico válido (pode ser 0 ou negativo).');
      return;
    }
    setStep('confirm');
  };

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onSaveAccountBalance({
        editingAccount,
        payload,
        rowValues: preview.values,
        targetTabTitle,
        needsCreateTab,
      });
      setStep('form');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isDbMode
            ? 'Erro ao salvar saldo da conta no banco de dados.'
            : 'Erro ao salvar saldo da conta no Google Sheets.'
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
        aria-labelledby="account-balance-modal-title"
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="account-balance-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                {step === 'confirm'
                  ? isDbMode
                    ? 'Confirmar saldo no banco de dados'
                    : 'Confirmar saldo na planilha'
                  : editingAccount
                    ? `Atualizar saldo · ${editingAccount.label}`
                    : 'Adicionar Conta / Saldo Bancário'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {isDbMode ? 'Base ativa:' : 'Planilha:'} {spreadsheetTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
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
                    {isDbMode
                      ? editingAccount
                        ? `Atualizaremos o saldo de "${label.trim()}" diretamente no banco de dados.`
                        : `Registraremos a conta "${label.trim()}" diretamente no banco de dados.`
                      : needsCreateTab
                        ? `Criaremos a aba "${targetTabTitle}" na sua planilha e registraremos esta conta com segurança (sem alterar fórmulas das outras abas).`
                        : isUpdatingSaldosRow
                          ? `Atualizaremos o saldo na linha ${editingAccount?.sheetRowNumber} da aba "${targetTabTitle}".`
                          : `Registraremos este saldo atualizado na aba "${targetTabTitle}" (que passa a ser a referência oficial de saldos por conta).`}
                  </p>
                  {currentUserLabel && (
                    <p>
                      Registrado por: <strong>{currentUserLabel}</strong>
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
                  Voltar
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Salvando...
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Confirmar e salvar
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

              {!editingAccount && (
                <div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                    Atalhos de bancos e corretoras
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {BANK_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleApplyPreset(preset)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                          label === preset.label
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nome da Conta / Instituição
                </label>
                <input
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ex: Santander (PF), BTG Pactual, Nubank, Conta PJ..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Saldo Atual (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={valStr}
                    onChange={(e) => setValStr(e.target.value)}
                    placeholder="0,00"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                    Aceita valor negativo (cheque especial)
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Entidade
                  </label>
                  <select
                    value={entity}
                    onChange={(e) => setEntity(e.target.value as 'PF' | 'PJ')}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  >
                    <option value="PF">PF (Pessoal)</option>
                    <option value="PJ">PJ (Empresa)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tipo de Conta
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as BankAccountCategory)
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {category === 'Benefício / Carteira' && (
                <p className="rounded-lg border border-violet-200 dark:border-violet-800/60 bg-violet-50/70 dark:bg-violet-950/30 px-3 py-2 text-[11px] text-violet-900 dark:text-violet-200">
                  Saldos de benefícios/vales (como Swile, VA/VR, Alelo, Flash)
                  ficam registrados à parte e{' '}
                  <strong>não entram na soma do dinheiro em conta</strong>.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  value={obs}
                  onChange={(e) => setObs(e.target.value)}
                  placeholder="Ex: Conta corrente + CDB liquidez diária, caixinha de emergência..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!isFormValid}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-lg transition-colors"
                >
                  Revisar e salvar
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
