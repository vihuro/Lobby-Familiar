import React, { useMemo } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  CalendarRange,
  ClipboardCheck,
  CreditCard,
  LayoutDashboard,
  ListFilter,
  Mic,
  Plus,
  Repeat,
  ShieldAlert,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  LiveSpreadsheetState,
  TabId,
} from '../types/finance';
import { splitBankAndBenefitBalances } from '../utils/bankAccounts';
import { fmtBRL, HIDDEN_VALUE_MASK } from '../utils/format';
import {
  computeMonthLedger,
  shouldIncludeUnlaunchedRecurrings,
} from '../utils/monthlyLedger';

interface LobbyHomeTabProps {
  user: User;
  liveSheet: LiveSpreadsheetState | null;
  hideValues: boolean;
  onOpenFinanceTab: (tab: TabId) => void;
  onOpenVoiceChat: () => void;
  onOpenReceiptAnalyzer: () => void;
  onOpenNewTransaction: () => void;
}

const PLANNED_FAMILY_MODULES = [
  {
    index: '01.',
    name: 'Agenda e Compromissos',
    desc: 'Consultas, rotina escolar, aniversários e lembretes compartilhados da casa.',
  },
  {
    index: '02.',
    name: 'Casa e Manutenção',
    desc: 'Revisões, garantias, fornecedores de confiança e cuidados recorrentes do lar.',
  },
  {
    index: '03.',
    name: 'Compras e Listas',
    desc: 'Lista de mercado compartilhada, reposições mensais e itens planejados.',
  },
  {
    index: '04.',
    name: 'Saúde e Documentos',
    desc: 'Histórico médico, vacinas, seguros e documentos importantes da família.',
  },
];

