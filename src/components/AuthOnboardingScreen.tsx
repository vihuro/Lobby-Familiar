import React from 'react';
import { BrandLogo, BrandMark } from './BrandMark';
import { getVersionLabel } from '../version';
import { User } from 'firebase/auth';
import {
  Database,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { ThemePreference } from '../hooks/useThemePreference';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ThemeToggle } from './ThemeToggle';

interface AuthOnboardingScreenProps {
  user: User | null;
  isCheckingSession: boolean;
  isLoggingIn: boolean;
  isLoadingData: boolean;
  authError: string | null;
  onLogin: () => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
  onRetryConnect: () => void;
  onStartFirstTimeChat?: () => void;
  themePreference?: ThemePreference;
  isDark?: boolean;
  onChangeThemePreference?: (next: ThemePreference) => void;
}

export const AuthOnboardingScreen: React.FC<AuthOnboardingScreenProps> = ({
  user,
  isCheckingSession,
  isLoggingIn,
  isLoadingData,
  authError,
  onLogin,
  onSwitchAccount,
  onLogout,
  onRetryConnect,
  onStartFirstTimeChat,
  themePreference = 'system',
  isDark = false,
  onChangeThemePreference,
}) => {
  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Minimal Header */}
      <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 flex items-center justify-between gap-4 transition-colors">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <BrandMark className="w-10 h-10" />
          <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Lobby Familiar
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {onChangeThemePreference && (
            <ThemeToggle
              preference={themePreference}
              isDark={isDark}
              onChangePreference={onChangeThemePreference}
              variant="segmented"
            />
          )}

          {user && (
            <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 shrink-0">
              <span className="hidden sm:inline truncate max-w-[220px]">
                {user.email}
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Context Column */}
        <div className="lg:col-span-5 space-y-6">
          <BrandLogo markClassName="w-24 h-24 sm:w-28 sm:h-28" textClassName="text-xl sm:text-2xl" />
          <div className="space-y-3">
            <p className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
              Central compartilhada da família
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight">
              Tudo da família organizado em um só lugar.
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              O Lobby Familiar centraliza os módulos do dia a dia da casa —
              começando por Finanças da Família — em um banco de dados limpo,
              isolado e protegido pela sua conta Google.
            </p>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-4 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Banco de dados privado e isolado
                </p>
                <p className="mt-0.5 leading-relaxed">
                  Seus saldos, lançamentos e compromissos ficam salvos em uma
                  base exclusiva vinculada apenas à sua conta autenticada.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Finanças da Família em tempo real
                </p>
                <p className="mt-0.5 leading-relaxed">
                  Contas do mês, saldos, extrato, parcelas, comprovantes por IA
                  e lançamentos por voz com salvamento automático em nuvem.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Action Card */}
        <div className="lg:col-span-7">
          {isCheckingSession ? (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Verificando sua sessão Google...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Checando se sua conta já está conectada neste navegador.
                </p>
              </div>
            </section>
          ) : !user ? (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Acesso seguro
                </p>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  Entrar no Lobby Familiar
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Entre com sua conta Google para abrir seu espaço financeiro
                  limpo e começar a registrar contas, saldos e lançamentos.
                </p>
              </div>

              {authError && (
                <div className="p-3.5 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-900 text-xs text-red-700 dark:text-rose-300">
                  {authError}
                </div>
              )}

              <div className="pt-1">
                <GoogleSignInButton
                  onClick={onLogin}
                  disabled={isLoggingIn}
                  label={
                    isLoggingIn
                      ? 'Conectando com o Google...'
                      : 'Entrar com o Google'
                  }
                />
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Todos os dados ficam salvos diretamente no banco dedicado da sua família.
                </span>
                {onStartFirstTimeChat && (
                  <button
                    type="button"
                    onClick={onStartFirstTimeChat}
                    className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    Primeiro acesso? Abrir chat inicial
                  </button>
                )}
              </div>
            </section>
          ) : isLoadingData ? (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600 dark:text-indigo-400" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Carregando seu banco de dados...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Preparando o espaço financeiro de {user.email}.
                </p>
              </div>
            </section>
          ) : (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900 flex items-center justify-center shrink-0">
                  <Database className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    Não foi possível carregar os dados
                  </p>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Erro ao conectar ao banco de dados
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Conectado como {user.email}. Tente recarregar a conexão ou
                    entrar novamente com outra conta Google.
                  </p>
                </div>
              </div>

              {authError && (
                <div className="p-3.5 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-900 text-xs text-red-700 dark:text-rose-300 leading-relaxed">
                  {authError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onRetryConnect}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tentar novamente
                </button>

                <button
                  type="button"
                  onClick={onSwitchAccount}
                  disabled={isLoggingIn}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Trocar conta Google
                </button>
              </div>
            </section>
          )}
        </div>
      </main>

      <footer className="py-4 text-center text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
        Lobby Familiar · {getVersionLabel()}
      </footer>
    </div>
  );
};
