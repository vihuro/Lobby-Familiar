import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import {
  DetectedSheetSchema,
  RecurringCommitment,
  SheetTabData,
} from '../types/finance';
import {
  buildInstallmentRowPreview,
  buildRecurringRowPreview,
} from '../utils/tablePreview';
import { fmtBRL, parseBRL } from '../utils/format';

interface NewCommitmentModalProps {
  mode: 'parcela' | 'recorrente' | null;
  editingRecurring?: RecurringCommitment | null;
  onClose: () => void;
  spreadsheetTitle: string;
  currentUserLabel: string;
  availableTabs: SheetTabData[];
  schema?: DetectedSheetSchema;
  onConfirmAppend: (
    tabTitle: string,
    rowValues: Array<string | number>
  ) => Promise<void>;
  onConfirmUpdateRecurring?: (
    recurring: RecurringCommitment,
    tabTitle: string,
    rowValues: Array<string | number>
  ) => Promise<void>;
}

export const NewCommitmentModal: React.FC<NewCommitmentModalProps> = ({
  mode,
  editingRecurring,
  onClose,
  spreadsheetTitle,
  currentUserLabel,
  availableTabs,
  schema,
  onConfirmAppend,
  onConfirmUpdateRecurring,
}) => {
  const defaultTab =
    schema?.tabTitle ||
    availableTabs[0]?.title ||
    (mode === 'parcela' ? 'Parcelas' : 'Recorrentes');

  const isDbMode = /sqlite|postgresql|banco de dados/i.test(spreadsheetTitle);
  const isEditingRecurring = Boolean(mode === 'recorrente' && editingRecurring);
  const [targetTab, setTargetTab] = useState(defaultTab);
  const [desc, setDesc] = useState('');
  const [valStr, setValStr] = useState('');
  const [cartao, setCartao] = useState('C6 Bank');
  const [atual, setAtual] = useState('1');
  const [total, setTotal] = useState('10');
  const [fim, setFim] = useState('');
  const [tipoRec, setTipoRec] = useState<'Receita' | 'Despesa'>('Despesa');
  const [cat, setCat] = useState('Habitação');
  const [dia, setDia] = useState('10');
  const [ent, setEnt] = useState('PF');
  const [via, setVia] = useState('Conta C6');
  const [obs, setObs] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setTargetTab(defaultTab);
    setStep('form');
    setError(null);
    if (mode === 'recorrente' && editingRecurring) {
      setDesc(editingRecurring.desc);
      setTipoRec(editingRecurring.tipo);
      setCat(editingRecurring.cat || 'Outros');
      setValStr(String(Math.abs(editingRecurring.val)));
      setDia(editingRecurring.diaVencimento || '');
      setEnt(editingRecurring.ent.toUpperCase().includes('PJ') ? 'PJ' : 'PF');
      setVia(editingRecurring.via || 'Conta');
      setObs(editingRecurring.obs || '');
    } else {
      setDesc('');
      setValStr('');
      setObs('');
    }
  }, [mode, editingRecurring, defaultTab]);

  if (!mode) return null;

  const parsedVal = parseBRL(valStr);
  const isFormValid =
    desc.trim().length > 0 && Number.isFinite(parsedVal) && parsedVal > 0;

  const activeSchema =
    schema && schema.tabTitle === targetTab ? schema : undefined;

  const preview =
    mode === 'parcela'
      ? buildInstallmentRowPreview(activeSchema, {
          cartao: cartao.trim() || 'Cartão',
          desc: desc.trim(),
          atual: Math.max(1, parseInt(atual, 10) || 1),
          total: Math.max(1, parseInt(total, 10) || 1),
          valor: Number.isFinite(parsedVal) ? parsedVal : 0,
          fim: fim.trim() || 'A definir',
          status: 'Ativa',
          usuario: currentUserLabel,
        })
      : buildRecurringRowPreview(activeSchema, {
          desc: desc.trim(),
          tipo: tipoRec,
          cat: cat.trim() || 'Recorrente',
          val: Number.isFinite(parsedVal) ? parsedVal : 0,
          diaVencimento: dia.trim() || '10',
          ent,
          via: via.trim() || 'Conta',
          status: 'Ativo',
          obs: obs.trim(),
          usuario: currentUserLabel,
        });

  const resetAndClose = () => {
    setStep('form');
    setError(null);
    setDesc('');
    setValStr('');
    setObs('');
    onClose();
  };

  const handleConfirmWrite = async () => {
    setSubmitting(true);
    setError(null);
    try {
      if (isEditingRecurring && editingRecurring && onConfirmUpdateRecurring) {
        await onConfirmUpdateRecurring(
          editingRecurring,
          targetTab,
          preview.values
        );
      } else {
        await onConfirmAppend(targetTab, preview.values);
      }
      resetAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erro ao gravar o registro.'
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
        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {step === 'confirm'
                ? isEditingRecurring
                  ? 'Confirmar alteração da conta fixa'
                  : isDbMode
                    ? 'Confirmar gravação no banco de dados'
                    : 'Confirmar gravação na planilha'
                : mode === 'parcela'
                  ? 'Novo Parcelamento'
                  : isEditingRecurring
                    ? 'Editar Conta Fixa (todos os meses)'
                    : 'Novo Compromisso Recorrente'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isDbMode ? 'Base ativa:' : 'Planilha:'} {spreadsheetTitle}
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
                    {isEditingRecurring
                      ? isDbMode
                        ? 'Esta ação atualizará a conta fixa no banco de dados (vale para os próximos meses sem alterar lançamentos já pagos).'
                        : 'Esta ação atualizará a conta fixa na sua planilha do Google Sheets.'
                      : isDbMode
                        ? 'Esta ação gravará 1 novo registro no banco de dados.'
                        : 'Esta ação adicionará 1 nova linha na sua planilha do Google Sheets.'}
                  </p>
                  <p>
                    {isDbMode ? 'Base:' : 'Planilha:'}{' '}
                    <strong>{spreadsheetTitle}</strong> ·{' '}
                    {isDbMode ? 'Tabela:' : 'Aba:'} <strong>{targetTab}</strong>
                  </p>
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
                      <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums text-right">
                        {typeof val === 'number' && header.toLowerCase().includes('valor')
                          ? fmtBRL(val)
                          : String(val)}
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
                      Gravando...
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
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (isFormValid) setStep('confirm');
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Aba de destino
                </label>
                <select
                  value={targetTab}
                  onChange={(e) => setTargetTab(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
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
                  Descrição
                </label>
                <input
                  type="text"
                  required
                  value={desc}
                  onChange={(e) => setDesc(e.target.value)}
                  placeholder={
                    mode === 'parcela'
                      ? 'Ex: Notebook Dell, Óculos Ray-Ban...'
                      : 'Ex: Aluguel, Internet Fibra, Salário...'
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                />
              </div>

              {mode === 'parcela' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Cartão / Banco
                      </label>
                      <input
                        type="text"
                        value={cartao}
                        onChange={(e) => setCartao(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Valor Mensal (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={valStr}
                        onChange={(e) => setValStr(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Parcela Atual
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={atual}
                        onChange={(e) => setAtual(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Total Parcelas
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={total}
                        onChange={(e) => setTotal(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Mês Término
                      </label>
                      <input
                        type="text"
                        value={fim}
                        onChange={(e) => setFim(e.target.value)}
                        placeholder="Out/2027"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Valor Mensal (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={valStr}
                        onChange={(e) => setValStr(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tipo
                      </label>
                      <select
                        value={tipoRec}
                        onChange={(e) =>
                          setTipoRec(e.target.value as 'Receita' | 'Despesa')
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      >
                        <option value="Despesa">Despesa</option>
                        <option value="Receita">Receita</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Dia Vencimento
                      </label>
                      <input
                        type="text"
                        value={dia}
                        onChange={(e) => setDia(e.target.value)}
                        placeholder="10"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Categoria
                      </label>
                      <input
                        type="text"
                        value={cat}
                        onChange={(e) => setCat(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Entidade
                      </label>
                      <select
                        value={ent}
                        onChange={(e) => setEnt(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      >
                        <option value="PF">PF</option>
                        <option value="PJ">PJ</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Conta / Cartão
                      </label>
                      <input
                        type="text"
                        value={via}
                        onChange={(e) => setVia(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Observação
                    </label>
                    <input
                      type="text"
                      value={obs}
                      onChange={(e) => setObs(e.target.value)}
                      placeholder="Opcional"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}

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