export const LobbyHomeTab: React.FC<LobbyHomeTabProps> = ({
  user,
  liveSheet,
  hideValues,
  onOpenFinanceTab,
  onOpenVoiceChat,
  onOpenReceiptAnalyzer,
  onOpenNewTransaction,
}) => {
  const firstName =
    user.displayName?.trim().split(/\s+/)[0] ||
    user.email?.split('@')[0] ||
    'Família';

  const todayFormatted = useMemo(() => {
    try {
      const formatted = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(new Date());
      return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    } catch {
      return '';
    }
  }, []);

  const financeSnapshot = useMemo(() => {
    if (!liveSheet) return null;
    const { parsed } = liveSheet;
    const activeMonth =
      parsed.monthlyProjections.find((m) => m.tipo === 'Em Andamento') ||
      parsed.monthlyProjections[0];

    const ledger = activeMonth
      ? computeMonthLedger({
          monthLabel: activeMonth.label,
          transactions: parsed.transactions,
          recurrings: parsed.recurrings,
          installments: parsed.installments,
          includeUnlaunchedRecurrings: shouldIncludeUnlaunchedRecurrings(
            activeMonth,
            parsed.transactions
          ),
        })
      : null;

    const pendingCount = ledger
      ? ledger.effectiveExpenses.filter((i) => i.status !== 'pago').length
      : 0;
    const pendingTotal = ledger ? ledger.despesasPendentes : 0;

    const balanceSplit = splitBankAndBenefitBalances(parsed.bankBalances);

    return {
      activeMonthLabel: activeMonth?.label || 'Mês atual',
      monthBalance: ledger ? ledger.saldoMes : (activeMonth?.saldoMes ?? 0),
      monthExpense: ledger ? ledger.totalDespesas : (activeMonth?.desp ?? 0),
      pendingCount,
      pendingTotal,
      totalBankBalance: balanceSplit.cashTotal,
      benefitBalanceTotal: balanceSplit.benefitTotal,
      hasBankBalances: balanceSplit.cashAccounts.length > 0,
      transactionsCount: parsed.transactions.length,
      recurringsCount: parsed.recurrings.length,
    };
  }, [liveSheet]);

  const financeShortcuts: Array<{
    tab: TabId;
    label: string;
    detail: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      tab: 'resumo',
      label: 'Resumo Geral',
      detail: 'Saldos, visão consolidada e saúde do orçamento familiar',
      icon: LayoutDashboard,
    },
    {
      tab: 'pendencias',
      label: 'Contas do Mês',
      detail: 'Acompanhar o que falta pagar, separar contas e dar baixa',
      icon: ClipboardCheck,
    },
    {
      tab: 'mensal',
      label: 'Visão Mensal',
      detail: 'Projeção mês a mês de entradas, saídas e saldo acumulado',
      icon: CalendarRange,
    },
    {
      tab: 'lancamentos',
      label: 'Extrato',
      detail: 'Lançamentos completos da família, filtros e importação CSV',
      icon: ListFilter,
    },
    {
      tab: 'parcelas',
      label: 'Parcelas',
      detail: 'Cronograma de compras parceladas nos cartões da família',
      icon: CreditCard,
    },
    {
      tab: 'recorrentes',
      label: 'Contas Fixas',
      detail: 'Compromissos mensais recorrentes da casa',
      icon: Repeat,
    },
    {
      tab: 'auditoria',
      label: 'Auditoria',
      detail: 'Conferência de contas, saldos e pendências fiscais',
      icon: ShieldAlert,
    },
  ];

  const displayMoney = (val: number) =>
    hideValues ? HIDDEN_VALUE_MASK : fmtBRL(val);

  return (
    <div className="space-y-8">
      {/* Greeting & Family Context */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-indigo-700 dark:text-indigo-400">
              Lobby Familiar
            </span>
            {todayFormatted && (
              <>
                <span aria-hidden="true">·</span>
                <span>{todayFormatted}</span>
              </>
            )}
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Olá, {firstName}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            Central compartilhada para organizar os assuntos da família. Acesse
            o módulo ativo abaixo ou entre direto nas tarefas do dia.
          </p>
        </div>
      </section>

      {/* Primary Focal Anchor: Active Module — Finanças da Família */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  Módulo ativo
                </span>
                {liveSheet && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[260px]">
                      {liveSheet.title}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Atualizado às {liveSheet.lastSyncedAt}</span>
                  </>
                )}
              </div>
              <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Finanças da Família
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Orçamento familiar PF &amp; PJ salvo em tempo real no banco de
                dados dedicado em nuvem.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenFinanceTab('resumo')}
              disabled={!liveSheet}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Abrir Finanças da Família
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>

        {/* Live Snapshot Strip */}
        {financeSnapshot ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
            <div className="p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {financeSnapshot.hasBankBalances
                  ? 'Saldo consolidado em contas'
                  : `Saldo previsto (${financeSnapshot.activeMonthLabel})`}
              </p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {displayMoney(
                  financeSnapshot.hasBankBalances
                    ? financeSnapshot.totalBankBalance
                    : financeSnapshot.monthBalance
                )}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {financeSnapshot.hasBankBalances
                  ? financeSnapshot.benefitBalanceTotal > 0
                    ? `Apenas contas bancárias · +${displayMoney(financeSnapshot.benefitBalanceTotal)} em vales à parte`
                    : 'Soma atual das contas bancárias'
                  : `Projeção de ${financeSnapshot.activeMonthLabel}`}
              </p>
            </div>

            <div className="p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Contas em aberto ({financeSnapshot.activeMonthLabel})
              </p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {displayMoney(financeSnapshot.pendingTotal)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {financeSnapshot.pendingCount}{' '}
                {financeSnapshot.pendingCount === 1
                  ? 'lançamento pendente'
                  : 'lançamentos pendentes'}
              </p>
            </div>

            <div className="p-5 sm:p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Base sincronizada
              </p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {financeSnapshot.transactionsCount}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Lançamentos · {financeSnapshot.recurringsCount} contas fixas
              </p>
            </div>
          </div>
        ) : (
          <div className="p-6 text-sm text-slate-600 dark:text-slate-400 bg-slate-50/50 dark:bg-slate-800/40">
            Base financeira ainda não conectada nesta sessão.
          </div>
        )}

        {/* Direct Working Actions */}
        {liveSheet && (
          <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenFinanceTab('pendencias')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              Ver Contas do Mês
            </button>

            <button
              type="button"
              onClick={onOpenVoiceChat}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-lg transition-colors whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              Lançar por Chat / Voz
            </button>

            <button
              type="button"
              onClick={onOpenReceiptAnalyzer}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              Enviar Comprovante IA
            </button>

            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
              Novo Lançamento
            </button>
          </div>
        )}
      </section>

      {/* Secondary Balanced Grid: Working Finance Shortcuts + Planned Family Modules */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Direct Module Areas */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Áreas de Finanças da Família
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Acesso direto a cada visão do módulo financeiro.
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {financeShortcuts.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  disabled={!liveSheet}
                  onClick={() => onOpenFinanceTab(item.tab)}
                  className="w-full px-6 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 disabled:opacity-50 transition-colors group"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 group-hover:text-indigo-700 dark:group-hover:text-indigo-400 transition-colors shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.label}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors shrink-0" />
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Structured Roadmap for Upcoming Family Modules (Non-clickable Editorial List) */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Expansão do Lobby Familiar
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Estrutura preparada para centralizar outras frentes da casa.
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {PLANNED_FAMILY_MODULES.map((mod) => (
              <div key={mod.index} className="px-6 py-4 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <span className="font-mono text-slate-400 dark:text-slate-500 mr-1.5">
                      {mod.index}
                    </span>
                    {mod.name}
                  </h4>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                    Em breve
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {mod.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
