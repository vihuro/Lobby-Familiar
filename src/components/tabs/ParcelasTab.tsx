import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus } from 'lucide-react';
import { Installment, InstallmentSchedulePoint } from '../../types/finance';
import { fmtAxisBRL, fmtBRL } from '../../utils/format';

interface ParcelasTabProps {
  installments: Installment[];
  schedule: InstallmentSchedulePoint[];
  scheduleFromSheet?: boolean;
  isDark?: boolean;
  onOpenNewInstallment: () => void;
}

export const ParcelasTab: React.FC<ParcelasTabProps> = ({
  installments,
  schedule,
  scheduleFromSheet = false,
  isDark = false,
  onOpenNewInstallment,
}) => {
  const stats = useMemo(() => {
    const active = installments.filter((p) => p.atual < p.total);
    const totalMensalAtual = installments.reduce((a, b) => a + b.valor, 0);
    const totalMensalAtivas = active.reduce((a, b) => a + b.valor, 0);
    const saldoDevedorTotal = installments.reduce(
      (a, b) => a + b.saldoDevedor,
      0
    );
    const maxRemaining = installments.reduce(
      (max, p) => Math.max(max, Math.max(0, p.total - p.atual)),
      0
    );
    return {
      activeCount: active.length,
      totalMensalAtual,
      totalMensalAtivas,
      saldoDevedorTotal,
      maxRemaining,
    };
  }, [installments]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Parcelamentos da Planilha
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Todos os valores lidos diretamente da aba Parcelamentos Ativos
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewInstallment}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Novo Parcelamento
        </button>
      </div>

      {installments.length === 0 ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Nenhum parcelamento encontrado na planilha
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cadastre o primeiro parcelamento direto na aba Parcelas do seu
            Google Sheets ou verifique o nome das colunas em Planilha ao Vivo.
          </p>
          <button
            type="button"
            onClick={onOpenNewInstallment}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar Parcelamento
          </button>
        </section>
      ) : (
        <>
          {/* 4 Dynamic Summary Metrics */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Parcelas Mês Atual</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {fmtBRL(stats.totalMensalAtual)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {installments.length} contratos listados
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Parcelas Próximo Mês</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                {fmtBRL(stats.totalMensalAtivas)}
              </p>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                {stats.activeCount} contratos em aberto
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Saldo Devedor Restante</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-red-600 dark:text-rose-400">
                {fmtBRL(stats.saldoDevedorTotal)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Soma das parcelas futuras
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Prazo Máximo Restante</p>
              <p className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {stats.maxRemaining}{' '}
                {stats.maxRemaining === 1 ? 'mês' : 'meses'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Alívio total: {fmtBRL(stats.totalMensalAtual)}/mês
              </p>
            </div>
          </div>

          {/* Decay Area Chart */}
          {schedule.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Cronograma de Queda das Parcelas
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {scheduleFromSheet
                      ? 'Lido diretamente da tabela Cronograma na aba Parcelamentos Ativos'
                      : 'Calculado automaticamente a partir das parcelas restantes na planilha'}
                  </p>
                </div>
                {schedule.length > 1 && (
                  <span className="text-xs font-mono tabular-nums text-indigo-700 dark:text-indigo-400 font-semibold">
                    {schedule[0].mes} → {schedule[schedule.length - 1].mes}
                  </span>
                )}
              </div>

              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={schedule}
                    margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient
                        id="parcelaFill"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor={isDark ? '#818cf8' : '#4f46e5'}
                          stopOpacity={isDark ? 0.28 : 0.18}
                        />
                        <stop
                          offset="95%"
                          stopColor={isDark ? '#818cf8' : '#4f46e5'}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke={isDark ? '#1e293b' : '#e2e8f0'}
                    />
                    <XAxis
                      dataKey="mes"
                      tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                      axisLine={{ stroke: isDark ? '#334155' : '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => fmtAxisBRL(Number(v ?? 0))}
                      tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={70}
                    />
                    <Tooltip
                      formatter={(value) => [
                        fmtBRL(Number(value ?? 0)),
                        'Total de Parcelas',
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: `1px solid ${isDark ? '#334155' : '#e2e8f0'}`,
                        backgroundColor: isDark ? '#0f172a' : '#ffffff',
                        color: isDark ? '#f1f5f9' : '#0f172a',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(15,23,42,0.16)',
                      }}
                      labelStyle={{ color: isDark ? '#e2e8f0' : '#0f172a' }}
                    />
                    <Area
                      type="monotone"
                      dataKey="val"
                      stroke={isDark ? '#818cf8' : '#4f46e5'}
                      strokeWidth={2.5}
                      fill="url(#parcelaFill)"
                      dot={{
                        r: 4,
                        fill: isDark ? '#818cf8' : '#4f46e5',
                        stroke: isDark ? '#0f172a' : '#ffffff',
                        strokeWidth: 2,
                      }}
                      activeDot={{
                        r: 6,
                        fill: isDark ? '#818cf8' : '#4f46e5',
                        stroke: isDark ? '#0f172a' : '#ffffff',
                        strokeWidth: 2,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}

          {/* Installments List */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Contratos de Parcelamento ({installments.length})
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Sincronizado com Google Sheets
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 divide-slate-100 dark:divide-slate-800">
              {installments.map((p) => {
                const pct = Math.min(100, Math.round((p.atual / p.total) * 100));
                const quitada = p.atual >= p.total;
                return (
                  <div
                    key={p.id}
                    className="p-5 border-b border-slate-100 dark:border-slate-800 md:odd:border-r space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
                          {p.cartao}
                        </p>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {p.desc}
                        </h3>
                      </div>
                      <span className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                        {fmtBRL(p.valor)}/mês
                      </span>
                    </div>

                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          quitada
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : 'bg-indigo-700 dark:bg-indigo-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        Parcela {p.atual}/{p.total} ({pct}%)
                      </span>
                      <span>
                        Término:{' '}
                        <strong
                          className={
                            quitada
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }
                        >
                          {p.fim}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
