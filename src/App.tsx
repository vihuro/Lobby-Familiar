import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BrandMark } from './components/BrandMark';
import { getVersionLabel } from './version';
import { User } from 'firebase/auth';
import {
  BookOpen,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  Home,
  LayoutDashboard,
  ListFilter,
  LogOut,
  Mic,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppModuleId,
  AuditItem,
  BankAccountCategory,
  BankBalance,
  LiveSpreadsheetState,
  RecurringCommitment,
  TabId,
  Transaction,
} from './types/finance';
import { googleSignIn, initAuth, logout } from './services/googleAuth';
import { clearGoogleContactsCache } from './services/googleContacts';
import { AccountBalancePayload } from './utils/tablePreview';
import {
  PENDING_BALANCE_MARKER,
  ReceiptApplyPlan,
  VOICE_DEBT_MANUAL_MARKER,
  VOICE_PAYMENT_PENDING_MARKER,
  VoiceChatApplyPlan,
} from './types/receipt';
import { formatActorLabel, isDifferentAuthor } from './utils/auditAuthor';
import { AuthOnboardingScreen } from './components/AuthOnboardingScreen';
import { OnboardingChatScreen } from './components/OnboardingChatScreen';
import {
  BuildPresentationConfig,
  SystemBuildPresentation,
} from './components/SystemBuildPresentation';
import { LobbyHomeTab } from './components/LobbyHomeTab';
import { NewTransactionModal } from './components/NewTransactionModal';
import { NewCommitmentModal } from './components/NewCommitmentModal';
import { AccountBalanceModal } from './components/AccountBalanceModal';
import {
  ConfirmActionModal,
  PendingConfirmAction,
} from './components/ConfirmActionModal';
import {
  CsvReconciliationPlan,
  ImportCsvModal,
} from './components/ImportCsvModal';
import {
  AiModalSourceTab,
  ReceiptAnalyzerModal,
} from './components/ReceiptAnalyzerModal';
import {
  SplitConfirmPayload,
  SplitTarget,
  SplitTransactionModal,
} from './components/SplitTransactionModal';
import { ResumoTab } from './components/tabs/ResumoTab';
import { MensalTab } from './components/tabs/MensalTab';
import { PendenciasTab } from './components/tabs/PendenciasTab';
import { LancamentosTab } from './components/tabs/LancamentosTab';
import { ParcelasTab } from './components/tabs/ParcelasTab';
import { RecorrentesTab } from './components/tabs/RecorrentesTab';
import { AuditoriaTab } from './components/tabs/AuditoriaTab';
import { PlanoContasTab } from './components/tabs/PlanoContasTab';
import { PlanilhaAoVivoTab } from './components/tabs/PlanilhaAoVivoTab';
import { ThemeToggle } from './components/ThemeToggle';
import { SqliteManagerModal } from './components/SqliteManagerModal';
import {
  buildLiveStateFromSqlite,
  bulkSqliteTransactions,
  clearAllUserData,
  completeOnboardingSetup,
  CompleteOnboardingPayload,
  createSqliteTransaction,
  deleteSqliteAccount,
  deleteSqliteRecurring,
  deleteSqliteTransaction,
  downloadSqliteBackup,
  fetchSqliteState,
  fetchSqliteStatus,
  fetchWorkspaceProfile,
  resetWorkspaceForFreshStart,
  resetWorkspaceSessionCache,
  restoreSqliteBackup,
  saveSqliteAccount,
  saveSqliteInstallment,
  saveSqliteRecurring,
  splitSqliteRecurring,
  splitSqliteTransaction,
  SqliteStatusSummary,
  toggleSqliteAuditNote,
  toggleSqliteTransactionStatus,
  updateSqliteTransaction,
  WorkspaceProfile,
} from './services/sqliteClient';
import { useThemePreference } from './hooks/useThemePreference';
import {
  fmtBRL,
  normalizeText,
  parseBRL,
  setValuesHidden,
} from './utils/format';
import {
  findPendingCardTransactionsForInvoice,
  getCardDisplayName,
  getInvoiceCardKey,
  getRecurringCardKey,
  isCardInvoiceRecurring,
  isCardInvoiceTransaction,
} from './utils/cardLinking';

interface NavItem {
  id: TabId;
  label: string;
  shortLabel: string;
  description: string;
  group: 'principal' | 'gestao';
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'resumo',
    label: 'Visão Geral',
    shortLabel: 'Início',
    description: 'Saldos, resumo do mês e gráficos',
    group: 'principal',
    icon: LayoutDashboard,
  },
  {
    id: 'pendencias',
    label: 'Contas do Mês',
    shortLabel: 'Contas',
    description: 'O que já foi pago e o que falta pagar',
    group: 'principal',
    icon: ClipboardCheck,
  },
  {
    id: 'mensal',
    label: 'Fluxo Mensal',
    shortLabel: 'Mês',
    description: 'Entradas e saídas de cada mês',
    group: 'principal',
    icon: CalendarRange,
  },
  {
    id: 'lancamentos',
    label: 'Extrato',
    shortLabel: 'Extrato',
    description: 'Todos os lançamentos do banco',
    group: 'principal',
    icon: ListFilter,
  },
  {
    id: 'parcelas',
    label: 'Parcelamentos',
    shortLabel: 'Parcelas',
    description: 'Compras parceladas e término',
    group: 'gestao',
    icon: CreditCard,
  },
  {
    id: 'recorrentes',
    label: 'Contas Fixas',
    shortLabel: 'Fixas',
    description: 'Despesas e receitas todo mês',
    group: 'gestao',
    icon: Repeat,
  },
  {
    id: 'auditoria',
    label: 'Auditoria & PJ',
    shortLabel: 'Auditoria',
    description: 'Conciliação bancária e fiscal PJ',
    group: 'gestao',
    icon: ShieldAlert,
  },
  {
    id: 'plano',
    label: 'Categorias',
    shortLabel: 'Categorias',
    description: 'Plano de contas PF e PJ',
    group: 'gestao',
    icon: BookOpen,
  },
  {
    id: 'planilha',
    label: 'Banco de Dados',
    shortLabel: 'Tabelas',
    description: 'Visualizar tabelas do banco',
    group: 'gestao',
    icon: Database,
  },
];

const PRIMARY_MOBILE_FINANCE_TABS: TabId[] = [
  'resumo',
  'pendencias',
  'lancamentos',
];

function extractReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || fallback;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.error) {
      if (String(parsed.error).toLowerCase().includes('permission')) {
        return 'Sem permissão para acessar o banco de dados. Entre novamente com sua conta Google.';
      }
      return String(parsed.error);
    }
  } catch {
    // plain message
  }
  return raw;
}

