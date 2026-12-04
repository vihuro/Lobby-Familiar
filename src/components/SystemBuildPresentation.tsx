import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Database,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react';
import type { WorkspaceProfileType } from '../services/sqliteClient';

export interface BuildPresentationConfig {
  familyName: string;
  profileType: WorkspaceProfileType;
  accountsCount: number;
  transactionsCount: number;
  recurringsCount: number;
  installmentsCount: number;
  accessCount: number;
  backendDone: boolean;
}

interface SystemBuildPresentationProps {
  config: BuildPresentationConfig;
  onFinished: () => void;
}

interface BuildStageItem {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const SystemBuildPresentation: React.FC<SystemBuildPresentationProps> = ({
  config,
  onFinished,
}) => {
  const [stageIdx, setStageIdx] = useState(0);
  const [exiting, setExiting] = useState(false);

  const stages = useMemo<BuildStageItem[]>(() => {
    const profileLabel =
      config.profileType === 'PF_PJ' ? 'Pessoa Física e PJ' : 'Pessoa Física';
    const hasInitialData =
      config.accountsCount > 0 ||
      config.transactionsCount > 0 ||
      config.recurringsCount > 0;

    const dbSubtitle = hasInitialData
      ? `Criando sua base isolada com ${config.accountsCount} conta(s) e ${config.transactionsCount} lançamento(s)...`
      : 'Criando sua base limpa, privada e isolada na nuvem...';

    const familyAndFixedSubtitle =
      config.recurringsCount > 0 || config.installmentsCount > 0
        ? `Ativando ${config.recurringsCount} conta(s) fixa(s), ${config.installmentsCount} parcelamento(s) e ${config.accessCount} acesso(s) da família...`
        : config.accessCount > 1
          ? `Configurando plano de contas e liberando acesso para ${config.accessCount} pessoas da família...`
          : 'Configurando plano de contas e estrutura do painel familiar...';

    return [
      {
        id: 'prep',
        title: 'Preparando tudo',
        subtitle: `Organizando o espaço ${config.familyName} com perfil ${profileLabel}...`,
        icon: Sparkles,
      },
      {
        id: 'db',
        title: 'Montando banco de dados personalizado',
        subtitle: dbSubtitle,
        icon: Database,
      },
      {
        id: 'family',
        title: 'Configurando contas fixas e família',
        subtitle: familyAndFixedSubtitle,
        icon: Users,
      },
      {
        id: 'final',
        title: 'Fazendo ajustes finais',
        subtitle: 'Sincronizando saldos, fluxo mensal e visão geral...',
        icon: SlidersHorizontal,
      },
      {
        id: 'ready',
        title: 'Quase tudo pronto',
        subtitle: `Abrindo o ${config.familyName}...`,
        icon: CheckCircle2,
      },
    ];
  }, [config]);

  // Pace comfortably through stages 0 -> 3 so each message is easy to read
  useEffect(() => {
    if (stageIdx < 3) {
      const stageDelays = [2100, 2300, 2300];
      const delay = stageDelays[stageIdx] ?? 2200;
      const timer = window.setTimeout(() => {
        setStageIdx((prev) => Math.min(3, prev + 1));
      }, delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [stageIdx]);

  // Advance to final "Quase tudo pronto" stage once backend completes AND user had time to read stage 3
  useEffect(() => {
    if (stageIdx === 3 && config.backendDone) {
      const timer = window.setTimeout(() => {
        setStageIdx(4);
      }, 1800);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [stageIdx, config.backendDone]);

  // Hold "Quase tudo pronto" comfortably, then gently fade out into the dashboard
  useEffect(() => {
    if (stageIdx === 4) {
      const fadeTimer = window.setTimeout(() => {
        setExiting(true);
      }, 1500);
      const finishTimer = window.setTimeout(() => {
        onFinished();
      }, 1920);
      return () => {
        window.clearTimeout(fadeTimer);
        window.clearTimeout(finishTimer);
      };
    }
    return undefined;
  }, [stageIdx, onFinished]);

  const activeStage = stages[stageIdx] || stages[0];
  const ActiveIcon = activeStage.icon;
  const progressPct = Math.round(((stageIdx + 1) / stages.length) * 100);
  const isFinal = stageIdx === stages.length - 1;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-0 z-50 bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md space-y-9">
        {/* Brand & Space Identity */}
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-col items-center text-center space-y-3"
        >
          <div className="relative">
            <img
              src="/lobby-familiar-icon.png"
              alt="Lobby Familiar"
              className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-800"
            />
            <span
              className={`absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full border-2 border-[#F8FAFC] dark:border-slate-950 flex items-center justify-center transition-colors duration-500 ${
                isFinal
                  ? 'bg-emerald-600 text-white'
                  : 'bg-indigo-600 text-white'
              }`}
            >
              {isFinal ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
            </span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {config.familyName}
          </p>
        </motion.div>

        {/* Smoothly Animated Stage Presentation */}
        <div className="min-h-[104px] flex flex-col items-center justify-center text-center px-2">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeStage.id}
              initial={{ opacity: 0, y: 14, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -12, filter: 'blur(3px)' }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-3"
            >
              <div className="inline-flex items-center justify-center gap-2.5">
                <ActiveIcon
                  className={`w-5 h-5 shrink-0 transition-colors duration-500 ${
                    isFinal
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-indigo-600 dark:text-indigo-400'
                  }`}
                />
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {activeStage.title}
                </h1>
              </div>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm mx-auto">
                {activeStage.subtitle}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Subtle Smooth Progress Bar */}
        <div className="max-w-xs mx-auto space-y-2">
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <motion.div
              className={`h-full rounded-full transition-colors duration-500 ${
                isFinal ? 'bg-emerald-500' : 'bg-indigo-600'
              }`}
              initial={{ width: '8%' }}
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
            <span>
              Etapa {stageIdx + 1} de {stages.length}
            </span>
            <span>{progressPct}%</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