export default function App() {
  const {
    preference: themePreference,
    isDark,
    setPreference: setThemePreference,
  } = useThemePreference();
  const [activeModule, setActiveModule] = useState<AppModuleId>('lobby');
  const [activeTab, setActiveTab] = useState<TabId>('resumo');
  const [isFinancasMenuOpen, setIsFinancasMenuOpen] = useState<boolean>(true);
  const [activeMonthIdx, setActiveMonthIdx] = useState<number>(0);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [hideValues, setHideValues] = useState(true);

  // Sync global currency masking flag before rendering children
  setValuesHidden(hideValues);

  // Firebase Auth & Isolated Firestore Database State
  const [user, setUser] = useState<User | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isCheckingWorkspace, setIsCheckingWorkspace] = useState(false);
  const [workspaceProfile, setWorkspaceProfile] =
    useState<WorkspaceProfile | null>(null);
  const [hasLinkedAccount, setHasLinkedAccount] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lf_has_linked_account') === '1';
    } catch {
      return false;
    }
  });
  const [forceNewUserChat, setForceNewUserChat] = useState(false);
  const [buildPresentation, setBuildPresentation] =
    useState<BuildPresentationConfig | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [liveSheet, setLiveSheet] = useState<LiveSpreadsheetState | null>(null);
  const [sqliteStatus, setSqliteStatus] = useState<SqliteStatusSummary | null>(
    null
  );
  const [isSqliteModalOpen, setIsSqliteModalOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Modals
  const [isNewTxModalOpen, setIsNewTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [recurringTxDraft, setRecurringTxDraft] = useState<{
    recurring: RecurringCommitment;
    monthLabel: string;
  } | null>(null);
  const [isImportCsvModalOpen, setIsImportCsvModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [receiptModalInitialTab, setReceiptModalInitialTab] =
    useState<AiModalSourceTab>('device');
  const [pendingAction, setPendingAction] =
    useState<PendingConfirmAction | null>(null);
  const [splitTarget, setSplitTarget] = useState<SplitTarget | null>(null);
  const [commitmentModalMode, setCommitmentModalMode] = useState<
    'parcela' | 'recorrente' | null
  >(null);
  const [editingRecurring, setEditingRecurring] =
    useState<RecurringCommitment | null>(null);
  const [isAccountBalanceModalOpen, setIsAccountBalanceModalOpen] =
    useState(false);
  const [editingAccountBalance, setEditingAccountBalance] =
    useState<BankBalance | null>(null);
  const [defaultAccountCategory, setDefaultAccountCategory] =
    useState<BankAccountCategory>('Conta Corrente');

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser) => {
        setUser(authedUser);
        setIsCheckingSession(false);
      },
      () => {
        resetWorkspaceSessionCache();
        clearGoogleContactsCache();
        setUser(null);
        setWorkspaceProfile(null);
        setLiveSheet(null);
        setSqliteStatus(null);
        setIsCheckingWorkspace(false);
        setIsCheckingSession(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const showNotice = useCallback((msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const syncDatabase = useCallback(
    async (silent = false) => {
      setIsSyncing(true);
      setAuthError(null);
      try {
        const snapshot = await fetchSqliteState();
        const nextState = buildLiveStateFromSqlite(snapshot);
        const status: SqliteStatusSummary = {
          hasData:
            snapshot.accounts.length > 0 ||
            snapshot.transactions.length > 0 ||
            snapshot.recurrings.length > 0 ||
            snapshot.installments.length > 0,
          dbVersion: snapshot.meta.schema_version || 'firestore-v1',
          accountsCount: snapshot.accounts.length,
          transactionsCount: snapshot.transactions.length,
          recurringsCount: snapshot.recurrings.length,
          installmentsCount: snapshot.installments.length,
          categoriesCount: snapshot.categories.length,
          lastUpdatedAt: snapshot.meta.last_updated_at || '',
          lastMigratedFrom: '',
        };
        setSqliteStatus(status);
        setLiveSheet((prev) => {
          const projections = nextState.parsed.monthlyProjections;
          if (projections.length > 0) {
            const currentIdx = projections.findIndex(
              (m) => m.tipo === 'Em Andamento'
            );
            const fallbackIdx =
              currentIdx >= 0 ? currentIdx : projections.length - 1;
            if (!prev) {
              setActiveMonthIdx(fallbackIdx);
            } else {
              setActiveMonthIdx((idx) =>
                idx < 0 || idx >= projections.length ? fallbackIdx : idx
              );
            }
          }
          return nextState;
        });
        if (!silent) {
          showNotice(
            `Banco de dados atualizado (${status.transactionsCount} lançamentos, ${status.accountsCount} contas).`
          );
        }
      } catch (err) {
        const msg = extractReadableError(
          err,
          'Erro ao carregar o banco de dados.'
        );
        setAuthError(msg);
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [showNotice]
  );

  // Resolve user's workspace (own or invited family workspace) once authenticated
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setIsCheckingWorkspace(true);
    setAuthError(null);
    fetchWorkspaceProfile(true)
      .then((profile) => {
        if (cancelled) return;
        setWorkspaceProfile(profile);
        setIsCheckingWorkspace(false);
        if (profile.onboardingCompleted) {
          setHasLinkedAccount(true);
          setForceNewUserChat(false);
          try {
            localStorage.setItem('lf_has_linked_account', '1');
          } catch {
            // ignore storage errors
          }
          syncDatabase(true).catch(() => {});
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthError(
          extractReadableError(
            err,
            'Não foi possível carregar o perfil da sua família.'
          )
        );
        setIsCheckingWorkspace(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  const handleLogin = async (options?: { forceAccountSelect?: boolean }) => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const signedInResult = await googleSignIn({
        loginHint: options?.forceAccountSelect ? undefined : user?.email,
        forceAccountSelect: options?.forceAccountSelect,
      });
      if (signedInResult?.user) {
        setUser(signedInResult.user);
      }
    } catch (err) {
      setAuthError(
        extractReadableError(
          err,
          'Não foi possível entrar com sua conta Google.'
        )
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    resetWorkspaceSessionCache();
    clearGoogleContactsCache();
    setUser(null);
    setWorkspaceProfile(null);
    setLiveSheet(null);
    setSqliteStatus(null);
    setActiveModule('lobby');
    setAuthError(null);
  };

  const handleGetIdToken = useCallback(async () => {
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }, [user]);

  const handleCompleteOnboarding = async (
    payload: CompleteOnboardingPayload
  ) => {
    setBuildPresentation({
      familyName: payload.familyName || 'Lobby Familiar',
      profileType: payload.profileType,
      accountsCount: payload.accounts.length,
      transactionsCount: payload.transactions.length,
      recurringsCount: payload.recurrings.length,
      installmentsCount: payload.installments.length,
      accessCount: 1 + payload.familyMembers.length,
      backendDone: false,
    });
    try {
      const profile = await completeOnboardingSetup(payload);
      setWorkspaceProfile(profile);
      setHasLinkedAccount(true);
      setForceNewUserChat(false);
      try {
        localStorage.setItem('lf_has_linked_account', '1');
      } catch {
        // ignore storage errors
      }
      await syncDatabase(true);
      setActiveModule('lobby');
      setBuildPresentation((prev) =>
        prev
          ? {
              ...prev,
              familyName: profile.familyName || prev.familyName,
              backendDone: true,
            }
          : null
      );
      showNotice(
        `"${profile.familyName || 'Lobby Familiar'}" criado com sucesso! Tudo pronto para usar.`
      );
    } catch (err) {
      setBuildPresentation(null);
      throw err;
    }
  };

  const handleResetAllForTesting = async () => {
    if (!user) return;
    const freshProfile = await resetWorkspaceForFreshStart();
    setWorkspaceProfile(freshProfile);
    setHasLinkedAccount(false);
    setForceNewUserChat(false);
    try {
      localStorage.removeItem('lf_has_linked_account');
    } catch {
      // ignore storage errors
    }
    setLiveSheet(null);
    setSqliteStatus(null);
    setActiveModule('lobby');
    setIsMobileMoreOpen(false);
    setIsSqliteModalOpen(false);
  };

  const handleRequestResetForTesting = () => {
    if (!user) return;
    setPendingAction({
      kind: 'delete-row',
      title: 'Limpar tudo e refazer início',
      subtitle: workspaceProfile?.familyName || 'Lobby Familiar',
      warningText:
        'Isso apaga contas, lançamentos, recorrências, parcelamentos e convites da família para você testar a tela de chat inicial do zero.',
      confirmLabel: 'Limpar tudo agora',
      tone: 'danger',
      details: [
        {
          label: 'Espaço atual',
          value: workspaceProfile?.familyName || 'Lobby Familiar',
        },
        {
          label: 'Registros',
          value: `${liveSheet?.parsed.transactions.length ?? 0} lançamentos · ${liveSheet?.parsed.recurrings.length ?? 0} fixas · ${liveSheet?.parsed.bankBalances.length ?? 0} contas`,
        },
      ],
      onConfirm: handleResetAllForTesting,
    });
  };

  const currentUserLabel = useMemo(() => formatActorLabel(user), [user]);

  const handleRefreshDatabaseStatus = async () => {
    if (!user) return;
    const status = await fetchSqliteStatus();
    setSqliteStatus(status);
  };

  const handleDownloadBackup = async () => {
    if (!user) {
      throw new Error('Sessão expirada. Entre novamente.');
    }
    const backup = await downloadSqliteBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lobby-familiar-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRestoreBackup = async (backupJson: Record<string, unknown>) => {
    if (!user) {
      throw new Error('Sessão expirada. Entre novamente.');
    }
    const res = await restoreSqliteBackup('', backupJson);
    await syncDatabase(true);
    showNotice(
      `Backup restaurado no banco de dados (${res.transactionsCount} lançamentos, ${res.accountsCount} contas).`
    );
    return res;
  };

  const handleClearAllData = async () => {
    if (!user) {
      throw new Error('Sessão expirada. Entre novamente.');
    }
    await clearAllUserData();
    await syncDatabase(true);
    showNotice('Todos os dados financeiros da sua conta foram limpos.');
  };

  const handleManualRefresh = async () => {
    if (!user) return;
    await syncDatabase(false);
  };

  const handleConfirmAppendRow = async (
    tabTitle: string,
    values: Array<string | number>,
    meta?: { recurringId?: string }
  ) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de gravar.');
    }
    const strAt = (idx: number) =>
      values[idx] !== undefined && values[idx] !== null
        ? String(values[idx]).trim()
        : '';
    const numAt = (idx: number) =>
      typeof values[idx] === 'number'
        ? values[idx]
        : parseBRL(String(values[idx] ?? '0'));

    if (tabTitle.startsWith('Recorrentes')) {
      await saveSqliteRecurring('', {
        desc: strAt(0),
        tipo: strAt(1) === 'Receita' ? 'Receita' : 'Despesa',
        cat: strAt(2) || 'Outros',
        val: Math.abs(numAt(3)),
        diaVencimento: strAt(4),
        ent: strAt(5) || 'PF',
        via: strAt(6) || 'Conta Corrente',
        status: strAt(7) || 'Ativo',
        obs: strAt(8),
        actor: currentUserLabel,
      });
    } else if (tabTitle.startsWith('Parcelas')) {
      await saveSqliteInstallment('', {
        cartao: strAt(0) || 'Cartão',
        desc: strAt(1),
        atual: Math.max(1, Math.round(numAt(2)) || 1),
        total: Math.max(1, Math.round(numAt(3)) || 1),
        valor: Math.abs(numAt(4)),
        saldoDevedor: Math.abs(numAt(5)),
        fim: strAt(6),
        status: strAt(7) || 'Ativa',
        actor: currentUserLabel,
      });
    } else {
      await createSqliteTransaction('', {
        data: strAt(0) || new Date().toLocaleDateString('pt-BR'),
        comp: strAt(1),
        desc: strAt(2),
        tipo: strAt(3) || 'Despesa',
        cat: strAt(4) || 'Outros',
        val: Math.abs(numAt(5)),
        ent: strAt(6) || 'PF',
        via: strAt(7) || 'Conta Corrente',
        status: strAt(8) || 'Pendente',
        origem: strAt(9) || 'MANUAL',
        recurringId: meta?.recurringId,
        obs: strAt(10),
        actor: currentUserLabel,
        // Importação de planilha mantém o comportamento anterior, sem a checagem de duplicidade.
        allowDuplicate: true,
      });
    }
    await syncDatabase(true);
    showNotice(
      meta?.recurringId
        ? `Ajuste pontual salvo no banco para ${strAt(1) || 'este mês'} (conta fixa preservada para os próximos meses).`
        : `Registro salvo no banco de dados (${tabTitle}).`
    );
  };

  const handleConfirmUpdateRecurring = async (
    recurring: RecurringCommitment,
    _tabTitle: string,
    values: Array<string | number>
  ) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de salvar.');
    }
    const strAt = (idx: number) =>
      values[idx] !== undefined && values[idx] !== null
        ? String(values[idx]).trim()
        : '';
    const numAt = (idx: number) =>
      typeof values[idx] === 'number'
        ? values[idx]
        : parseBRL(String(values[idx] ?? '0'));

    await saveSqliteRecurring('', {
      id: recurring.id,
      desc: strAt(0) || recurring.desc,
      tipo: strAt(1) === 'Receita' ? 'Receita' : 'Despesa',
      cat: strAt(2) || recurring.cat || 'Outros',
      val: Math.abs(numAt(3)),
      diaVencimento: strAt(4),
      ent: strAt(5) || recurring.ent || 'PF',
      via: strAt(6) || recurring.via || 'Conta Corrente',
      status: strAt(7) || recurring.status || 'Ativo',
      obs: strAt(8),
      actor: currentUserLabel,
    });
    await syncDatabase(true);
    showNotice(`Conta fixa "${strAt(0) || recurring.desc}" atualizada no banco.`);
  };

  const handleConfirmUpdateRow = async (
    _tabTitle: string,
    rowIndex1Based: number,
    values: Array<string | number>,
    originalTx?: Transaction
  ) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de salvar.');
    }
    const targetId =
      originalTx?.id || liveSheet.parsed.transactions[rowIndex1Based - 2]?.id;
    if (!targetId) {
      throw new Error('Lançamento não encontrado no banco de dados.');
    }
    const strAt = (idx: number) =>
      values[idx] !== undefined && values[idx] !== null
        ? String(values[idx]).trim()
        : '';
    const numAt = (idx: number) =>
      typeof values[idx] === 'number'
        ? values[idx]
        : parseBRL(String(values[idx] ?? '0'));

    await updateSqliteTransaction('', targetId, {
      data: strAt(0) || originalTx?.data,
      comp: strAt(1) || originalTx?.comp,
      desc: strAt(2) || originalTx?.desc,
      tipo: strAt(3) || originalTx?.tipo || 'Despesa',
      cat: strAt(4) || originalTx?.cat || 'Outros',
      val:
        originalTx?.origem === 'EXPORTADO' &&
        originalTx?.statusEnum === 'CONFIRMADO'
          ? originalTx.val
          : Math.abs(numAt(5)),
      ent: strAt(6) || originalTx?.ent || 'PF',
      via: strAt(7) || originalTx?.via || 'Conta Corrente',
      status: strAt(8) || originalTx?.status || 'Pendente',
      origem: strAt(9) || originalTx?.origem || 'MANUAL',
      recurringId: originalTx?.recurringId,
      obs: strAt(10),
      autor: originalTx?.autor,
      actor: currentUserLabel,
    });
    await syncDatabase(true);
    showNotice(
      `Lançamento atualizado no banco por ${currentUserLabel || 'sua conta'}.`
    );
  };

  const handleOpenCreateTx = () => {
    setEditingTx(null);
    setRecurringTxDraft(null);
    setIsNewTxModalOpen(true);
  };

  const handleOpenEditTx = (tx: Transaction) => {
    setRecurringTxDraft(null);
    setEditingTx(tx);
    setIsNewTxModalOpen(true);
  };

  const handleOpenEditRecurringForMonth = (
    rec: RecurringCommitment,
    monthLabel: string
  ) => {
    setEditingTx(null);
    setRecurringTxDraft({ recurring: rec, monthLabel });
    setIsNewTxModalOpen(true);
  };

  const handleOpenEditRecurring = (rec: RecurringCommitment) => {
    setEditingRecurring(rec);
    setCommitmentModalMode('recorrente');
  };

  const openAiModal = (tab: AiModalSourceTab = 'device') => {
    setReceiptModalInitialTab(tab);
    setIsReceiptModalOpen(true);
  };

  const handleRequestToggleStatus = (tx: Transaction) => {
    if (!liveSheet || !user) return;

    const nextStatus =
      tx.statusEnum === 'CONFIRMADO' ? 'Pendente' : 'Confirmado';

    const invoiceCardKey =
      nextStatus === 'Confirmado' && isCardInvoiceTransaction(tx)
        ? getInvoiceCardKey({
            desc: tx.desc,
            via: tx.via,
            viaEnum: tx.viaEnum,
            obs: tx.obsLimpa || tx.obs,
          })
        : null;
    const pendingCardTxs = invoiceCardKey
      ? findPendingCardTransactionsForInvoice({
          cardKey: invoiceCardKey,
          monthLabel: tx.comp,
          transactions: liveSheet.parsed.transactions,
          excludeTxId: tx.id,
        })
      : [];
    const linkedCardRecurrings = invoiceCardKey
      ? liveSheet.parsed.recurrings.filter((r) => {
          const st = normalizeText(r.status);
          return (
            !st.includes('inativ') &&
            !st.includes('cancel') &&
            !st.includes('paus') &&
            getRecurringCardKey(r, liveSheet.parsed.transactions) ===
              invoiceCardKey
          );
        })
      : [];
    const linkedSummaryNames = Array.from(
      new Set([
        ...linkedCardRecurrings.map((r) => r.desc),
        ...pendingCardTxs.map((t) => t.desc),
      ])
    );
    const hasLinkedCardItems =
      Boolean(invoiceCardKey) &&
      (pendingCardTxs.length > 0 || linkedCardRecurrings.length > 0);
    const cardLabel = invoiceCardKey
      ? getCardDisplayName(invoiceCardKey)
      : '';

    const warningText = hasLinkedCardItems
      ? `Ao marcar esta fatura como Confirmado, ${
          pendingCardTxs.length > 0
            ? `${pendingCardTxs.length} lançamento(s) pendente(s) e `
            : ''
        }${linkedCardRecurrings.length} assinatura(s) vinculada(s) ao ${cardLabel} também serão quitados neste mês.`
      : `O status deste lançamento será alterado de "${tx.status}" para "${nextStatus}" no banco de dados.`;

    setPendingAction({
      kind: 'toggle-status',
      title: hasLinkedCardItems
        ? `Confirmar pagamento da fatura (${cardLabel})`
        : 'Confirmar alteração de status',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText,
      confirmLabel: hasLinkedCardItems
        ? 'Quitar fatura e assinaturas'
        : `Marcar como ${nextStatus}`,
      tone: 'indigo',
      details: [
        { label: 'Tabela', value: tx.tabTitle },
        { label: 'Descrição', value: tx.desc },
        { label: 'Valor', value: fmtBRL(tx.val) },
        { label: 'Novo status', value: nextStatus },
        ...(hasLinkedCardItems
          ? [
              {
                label: 'Quitados com a fatura',
                value:
                  linkedSummaryNames.length <= 3
                    ? linkedSummaryNames.join(', ')
                    : `${linkedSummaryNames.slice(0, 3).join(', ')} (+${
                        linkedSummaryNames.length - 3
                      })`,
              },
            ]
          : []),
        ...(currentUserLabel
          ? [{ label: 'Alterado por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await toggleSqliteTransactionStatus('', tx.id, {
          status: nextStatus,
          actor: currentUserLabel,
        });
        let settledLinkedCount = 0;
        if (nextStatus === 'Confirmado' && pendingCardTxs.length > 0) {
          for (const linkedTx of pendingCardTxs) {
            await toggleSqliteTransactionStatus('', linkedTx.id, {
              status: 'Confirmado',
              actor: currentUserLabel,
            });
            settledLinkedCount++;
          }
        }
        await syncDatabase(true);
        if (hasLinkedCardItems) {
          showNotice(
            `Fatura "${tx.desc}" confirmada junto com ${
              settledLinkedCount > 0
                ? `${settledLinkedCount} lançamento(s) e `
                : ''
            }${linkedCardRecurrings.length} assinatura(s) do ${cardLabel}.`
          );
        } else {
          showNotice(`Status de "${tx.desc}" alterado para ${nextStatus}.`);
        }
      },
    });
  };

  const handleSyncPaidInvoiceItems = (
    invoiceTitle: string,
    cardLabel: string,
    pendingTxs: Transaction[]
  ) => {
    if (!liveSheet || !user || pendingTxs.length === 0) return;

    setPendingAction({
      kind: 'toggle-status',
      title: `Confirmar itens da fatura (${cardLabel})`,
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: `Como "${invoiceTitle}" já foi paga, vamos marcar ${pendingTxs.length} lançamento(s) pendente(s) do ${cardLabel} como "Confirmado" no banco de dados.`,
      confirmLabel: `Confirmar ${pendingTxs.length} lançamento(s)`,
      tone: 'indigo',
      details: [
        { label: 'Fatura quitada', value: invoiceTitle },
        { label: 'Cartão', value: cardLabel },
        {
          label: 'Itens a confirmar',
          value:
            pendingTxs.length <= 4
              ? pendingTxs.map((t) => t.desc).join(', ')
              : `${pendingTxs
                  .slice(0, 4)
                  .map((t) => t.desc)
                  .join(', ')} (+${pendingTxs.length - 4})`,
        },
        ...(currentUserLabel
          ? [{ label: 'Alterado por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await bulkSqliteTransactions('', {
          updates: pendingTxs.map((t) => ({
            id: t.id,
            status: 'Confirmado',
          })),
          actor: currentUserLabel,
        });
        await syncDatabase(true);
        showNotice(
          `${pendingTxs.length} lançamento(s) do ${cardLabel} confirmados no banco.`
        );
      },
    });
  };

  const handleRequestToggleAuditItem = (item: AuditItem) => {
    if (!liveSheet || !user) return;

    const nextStatus = item.done ? 'Em aberto' : 'Concluído';

    setPendingAction({
      kind: 'toggle-status',
      title: 'Atualizar apontamento de auditoria',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: `O status deste apontamento será atualizado para "${nextStatus}" no banco de dados.`,
      confirmLabel: item.done ? 'Reabrir apontamento' : 'Marcar como Concluído',
      tone: 'indigo',
      details: [
        { label: 'Tabela', value: item.tabTitle || 'Auditoria' },
        { label: 'Apontamento', value: item.title },
        ...(item.val > 0 ? [{ label: 'Valor', value: fmtBRL(item.val) }] : []),
        { label: 'Novo status', value: nextStatus },
        ...(currentUserLabel
          ? [{ label: 'Alterado por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await toggleSqliteAuditNote('', item.id);
        await syncDatabase(true);
        showNotice(`Apontamento "${item.title}" marcado como ${nextStatus}.`);
      },
    });
  };

  const handleRequestDeleteTransaction = (tx: Transaction) => {
    if (!liveSheet || !user) return;
    if (tx.origem !== 'MANUAL') {
      showNotice(
        'Lançamentos exportados de extrato são protegidos contra exclusão.'
      );
      return;
    }

    const createdByAnotherUser = isDifferentAuthor(tx.autor, user);

    setPendingAction({
      kind: 'delete-row',
      title: 'Excluir lançamento manual',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: `Cuidado: esta ação removerá permanentemente o lançamento "${tx.desc}" do banco de dados.`,
      extraWarning: createdByAnotherUser
        ? `Atenção: este lançamento foi registrado por ${tx.autor}, diferente da sua conta atual (${currentUserLabel}). Confirme se realmente deseja excluí-lo.`
        : undefined,
      requireConfirmWord: 'EXCLUIR',
      confirmLabel: 'Confirmar exclusão',
      tone: 'danger',
      details: [
        { label: 'Tabela', value: tx.tabTitle },
        { label: 'Descrição', value: tx.desc },
        { label: 'Competência', value: tx.comp },
        { label: 'Valor', value: fmtBRL(tx.val) },
        { label: 'Origem', value: 'MANUAL' },
        {
          label: 'Criado por',
          value: tx.autor || 'Não identificado',
        },
        ...(currentUserLabel
          ? [{ label: 'Exclusão por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await deleteSqliteTransaction('', tx.id);
        await syncDatabase(true);
        showNotice(`Lançamento manual "${tx.desc}" excluído do banco.`);
      },
    });
  };

  const handleRequestDeleteRecurring = (rec: RecurringCommitment) => {
    if (!liveSheet || !user) return;

    setPendingAction({
      kind: 'delete-row',
      title: 'Excluir conta fixa / recorrente',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: `Cuidado: esta ação removerá permanentemente a conta fixa "${rec.desc}" do banco de dados, retirando-a dos próximos meses. Lançamentos já pagos anteriormente não são apagados.`,
      requireConfirmWord: 'EXCLUIR',
      confirmLabel: 'Confirmar exclusão',
      tone: 'danger',
      details: [
        { label: 'Tabela', value: 'Recorrentes' },
        { label: 'Descrição', value: rec.desc },
        { label: 'Valor previsto', value: fmtBRL(rec.val) },
        { label: 'Conta / Cartão', value: rec.via || '-' },
        {
          label: 'Vencimento',
          value: rec.diaVencimento ? `Dia ${rec.diaVencimento}` : '-',
        },
        ...(currentUserLabel
          ? [{ label: 'Exclusão por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await deleteSqliteRecurring('', rec.id);
        await syncDatabase(true);
        showNotice(`Conta fixa "${rec.desc}" excluída do banco.`);
      },
    });
  };

  const handleConfirmCsvReconcile = async (plan: CsvReconciliationPlan) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de importar.');
    }
    const strAt = (row: Array<string | number>, idx: number) =>
      row[idx] !== undefined && row[idx] !== null
        ? String(row[idx]).trim()
        : '';
    const numAt = (row: Array<string | number>, idx: number) =>
      typeof row[idx] === 'number'
        ? row[idx]
        : parseBRL(String(row[idx] ?? '0'));

    const updates = plan.conversions.map((conv) => ({
      id: conv.existing.id,
      data: strAt(conv.updatedValues, 0) || conv.existing.data,
      comp: strAt(conv.updatedValues, 1) || conv.existing.comp || plan.comp,
      desc: strAt(conv.updatedValues, 2) || conv.csvDesc || conv.existing.desc,
      tipo: strAt(conv.updatedValues, 3) || conv.existing.tipo,
      cat: strAt(conv.updatedValues, 4) || conv.existing.cat,
      val: Math.abs(numAt(conv.updatedValues, 5)) || conv.existing.val,
      ent: strAt(conv.updatedValues, 6) || conv.existing.ent,
      via: strAt(conv.updatedValues, 7) || plan.viaLabel || conv.existing.via,
      status: strAt(conv.updatedValues, 8) || 'Confirmado',
      origem: 'EXPORTADO',
      recurringId: conv.existing.recurringId,
      autor: conv.existing.autor,
      obs: strAt(conv.updatedValues, 10),
    }));

    const creates = plan.additions.map((add) => ({
      data: strAt(add.values, 0) || add.data,
      comp: strAt(add.values, 1) || plan.comp,
      desc: strAt(add.values, 2) || add.previewDesc,
      tipo: strAt(add.values, 3) || add.tipo,
      cat: strAt(add.values, 4) || 'Outros',
      val: Math.abs(numAt(add.values, 5)) || add.val,
      ent: strAt(add.values, 6) || 'PF',
      via: strAt(add.values, 7) || plan.viaLabel,
      status: strAt(add.values, 8) || 'Confirmado',
      origem: 'EXPORTADO',
      obs: strAt(add.values, 10),
    }));

    const res = await bulkSqliteTransactions('', {
      updates,
      creates,
      deduplicate: true,
      actor: currentUserLabel,
    });
    await syncDatabase(true);
    showNotice(
      `Conciliação CSV concluída no banco: ${res.updatedCount} convertido(s) para Exportado, ${res.insertedCount} novo(s) e ${plan.skippedCount + res.skippedDuplicates} duplicado(s) ignorado(s).`
    );
  };

  const handleApplyReceiptPlan = async (plan: ReceiptApplyPlan) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de salvar.');
    }

    const txById = new Map(liveSheet.parsed.transactions.map((t) => [t.id, t]));
    const recById = new Map(liveSheet.parsed.recurrings.map((r) => [r.id, r]));

    const updates: Array<Record<string, unknown>> = [];
    const creates: Array<Record<string, unknown>> = [];
    const updatedTxIds = new Set<string>();
    let settledPendingCount = 0;
    let settledRecurringCount = 0;
    let settledLinkedCardItemsCount = 0;
    let newEntriesCount = 0;
    const paidCardInvoices: Array<{
      cardKey: string;
      monthLabel: string;
      excludeTxId?: string;
    }> = [];

    for (const entry of plan.items) {
      const { item, action, matchedTransactionId, matchedRecurringId } = entry;
      if (action === 'ignorar') continue;

      const itemDocLabel = item.sourceDocumentLabel || plan.documentLabel;
      const itemFileName = item.sourceFileName || plan.fileName;
      const receiptTag = `${itemDocLabel} (${itemFileName})`;

      if (action === 'quitar_pendente' && matchedTransactionId) {
        const existing = txById.get(matchedTransactionId);
        if (existing) {
          const combinedObs = item.obs
            ? `${item.obs} · ${receiptTag}`
            : existing.obsLimpa
              ? `${existing.obsLimpa} · ${receiptTag}`
              : receiptTag;
          const resolvedStatus = item.status || 'Confirmado';
          const resolvedOrigem: 'EXPORTADO' | 'MANUAL' =
            resolvedStatus === 'Confirmado' ? 'EXPORTADO' : 'MANUAL';
          const isLockedConfirmedExport =
            existing.origem === 'EXPORTADO' &&
            existing.statusEnum === 'CONFIRMADO';

          updates.push({
            id: existing.id,
            data: item.data || existing.data,
            comp: item.comp || existing.comp,
            desc: item.desc || existing.desc,
            tipo: item.tipo || existing.tipo,
            cat: item.cat || existing.cat,
            val: isLockedConfirmedExport ? existing.val : item.val,
            ent: item.ent || existing.ent,
            via: item.via || existing.via,
            status: resolvedStatus,
            origem: resolvedOrigem,
            recurringId: existing.recurringId,
            autor: existing.autor,
            obs: combinedObs,
          });
          updatedTxIds.add(existing.id);
          settledPendingCount++;

          if (resolvedStatus === 'Confirmado') {
            const invoiceCandidate: Transaction = {
              ...existing,
              desc: item.desc || existing.desc,
              tipo: item.tipo || existing.tipo,
              cat: item.cat || existing.cat,
              via: item.via || existing.via,
              obs: combinedObs,
              obsLimpa: combinedObs,
            };
            if (isCardInvoiceTransaction(invoiceCandidate)) {
              const cKey = getInvoiceCardKey({
                desc: invoiceCandidate.desc,
                via: invoiceCandidate.via,
                viaEnum: invoiceCandidate.viaEnum,
                obs: invoiceCandidate.obsLimpa,
              });
              if (cKey) {
                paidCardInvoices.push({
                  cardKey: cKey,
                  monthLabel: item.comp || existing.comp,
                  excludeTxId: existing.id,
                });
              }
            }
          }
          continue;
        }
      }

      const matchedRec =
        action === 'quitar_recorrente' && matchedRecurringId
          ? recById.get(matchedRecurringId)
          : undefined;
      const receiptNoteParts: string[] = [];
      if (matchedRec) receiptNoteParts.push(`Conta fixa: ${matchedRec.desc}`);
      if (item.obs) receiptNoteParts.push(item.obs);
      receiptNoteParts.push(receiptTag);

      const resolvedNewStatus = item.status || 'Confirmado';
      const resolvedNewOrigem: 'EXPORTADO' | 'MANUAL' =
        resolvedNewStatus === 'Confirmado' ? 'EXPORTADO' : 'MANUAL';
      const resolvedComp = item.comp || availableMonths[0] || '';
      const resolvedDesc =
        item.desc || matchedRec?.desc || 'Lançamento do comprovante';
      const resolvedCat = item.cat || matchedRec?.cat || 'Outros';
      const resolvedVia = item.via || matchedRec?.via || 'Conta Corrente';

      creates.push({
        data: item.data || new Date().toLocaleDateString('pt-BR'),
        comp: resolvedComp,
        desc: resolvedDesc,
        tipo: item.tipo,
        cat: resolvedCat,
        val: item.val,
        ent: item.ent,
        via: resolvedVia,
        status: resolvedNewStatus,
        origem: resolvedNewOrigem,
        recurringId: matchedRec?.id,
        obs: receiptNoteParts.join(' · '),
      });
      if (matchedRec) settledRecurringCount++;
      else newEntriesCount++;

      if (resolvedNewStatus === 'Confirmado') {
        const syntheticTx: Transaction = {
          id: `synthetic-${item.tempId}`,
          sheetRowNumber: 0,
          tabTitle: 'Lançamentos',
          sheetId: 102,
          data: item.data || '',
          comp: resolvedComp,
          compKey: '',
          desc: resolvedDesc,
          tipo: item.tipo,
          cat: resolvedCat,
          catEnum: '',
          val: item.val,
          ent: item.ent,
          via: resolvedVia,
          viaEnum: '',
          isCartao: false,
          status: 'Confirmado',
          statusEnum: 'CONFIRMADO',
          origem: resolvedNewOrigem,
          obs: receiptNoteParts.join(' · '),
          obsLimpa: receiptNoteParts.join(' · '),
        };
        const isInvoice =
          isCardInvoiceTransaction(syntheticTx) ||
          (matchedRec ? isCardInvoiceRecurring(matchedRec) : false);
        if (isInvoice) {
          const cKey = getInvoiceCardKey({
            desc: resolvedDesc,
            via: resolvedVia,
            obs: syntheticTx.obsLimpa,
          });
          if (cKey && resolvedComp) {
            paidCardInvoices.push({ cardKey: cKey, monthLabel: resolvedComp });
          }
        }
      }
    }

    if (paidCardInvoices.length > 0) {
      const seenInvoiceKeys = new Set<string>();
      for (const inv of paidCardInvoices) {
        const dedupeKey = `${inv.cardKey}::${normalizeText(inv.monthLabel)}`;
        if (seenInvoiceKeys.has(dedupeKey)) continue;
        seenInvoiceKeys.add(dedupeKey);
        const pendingForCard = findPendingCardTransactionsForInvoice({
          cardKey: inv.cardKey,
          monthLabel: inv.monthLabel,
          transactions: liveSheet.parsed.transactions,
          excludeTxId: inv.excludeTxId,
        }).filter((t) => !updatedTxIds.has(t.id));
        for (const linkedTx of pendingForCard) {
          updates.push({ id: linkedTx.id, status: 'Confirmado' });
          updatedTxIds.add(linkedTx.id);
          settledLinkedCardItemsCount++;
        }
      }
    }

    if (creates.length > 0 || updates.length > 0) {
      await bulkSqliteTransactions('', {
        creates,
        updates,
        deduplicate: true,
        actor: currentUserLabel,
      });
    }

    let balanceUpdated = false;
    let balanceUpdatedEstimated = false;
    if (plan.updateAccountBalance) {
      const ub = plan.updateAccountBalance;
      const existingAccount = ub.matchedBankBalanceId
        ? liveSheet.parsed.bankBalances.find(
            (b) => b.id === ub.matchedBankBalanceId
          )
        : undefined;
      const obsText = ub.isEstimated
        ? `${PENDING_BALANCE_MARKER} Atualizado via ${plan.documentLabel} (${plan.fileName}) sem saldo final · Falta o extrato completo com o saldo da conta para confirmar o saldo real.`
        : ub.note
          ? `Saldo confirmado via ${plan.documentLabel} (${plan.fileName}) · ${ub.note}`
          : `Saldo confirmado via ${plan.documentLabel} (${plan.fileName})`;

      await saveSqliteAccount('', {
        id: existingAccount?.id,
        label: existingAccount?.label || ub.bankName,
        institution: existingAccount?.institution || ub.bankName,
        entity: existingAccount?.entity || ub.entity,
        category: existingAccount?.category || 'Conta Corrente',
        value: ub.balance,
        detail: obsText,
        actor: currentUserLabel,
      });
      balanceUpdated = true;
      balanceUpdatedEstimated = Boolean(ub.isEstimated);
    }

    await syncDatabase(true);

    const summaryParts: string[] = [];
    if (settledPendingCount > 0)
      summaryParts.push(`${settledPendingCount} conta(s) prevista(s) quitada(s)`);
    if (settledRecurringCount > 0)
      summaryParts.push(`${settledRecurringCount} conta(s) fixa(s) paga(s)`);
    if (settledLinkedCardItemsCount > 0)
      summaryParts.push(
        `${settledLinkedCardItemsCount} item(ns) de cartão quitado(s) com a fatura`
      );
    if (newEntriesCount > 0)
      summaryParts.push(`${newEntriesCount} lançamento(s) novo(s)`);
    if (balanceUpdated) {
      summaryParts.push(
        balanceUpdatedEstimated
          ? 'saldo estimado atualizado com nota pendente'
          : 'saldo oficial da conta confirmado'
      );
    }

    showNotice(
      summaryParts.length > 0
        ? `Banco atualizado pelo comprovante: ${summaryParts.join(', ')}.`
        : 'Banco de dados sincronizado.'
    );
  };

  // Voice & Chat handler: strictly allows only adding debts or reporting payments.
  // NEVER deletes and NEVER marks as final "Confirmado".
  const handleApplyVoicePlan = async (plan: VoiceChatApplyPlan) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de salvar.');
    }

    const txById = new Map(liveSheet.parsed.transactions.map((t) => [t.id, t]));
    const recById = new Map(liveSheet.parsed.recurrings.map((r) => [r.id, r]));
    const updates: Array<Record<string, unknown>> = [];
    const creates: Array<Record<string, unknown>> = [];

    for (const item of plan.items) {
      const marker =
        item.intent === 'registrar_pagamento'
          ? VOICE_PAYMENT_PENDING_MARKER
          : VOICE_DEBT_MANUAL_MARKER;

      if (
        item.intent === 'registrar_pagamento' &&
        item.matchedTransactionId
      ) {
        const existing = txById.get(item.matchedTransactionId);
        if (existing) {
          const obsParts = [
            existing.obsLimpa || '',
            item.obs || '',
            marker,
          ].filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx);
          updates.push({
            id: existing.id,
            data: item.data || existing.data,
            comp: item.comp || existing.comp,
            desc: item.desc || existing.desc,
            tipo: item.tipo || existing.tipo,
            cat: item.cat || existing.cat,
            val: existing.origem === 'EXPORTADO' ? existing.val : item.val,
            ent: item.ent || existing.ent,
            via: item.via || existing.via,
            status: 'Pendente',
            origem: 'MANUAL',
            recurringId: existing.recurringId,
            autor: existing.autor,
            obs: obsParts.join(' · '),
          });
          continue;
        }
      }

      const matchedRec = item.matchedRecurringId
        ? recById.get(item.matchedRecurringId)
        : undefined;
      const noteParts: string[] = [];
      if (matchedRec) noteParts.push(`Conta fixa: ${matchedRec.desc}`);
      if (item.obs) noteParts.push(item.obs);
      noteParts.push(marker);

      creates.push({
        data: item.data || new Date().toLocaleDateString('pt-BR'),
        comp: item.comp || availableMonths[0] || '',
        desc: item.desc || matchedRec?.desc || 'Lançamento via voz/chat',
        tipo: item.tipo,
        cat: item.cat || matchedRec?.cat || 'Outros',
        val: item.val,
        ent: item.ent,
        via: item.via || matchedRec?.via || 'Conta Corrente',
        status: 'Pendente',
        origem: 'MANUAL',
        recurringId: matchedRec?.id,
        obs: noteParts.join(' · '),
      });
    }

    if (creates.length > 0 || updates.length > 0) {
      await bulkSqliteTransactions('', {
        creates,
        updates,
        deduplicate: false,
        actor: currentUserLabel,
      });
    }
    await syncDatabase(true);
    const total = creates.length + updates.length;
    showNotice(
      total > 0
        ? `${total} lançamento(s) via voz/chat salvo(s) no banco como Pendente.`
        : 'Banco de dados sincronizado.'
    );
  };

  const handleOpenAddAccountBalance = () => {
    setEditingAccountBalance(null);
    setDefaultAccountCategory('Conta Corrente');
    setIsAccountBalanceModalOpen(true);
  };

  const handleOpenAddInvestmentAccount = () => {
    setEditingAccountBalance(null);
    setDefaultAccountCategory('Investimento');
    setIsAccountBalanceModalOpen(true);
  };

  const handleOpenEditAccountBalance = (account: BankBalance) => {
    setEditingAccountBalance(account);
    setIsAccountBalanceModalOpen(true);
  };

  const handleSaveAccountBalance = async (params: {
    editingAccount?: BankBalance | null;
    payload: AccountBalancePayload;
    rowValues: Array<string | number>;
    targetTabTitle: string;
    needsCreateTab: boolean;
  }) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de salvar.');
    }
    await saveSqliteAccount('', {
      id: params.editingAccount?.id,
      label: params.payload.label,
      institution: params.editingAccount?.institution || params.payload.label,
      entity: params.payload.entity,
      category: params.payload.category,
      value: params.payload.value,
      detail: params.payload.obs || '',
      actor: currentUserLabel,
    });
    await syncDatabase(true);
    showNotice(
      `Saldo de "${params.payload.label}" (${fmtBRL(params.payload.value)}) salvo no banco.`
    );
  };

  const handleRequestDeleteAccountBalance = (account: BankBalance) => {
    if (!liveSheet || !user) return;

    setPendingAction({
      kind: 'delete-row',
      title: 'Remover conta dos saldos',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: `Esta ação removerá a conta "${account.label}" do banco de dados.`,
      requireConfirmWord: 'EXCLUIR',
      confirmLabel: 'Confirmar remoção',
      tone: 'danger',
      details: [
        { label: 'Conta', value: account.label },
        {
          label: 'Entidade / Tipo',
          value: `${account.entity} · ${account.category}`,
        },
        { label: 'Saldo registrado', value: fmtBRL(account.value) },
        ...(currentUserLabel
          ? [{ label: 'Removido por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        await deleteSqliteAccount('', account.id);
        await syncDatabase(true);
        showNotice(`Conta "${account.label}" removida do banco.`);
      },
    });
  };

  const handleRequestPayRecurring = (
    rec: RecurringCommitment,
    monthLabel: string
  ) => {
    if (!liveSheet || !user) return;
    const todayFormatted = new Date().toLocaleDateString('pt-BR');
    const entNorm: 'PF' | 'PJ' | 'Neutra' = normalizeText(rec.ent).includes('pj')
      ? 'PJ'
      : 'PF';

    const isExpense = rec.tipo === 'Despesa';
    const invoiceCardKey = isCardInvoiceRecurring(rec)
      ? getInvoiceCardKey(rec)
      : null;
    const pendingCardTxs = invoiceCardKey
      ? findPendingCardTransactionsForInvoice({
          cardKey: invoiceCardKey,
          monthLabel,
          transactions: liveSheet.parsed.transactions,
        })
      : [];
    const linkedCardRecurrings = invoiceCardKey
      ? liveSheet.parsed.recurrings.filter((r) => {
          const st = normalizeText(r.status);
          return (
            r.id !== rec.id &&
            !st.includes('inativ') &&
            !st.includes('cancel') &&
            !st.includes('paus') &&
            getRecurringCardKey(r, liveSheet.parsed.transactions) ===
              invoiceCardKey
          );
        })
      : [];
    const linkedSummaryNames = Array.from(
      new Set([
        ...linkedCardRecurrings.map((r) => r.desc),
        ...pendingCardTxs.map((t) => t.desc),
      ])
    );
    const hasLinkedCardItems =
      Boolean(invoiceCardKey) &&
      (pendingCardTxs.length > 0 || linkedCardRecurrings.length > 0);
    const cardLabel = invoiceCardKey
      ? getCardDisplayName(invoiceCardKey)
      : '';

    setPendingAction({
      kind: 'toggle-status',
      title: hasLinkedCardItems
        ? `Registrar pagamento da fatura (${cardLabel})`
        : isExpense
          ? 'Registrar pagamento do recorrente'
          : 'Registrar recebimento do recorrente',
      subtitle: `Base ativa: ${liveSheet.title}`,
      warningText: hasLinkedCardItems
        ? `Adicionaremos o pagamento confirmado de "${rec.desc}" no banco e quitaremos automaticamente ${
            pendingCardTxs.length > 0
              ? `${pendingCardTxs.length} lançamento(s) pendente(s) e `
              : ''
          }${linkedCardRecurrings.length} assinatura(s) vinculada(s) ao ${cardLabel} em ${monthLabel}.`
        : `Adicionaremos 1 lançamento confirmado no banco de dados para marcar "${rec.desc}" como ${isExpense ? 'pago' : 'recebido'} em ${monthLabel}.`,
      confirmLabel: hasLinkedCardItems
        ? 'Quitar fatura e assinaturas'
        : isExpense
          ? 'Confirmar pagamento'
          : 'Confirmar recebimento',
      tone: 'indigo',
      details: [
        { label: 'Tabela', value: 'Lançamentos' },
        { label: 'Compromisso', value: rec.desc },
        { label: 'Competência', value: monthLabel },
        { label: 'Valor', value: fmtBRL(rec.val) },
        { label: 'Conta / Meio', value: `${rec.via} · ${entNorm}` },
        { label: 'Status', value: 'Confirmado' },
        ...(hasLinkedCardItems
          ? [
              {
                label: 'Quitados com a fatura',
                value:
                  linkedSummaryNames.length <= 3
                    ? linkedSummaryNames.join(', ')
                    : `${linkedSummaryNames.slice(0, 3).join(', ')} (+${
                        linkedSummaryNames.length - 3
                      })`,
              },
            ]
          : []),
        ...(currentUserLabel
          ? [{ label: 'Registrado por', value: currentUserLabel }]
          : []),
      ],
      onConfirm: async () => {
        try {
          await createSqliteTransaction('', {
            data: todayFormatted,
            comp: monthLabel,
            desc: rec.desc,
            tipo: rec.tipo,
            cat: rec.cat || 'Outros',
            val: rec.val,
            ent: entNorm,
            via: rec.via || 'Conta Corrente',
            status: 'Confirmado',
            origem: 'MANUAL',
            recurringId: rec.id,
            obs: rec.obs
              ? `Recorrente · ${rec.obs}`
              : 'Quitado via Contas do Mês',
            actor: currentUserLabel,
          });
        } catch (err) {
          // Não registra de novo um pagamento que já aparece no banco.
          if (err instanceof Error && err.name === 'DuplicateTransactionError') {
            showNotice(`Não registrei "${rec.desc}" de novo. ${err.message}`);
            return;
          }
          throw err;
        }
        let settledLinkedCount = 0;
        if (pendingCardTxs.length > 0) {
          await bulkSqliteTransactions('', {
            updates: pendingCardTxs.map((t) => ({
              id: t.id,
              status: 'Confirmado',
            })),
            actor: currentUserLabel,
          });
          settledLinkedCount = pendingCardTxs.length;
        }
        await syncDatabase(true);
        if (hasLinkedCardItems) {
          showNotice(
            `Fatura "${rec.desc}" paga no banco junto com ${
              settledLinkedCount > 0
                ? `${settledLinkedCount} lançamento(s) e `
                : ''
            }${linkedCardRecurrings.length} assinatura(s) do ${cardLabel} em ${monthLabel}.`
          );
        } else {
          showNotice(
            `"${rec.desc}" registrado como ${isExpense ? 'pago' : 'recebido'} em ${monthLabel}.`
          );
        }
      },
    });
  };

  const availableMonths = useMemo(() => {
    if (!liveSheet) return [];
    const set = new Set<string>();
    liveSheet.parsed.monthlyProjections.forEach((m) => set.add(m.label));
    liveSheet.parsed.transactions.forEach((t) => {
      if (t.comp && t.comp !== 'sem competência') set.add(t.comp);
    });
    return Array.from(set);
  }, [liveSheet]);

  const availableCategories = useMemo(() => {
    if (!liveSheet) return [];
    const set = new Set<string>();
    liveSheet.parsed.resumoCategories.forEach((c) => set.add(c.cat));
    liveSheet.parsed.transactions.forEach((t) => {
      if (t.cat) set.add(t.cat);
    });
    liveSheet.parsed.accountPlan.forEach((p) => {
      if (p.conta) set.add(p.conta);
    });
    return Array.from(set);
  }, [liveSheet]);

  const availableAccounts = useMemo(() => {
    const defaults = [
      'Conta Corrente',
      'Cartão de Crédito',
      'Conta Nubank',
      'Cartão Nubank',
      'Conta C6',
      'Cartão C6',
      'Mercado Pago',
      'Cartão Mercado Pago',
      'Conta Itaú',
      'Cartão Itaú',
      'Conta Santander',
      'Cartão Santander',
      'Conta BTG',
      'Cartão BTG',
      'PIX / Transferência',
    ];
    const set = new Set<string>(defaults);
    if (liveSheet) {
      liveSheet.parsed.bankBalances.forEach((b) => {
        if (b.label) set.add(b.label);
        if (b.institution) set.add(b.institution);
      });
      liveSheet.parsed.transactions.forEach((t) => {
        if (t.via) set.add(t.via);
      });
      liveSheet.parsed.recurrings.forEach((r) => {
        if (r.via) set.add(r.via);
      });
    }
    return Array.from(set);
  }, [liveSheet]);

  const handleConfirmSplit = async (payload: SplitConfirmPayload) => {
    if (!liveSheet || !user) {
      throw new Error('Conecte-se novamente antes de separar.');
    }
    if (payload.parts.length < 2) {
      throw new Error('Informe pelo menos 2 contas separadas.');
    }

    if (payload.target.kind === 'transaction') {
      const tx = payload.target.transaction;
      await splitSqliteTransaction('', tx.id, {
        parts: payload.parts.map((p) => ({
          data: p.data || tx.data,
          comp: p.comp || tx.comp,
          desc: p.desc,
          tipo: tx.tipo,
          val: p.val,
          cat: p.cat || tx.cat,
          ent: p.ent || tx.ent,
          via: p.via || tx.via,
          status: 'Pendente',
          origem: 'MANUAL',
          obs: p.obs,
        })),
        actor: currentUserLabel,
      });
      await syncDatabase(true);
      showNotice(
        `"${tx.desc}" separado em ${payload.parts.length} lançamentos individuais no banco.`
      );
      return;
    }

    const rec = payload.target.recurring;
    await splitSqliteRecurring('', rec.id, {
      parts: payload.parts.map((p) => ({
        desc: p.desc,
        tipo: rec.tipo || 'Despesa',
        val: p.val,
        cat: p.cat || rec.cat,
        diaVencimento: p.diaVencimento || rec.diaVencimento || '',
        ent: p.ent || rec.ent,
        via: p.via || rec.via,
        status: rec.status || 'Ativo',
        obs: p.obs,
      })),
      actor: currentUserLabel,
    });
    await syncDatabase(true);
    showNotice(
      `Conta fixa "${rec.desc}" separada em ${payload.parts.length} contas no banco.`
    );
  };

  const rawAuditTab = useMemo(() => {
    if (!liveSheet) return undefined;
    return liveSheet.tabs.find((t) => {
      const n = normalizeText(t.title);
      return n.includes('auditoria') || n.includes('conciliacao');
    });
  }, [liveSheet]);

  const rawPlanTab = useMemo(() => {
    if (!liveSheet) return undefined;
    return liveSheet.tabs.find((t) => normalizeText(t.title).includes('plano'));
  }, [liveSheet]);

  // Staged presentation while building and syncing the personalized workspace
  if (buildPresentation) {
    return (
      <SystemBuildPresentation
        config={buildPresentation}
        onFinished={() => setBuildPresentation(null)}
      />
    );
  }

  // Session / Workspace Boot Gate
  if (isCheckingSession || (user && isCheckingWorkspace)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandMark className="w-14 h-14" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Preparando seu Lobby Familiar...
          </p>
        </div>
      </div>
    );
  }

  // Returning user who already has a linked account -> show the classic Login screen to continue
  if (!user && hasLinkedAccount && !forceNewUserChat) {
    return (
      <AuthOnboardingScreen
        user={null}
        isCheckingSession={false}
        isLoggingIn={isLoggingIn}
        isLoadingData={false}
        authError={authError}
        onLogin={() => handleLogin()}
        onSwitchAccount={() => handleLogin({ forceAccountSelect: true })}
        onLogout={handleLogout}
        onRetryConnect={() => handleLogin()}
        onStartFirstTimeChat={() => setForceNewUserChat(true)}
        themePreference={themePreference}
        isDark={isDark}
        onChangeThemePreference={setThemePreference}
      />
    );
  }

  // First-time AI Chat Onboarding Gate (no account linked yet OR signed-in account hasn't completed setup)
  if (!user || !workspaceProfile?.onboardingCompleted) {
    return (
      <OnboardingChatScreen
        user={user}
        authLoading={isLoggingIn}
        authError={authError}
        onSignIn={() => handleLogin()}
        onLogout={handleLogout}
        getIdToken={handleGetIdToken}
        onCompleteOnboarding={handleCompleteOnboarding}
        onResetAllForTesting={handleResetAllForTesting}
        themePreference={themePreference}
        isDark={isDark}
        onChangeThemePreference={setThemePreference}
      />
    );
  }

  // Signed in & onboarding completed, loading or reconnecting to Firestore snapshot
  if (!liveSheet) {
    return (
      <AuthOnboardingScreen
        user={user}
        isCheckingSession={false}
        isLoggingIn={isLoggingIn}
        isLoadingData={isSyncing || !authError}
        authError={authError}
        onLogin={() => handleLogin()}
        onSwitchAccount={() => handleLogin({ forceAccountSelect: true })}
        onLogout={handleLogout}
        onRetryConnect={() => {
          syncDatabase(true).catch(() => {});
        }}
        themePreference={themePreference}
        isDark={isDark}
        onChangeThemePreference={setThemePreference}
      />
    );
  }

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const parsed = liveSheet.parsed;

  const openFinanceTab = (tab: TabId) => {
    setActiveModule('financas');
    setActiveTab(tab);
    setIsFinancasMenuOpen(true);
  };

  const handleOpenMonth = (idx: number) => {
    setActiveMonthIdx(idx);
    setActiveModule('financas');
    setActiveTab('mensal');
    setIsFinancasMenuOpen(true);
  };

  const mobileMoreTabs = NAV_ITEMS.filter(
    (item) => !PRIMARY_MOBILE_FINANCE_TABS.includes(item.id)
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex transition-colors">
      {/* Desktop Sidebar Navigation (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-brand text-slate-200 border-r border-white/10">
        <button
          type="button"
          onClick={() => setActiveModule('lobby')}
          className="px-5 h-16 flex items-center gap-3 border-b border-white/10 text-left hover:bg-white/5 transition-colors"
        >
          <BrandMark className="w-10 h-10" tone="onDark" />
          <div className="min-w-0">
            <span className="block text-sm font-bold tracking-tight text-white whitespace-nowrap truncate">
              {workspaceProfile?.familyName || 'Lobby Familiar'}
            </span>
            {workspaceProfile && workspaceProfile.memberEmails.length > 1 && (
              <span className="block text-[10px] text-slate-400 truncate">
                {workspaceProfile.memberEmails.length} pessoas com acesso
              </span>
            )}
          </div>
        </button>

        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {/* Top-level Lobby Home */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveModule('lobby')}
              className={`w-full px-3 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-3 transition-colors whitespace-nowrap ${
                activeModule === 'lobby'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Home className="w-4 h-4 shrink-0" />
              <span className="truncate">Início do Lobby</span>
            </button>
          </div>

          {/* Expandable Module: Finanças da Família */}
          <div className="pt-3 border-t border-white/10 space-y-2">
            <button
              type="button"
              onClick={() => setIsFinancasMenuOpen((prev) => !prev)}
              aria-expanded={isFinancasMenuOpen}
              className={`w-full px-3 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                activeModule === 'financas' && !isFinancasMenuOpen
                  ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/40'
                  : activeModule === 'financas'
                    ? 'bg-white/5 text-white hover:bg-white/10'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <Wallet className="w-4 h-4 text-indigo-400 shrink-0" />
                <span className="truncate">Finanças da Família</span>
              </span>
              {isFinancasMenuOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
            </button>

            {isFinancasMenuOpen && (
              <div className="ml-3 pl-2.5 border-l border-white/10 space-y-4 pt-1">
                <div>
                  <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
                    Dia a dia
                  </p>
                  <div className="space-y-1">
                    {NAV_ITEMS.filter((i) => i.group === 'principal').map(
                      (item) => {
                        const Icon = item.icon;
                        const isActive =
                          activeModule === 'financas' && activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openFinanceTab(item.id)}
                            className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                <div>
                  <p className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400">
                    Planejamento e gestão
                  </p>
                  <div className="space-y-1">
                    {NAV_ITEMS.filter((i) => i.group === 'gestao').map(
                      (item) => {
                        const Icon = item.icon;
                        const isActive =
                          activeModule === 'financas' && activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openFinanceTab(item.id)}
                            className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-indigo-600 text-white'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </nav>

        {/* Connected Account Footer */}
        <div className="p-4 border-t border-white/10 space-y-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {user.displayName || user.email}
            </p>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              Banco Exclusivo · {liveSheet.parsed.transactions.length}{' '}
              lançamentos
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              handleRefreshDatabaseStatus().catch(() => {});
              setIsSqliteModalOpen(true);
            }}
            className="w-full inline-flex items-center justify-between gap-2 px-2.5 py-2 text-[11px] font-semibold bg-indigo-950/80 hover:bg-indigo-900/80 text-indigo-200 border border-indigo-800/70 rounded-md transition-colors whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Database className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              Banco de Dados / Backup
            </span>
            <span className="text-[10px] font-bold text-emerald-400 shrink-0">
              Ativo
            </span>
          </button>
          <button
            type="button"
            onClick={handleRequestResetForTesting}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-800/60 rounded-md transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            Limpar e refazer início
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-slate-100 rounded-md transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            Sair da conta
          </button>
          <p className="pt-1 text-center text-[10px] text-slate-400 tabular-nums truncate" title="Versão do Lobby Familiar">
            {getVersionLabel()}
          </p>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-24 lg:pb-10">
        {/* Clean 1-row Contextual Top Header */}
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-3 transition-colors">
          <div className="min-w-0">
            {activeModule === 'lobby' ? (
              <>
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {workspaceProfile?.familyName || 'Lobby Familiar'}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
                  Central da família · Atualizado às {liveSheet.lastSyncedAt}
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => setActiveModule('lobby')}
                    className="hover:text-indigo-700 dark:hover:text-indigo-400 font-medium transition-colors whitespace-nowrap"
                  >
                    Lobby Familiar
                  </button>
                  <ChevronRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                  <span className="truncate">Finanças da Família</span>
                </div>
                <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate leading-tight">
                  {activeNav.label}
                </h1>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle
              preference={themePreference}
              isDark={isDark}
              onChangePreference={setThemePreference}
              variant="compact"
            />

            <button
              type="button"
              onClick={() => setHideValues((prev) => !prev)}
              aria-pressed={!hideValues}
              title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
              aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
              className={`inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-2.5 py-2 text-xs font-semibold border rounded-lg transition-colors shrink-0 ${
                hideValues
                  ? 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60'
              }`}
            >
              {hideValues ? (
                <EyeOff className="w-4 h-4 shrink-0" />
              ) : (
                <Eye className="w-4 h-4 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isSyncing}
              title="Recarregar dados do banco"
              aria-label="Atualizar banco de dados"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] min-w-[40px] sm:min-w-0 px-2.5 sm:px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">Atualizar</span>
            </button>

            {activeModule === 'financas' ? (
              <button
                type="button"
                onClick={() => openAiModal('device')}
                title="Enviar comprovante, usar Chat/Voz, importar CSV ou criar lançamento manual"
                aria-label="Comprovante e lançamentos"
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span>Comprovante</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openFinanceTab('resumo')}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Wallet className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span>Finanças</span>
              </button>
            )}
          </div>
        </header>

        {/* Content Area */}
        <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
          {parsed.transactions.length === 0 &&
            parsed.bankBalances.length === 0 && (
              <div className="p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <Database className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                  <div className="text-xs">
                    <p className="font-bold text-indigo-950 dark:text-indigo-100">
                      Seu banco de dados exclusivo está limpo e pronto para uso
                    </p>
                    <p className="text-indigo-800/90 dark:text-indigo-300 mt-0.5">
                      Comece cadastrando uma conta bancária, registrando seu
                      primeiro lançamento ou restaurando um backup JSON.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenAddAccountBalance}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nova conta
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenCreateTx}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-200 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100/60 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Novo lançamento
                  </button>
                </div>
              </div>
            )}

          {authError && (
            <div className="p-3.5 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-900 text-xs text-red-700 dark:text-rose-300 flex items-center justify-between gap-3">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                className="font-semibold hover:underline shrink-0"
              >
                Fechar
              </button>
            </div>
          )}

          {statusNotice && (
            <div className="p-3.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs border border-slate-800 dark:border-slate-700 flex items-center justify-between gap-3">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => setStatusNotice(null)}
                className="text-slate-300 hover:text-white shrink-0"
              >
                Fechar
              </button>
            </div>
          )}

          {activeModule === 'lobby' && (
            <LobbyHomeTab
              user={user}
              liveSheet={liveSheet}
              hideValues={hideValues}
              onOpenFinanceTab={openFinanceTab}
              onOpenVoiceChat={() => openAiModal('chat')}
              onOpenReceiptAnalyzer={() => openAiModal('device')}
              onOpenNewTransaction={handleOpenCreateTx}
            />
          )}

          {activeModule === 'financas' && activeTab === 'resumo' && (
            <ResumoTab
              hideValues={hideValues}
              isDark={isDark}
              kpisFromResumo={parsed.kpisFromResumo}
              bankBalances={parsed.bankBalances}
              monthlyProjections={parsed.monthlyProjections}
              resumoCategories={parsed.resumoCategories}
              transactions={parsed.transactions}
              recurrings={parsed.recurrings}
              installments={parsed.installments}
              activeMonthIdx={activeMonthIdx}
              onChangeMonthIdx={setActiveMonthIdx}
              onRequestPayRecurring={handleRequestPayRecurring}
              onOpenMonth={handleOpenMonth}
              onJumpTab={openFinanceTab}
              onEditTransaction={handleOpenEditTx}
              onRequestToggleStatus={handleRequestToggleStatus}
              onRequestDeleteTransaction={handleRequestDeleteTransaction}
              onOpenAddAccountBalance={handleOpenAddAccountBalance}
              onOpenAddInvestmentAccount={handleOpenAddInvestmentAccount}
              onEditAccountBalance={handleOpenEditAccountBalance}
              onDeleteAccountBalance={handleRequestDeleteAccountBalance}
            />
          )}

          {activeModule === 'financas' && activeTab === 'mensal' && (
            <MensalTab
              monthlyProjections={parsed.monthlyProjections}
              activeMonthIdx={activeMonthIdx}
              onChangeMonthIdx={setActiveMonthIdx}
              transactions={parsed.transactions}
              recurrings={parsed.recurrings}
              installments={parsed.installments}
              bankBalances={parsed.bankBalances}
              onOpenAudit={() => setActiveTab('auditoria')}
              onOpenNewTransaction={handleOpenCreateTx}
              onEditTransaction={handleOpenEditTx}
              onRequestToggleStatus={handleRequestToggleStatus}
              onRequestDeleteTransaction={handleRequestDeleteTransaction}
              onRequestPayRecurring={handleRequestPayRecurring}
              onEditRecurringForMonth={handleOpenEditRecurringForMonth}
              onRequestDeleteRecurring={handleRequestDeleteRecurring}
            />
          )}

          {activeModule === 'financas' && activeTab === 'pendencias' && (
            <PendenciasTab
              monthlyProjections={parsed.monthlyProjections}
              activeMonthIdx={activeMonthIdx}
              onChangeMonthIdx={setActiveMonthIdx}
              transactions={parsed.transactions}
              recurrings={parsed.recurrings}
              installments={parsed.installments}
              bankBalances={parsed.bankBalances}
              onOpenAudit={() => setActiveTab('auditoria')}
              onRequestToggleStatus={handleRequestToggleStatus}
              onRequestPayRecurring={handleRequestPayRecurring}
              onEditTransaction={handleOpenEditTx}
              onRequestDeleteTransaction={handleRequestDeleteTransaction}
              onRequestDeleteRecurring={handleRequestDeleteRecurring}
              onSplitItem={(target) => setSplitTarget(target)}
              onOpenNewTransaction={handleOpenCreateTx}
              onOpenNewRecurring={() => setCommitmentModalMode('recorrente')}
              onOpenReceiptAnalyzer={() => openAiModal('device')}
              onSyncPaidInvoiceItems={handleSyncPaidInvoiceItems}
            />
          )}

          {activeModule === 'financas' && activeTab === 'lancamentos' && (
            <LancamentosTab
              transactions={parsed.transactions}
              onOpenNewTransaction={handleOpenCreateTx}
              onOpenImportCsv={() => setIsImportCsvModalOpen(true)}
              onOpenReceiptAnalyzer={() => openAiModal('device')}
              onEditTransaction={handleOpenEditTx}
              onSplitTransaction={(tx) =>
                setSplitTarget({ kind: 'transaction', transaction: tx })
              }
              onRequestToggleStatus={handleRequestToggleStatus}
              onRequestDeleteTransaction={handleRequestDeleteTransaction}
              onExportedJson={(count) =>
                showNotice(
                  `JSON exportado com ${count} lançamentos padronizados (ENUMs).`
                )
              }
            />
          )}

          {activeModule === 'financas' && activeTab === 'parcelas' && (
            <ParcelasTab
              installments={parsed.installments}
              schedule={parsed.installmentSchedule}
              scheduleFromSheet={parsed.installmentScheduleFromSheet}
              onOpenNewInstallment={() => setCommitmentModalMode('parcela')}
              isDark={isDark}
            />
          )}

          {activeModule === 'financas' && activeTab === 'recorrentes' && (
            <RecorrentesTab
              recurrings={parsed.recurrings}
              onOpenNewRecurring={() => {
                setEditingRecurring(null);
                setCommitmentModalMode('recorrente');
              }}
              onEditRecurring={handleOpenEditRecurring}
              onDeleteRecurring={handleRequestDeleteRecurring}
            />
          )}

          {activeModule === 'financas' && activeTab === 'auditoria' && (
            <AuditoriaTab
              pjFiscal={parsed.pjFiscal}
              bankReconciliations={parsed.bankReconciliations}
              bankBalances={parsed.bankBalances}
              auditItems={parsed.auditItems}
              rawAuditTab={rawAuditTab}
              monthlyProjections={parsed.monthlyProjections}
              rawResumoProjections={parsed.rawResumoProjections}
              activeMonthIdx={activeMonthIdx}
              onChangeMonthIdx={setActiveMonthIdx}
              transactions={parsed.transactions}
              recurrings={parsed.recurrings}
              installments={parsed.installments}
              onRequestToggleAuditItem={handleRequestToggleAuditItem}
              onOpenAddAccountBalance={handleOpenAddAccountBalance}
              onOpenReceiptAnalyzer={() => openAiModal('device')}
            />
          )}

          {activeModule === 'financas' && activeTab === 'plano' && (
            <PlanoContasTab
              accountPlan={parsed.accountPlan}
              rawPlanTab={rawPlanTab}
            />
          )}

          {activeModule === 'financas' && activeTab === 'planilha' && (
            <PlanilhaAoVivoTab
              liveSheet={liveSheet}
              isSyncing={isSyncing}
              onOpenSqliteManager={() => {
                handleRefreshDatabaseStatus().catch(() => {});
                setIsSqliteModalOpen(true);
              }}
              onSyncNow={handleManualRefresh}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 h-16 px-1 transition-colors"
      >
        <button
          type="button"
          onClick={() => {
            setActiveModule('lobby');
            setIsMobileMoreOpen(false);
          }}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
            activeModule === 'lobby' && !isMobileMoreOpen
              ? 'text-indigo-700 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Home className="w-5 h-5 shrink-0" />
          <span className="text-[10px] leading-none truncate">Lobby</span>
        </button>

        {PRIMARY_MOBILE_FINANCE_TABS.map((tabId) => {
          const item = NAV_ITEMS.find((n) => n.id === tabId)!;
          const Icon = item.icon;
          const isActive =
            activeModule === 'financas' &&
            activeTab === item.id &&
            !isMobileMoreOpen;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                openFinanceTab(item.id);
                setIsMobileMoreOpen(false);
              }}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                isActive
                  ? 'text-indigo-700 dark:text-indigo-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="text-[10px] leading-none truncate">
                {item.shortLabel}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setIsMobileMoreOpen((prev) => !prev)}
          aria-expanded={isMobileMoreOpen}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
            isMobileMoreOpen ||
            (activeModule === 'financas' &&
              !PRIMARY_MOBILE_FINANCE_TABS.includes(activeTab))
              ? 'text-indigo-700 dark:text-indigo-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <MoreHorizontal className="w-5 h-5 shrink-0" />
          <span className="text-[10px] leading-none">Mais</span>
        </button>
      </nav>

      {/* Mobile "Mais" Bottom Sheet Drawer */}
      {isMobileMoreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-slate-950/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-end"
          onClick={() => setIsMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white dark:bg-slate-900 rounded-t-2xl border-t border-slate-200 dark:border-slate-800 p-4 pb-20 space-y-4 max-h-[82vh] overflow-y-auto shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Finanças da Família · Mais áreas
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Lobby Familiar
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen(false)}
                aria-label="Fechar menu"
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Aparência da tela
              </span>
              <ThemeToggle
                preference={themePreference}
                isDark={isDark}
                onChangePreference={setThemePreference}
                variant="segmented"
              />
            </div>

            <div className="grid grid-cols-1 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {mobileMoreTabs.map((item) => {
                const Icon = item.icon;
                const isActive =
                  activeModule === 'financas' && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      openFinanceTab(item.id);
                      setIsMobileMoreOpen(false);
                    }}
                    className={`w-full px-4 py-3 text-left flex items-center gap-3 min-h-[52px] transition-colors ${
                      isActive
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive
                          ? 'text-indigo-700 dark:text-indigo-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold truncate">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 pt-1">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    openAiModal('device');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-xl transition-colors"
                >
                  <Sparkles className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                  Comprovante IA
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    openAiModal('chat');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-xl transition-colors"
                >
                  <Mic className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                  Chat / Voz
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    setIsImportCsvModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-xl transition-colors"
                >
                  <Upload className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Importar CSV
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    handleRefreshDatabaseStatus().catch(() => {});
                    setIsSqliteModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 rounded-xl transition-colors"
                >
                  <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  Banco de Dados
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  handleRequestResetForTesting();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 dark:hover:bg-rose-950/70 rounded-xl transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Limpar tudo e refazer chat inicial
              </button>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    handleLogout();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              </div>
              <p className="text-center text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                {getVersionLabel()}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <NewTransactionModal
        isOpen={isNewTxModalOpen}
        editingTransaction={editingTx}
        recurringDraft={recurringTxDraft}
        onClose={() => {
          setIsNewTxModalOpen(false);
          setEditingTx(null);
          setRecurringTxDraft(null);
        }}
        spreadsheetTitle={liveSheet.title}
        currentUserLabel={currentUserLabel}
        availableTabs={liveSheet.tabs}
        lancamentosSchema={parsed.schemas.lancamentos}
        availableMonths={availableMonths}
        availableCategories={availableCategories}
        onConfirmAppend={handleConfirmAppendRow}
        onConfirmUpdateRow={handleConfirmUpdateRow}
      />

      <ImportCsvModal
        isOpen={isImportCsvModalOpen}
        onClose={() => setIsImportCsvModalOpen(false)}
        spreadsheetTitle={liveSheet.title}
        currentUserLabel={currentUserLabel}
        availableMonths={availableMonths}
        availableTabs={liveSheet.tabs}
        lancamentosSchema={parsed.schemas.lancamentos}
        existingTransactions={parsed.transactions}
        onConfirmReconcile={handleConfirmCsvReconcile}
      />

      <ConfirmActionModal
        action={pendingAction}
        onClose={() => setPendingAction(null)}
      />

      <NewCommitmentModal
        mode={commitmentModalMode}
        editingRecurring={editingRecurring}
        onClose={() => {
          setCommitmentModalMode(null);
          setEditingRecurring(null);
        }}
        spreadsheetTitle={liveSheet.title}
        currentUserLabel={currentUserLabel}
        availableTabs={liveSheet.tabs}
        schema={
          commitmentModalMode === 'parcela'
            ? parsed.schemas.parcelas
            : parsed.schemas.recorrentes
        }
        onConfirmAppend={handleConfirmAppendRow}
        onConfirmUpdateRecurring={handleConfirmUpdateRecurring}
      />

      <AccountBalanceModal
        isOpen={isAccountBalanceModalOpen}
        editingAccount={editingAccountBalance}
        defaultCategory={defaultAccountCategory}
        onClose={() => {
          setIsAccountBalanceModalOpen(false);
          setEditingAccountBalance(null);
          setDefaultAccountCategory('Conta Corrente');
        }}
        spreadsheetTitle={liveSheet.title}
        currentUserLabel={currentUserLabel}
        saldosSchema={parsed.schemas.saldos}
        availableTabs={liveSheet.tabs}
        onSaveAccountBalance={handleSaveAccountBalance}
      />

      <ReceiptAnalyzerModal
        isOpen={isReceiptModalOpen}
        initialTab={receiptModalInitialTab}
        initialHideValues={hideValues}
        onClose={() => setIsReceiptModalOpen(false)}
        spreadsheetTitle={liveSheet.title}
        defaultMonth={
          parsed.monthlyProjections[activeMonthIdx]?.label ||
          availableMonths[0] ||
          ''
        }
        availableMonths={availableMonths}
        availableCategories={availableCategories}
        transactions={parsed.transactions}
        recurrings={parsed.recurrings}
        bankBalances={parsed.bankBalances}
        onApplyPlan={handleApplyReceiptPlan}
        onApplyVoicePlan={handleApplyVoicePlan}
        onOpenManualTransaction={handleOpenCreateTx}
        onOpenImportCsv={() => setIsImportCsvModalOpen(true)}
        onOpenNewRecurring={() => {
          setEditingRecurring(null);
          setCommitmentModalMode('recorrente');
        }}
      />

      <SplitTransactionModal
        target={splitTarget}
        spreadsheetTitle={liveSheet.title}
        initialHideValues={hideValues}
        availableCategories={availableCategories}
        availableAccounts={availableAccounts}
        onClose={() => setSplitTarget(null)}
        onConfirmSplit={handleConfirmSplit}
      />

      <SqliteManagerModal
        isOpen={isSqliteModalOpen}
        onClose={() => setIsSqliteModalOpen(false)}
        sqliteStatus={sqliteStatus}
        onDownloadBackup={handleDownloadBackup}
        onRestoreBackup={handleRestoreBackup}
        onClearAllData={handleClearAllData}
        onResetAndRestartOnboarding={handleResetAllForTesting}
        onRefreshStatus={handleRefreshDatabaseStatus}
      />
    </div>
  );
}
