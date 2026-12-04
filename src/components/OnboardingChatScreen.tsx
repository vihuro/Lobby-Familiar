import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  LogOut,
  Paperclip,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { BankAccountCategory, Transaction } from '../types/finance';
import type {
  CompleteOnboardingPayload,
  WorkspaceProfileType,
} from '../services/sqliteClient';
import {
  clearGoogleContactsAccessToken,
  getGoogleContactsAccessToken,
  requestGoogleContactsAccess,
} from '../services/googleAuth';
import {
  ContactsAuthError,
  fetchGoogleContactsSuggestions,
  filterGoogleContactSuggestions,
  GoogleContactSuggestion,
  searchGoogleContactsLive,
} from '../services/googleContacts';
import { fmtBRL } from '../utils/format';
import { safeParseApiResponse } from '../utils/safeFetchJson';
import type { ThemePreference } from '../hooks/useThemePreference';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ThemeToggle } from './ThemeToggle';

type OnboardingStage = 'auth' | 'perfil' | 'extratos' | 'familia' | 'revisao';

interface DraftAccount {
  tempId: string;
  label: string;
  institution: string;
  entity: 'PF' | 'PJ';
  category: BankAccountCategory;
  balance: number;
  balanceConfirmed: boolean;
  detail: string;
  selected: boolean;
}

interface DraftTransaction {
  tempId: string;
  data: string;
  comp: string;
  desc: string;
  tipo: Transaction['tipo'];
  cat: string;
  val: number;
  ent: Transaction['ent'];
  via: string;
  obs: string;
}

interface DraftRecurring {
  tempId: string;
  desc: string;
  tipo: 'Receita' | 'Despesa';
  cat: string;
  val: number;
  diaVencimento: string;
  ent: 'PF' | 'PJ';
  via: string;
  confidence: 'alta' | 'media';
  occurrencesCount: number;
  patternReason: string;
  selected: boolean;
}

interface DraftInstallment {
  tempId: string;
  cartao: string;
  desc: string;
  atual: number;
  total: number;
  valor: number;
  fim: string;
  selected: boolean;
}

interface DraftFamilyMember {
  id: string;
  name: string;
  relationship: string;
  email: string;
}

interface DetectedHolder {
  id: string;
  name: string;
  entity: 'PF' | 'PJ';
  sourceFile: string;
  resolved: boolean;
}

interface AnalysisBatchSummary {
  fileNames: string[];
  accountsCount: number;
  transactionsCount: number;
  recurringsCount: number;
  installmentsCount: number;
  recurringIds: string[];
  accountIds: string[];
  installmentIds: string[];
  coveredEntities: Array<'PF' | 'PJ'>;
}

interface AiSummaryMetrics {
  familyName: string;
  profileType: WorkspaceProfileType;
  totalConfirmedBalance: number;
  pfConfirmedBalance: number;
  pjConfirmedBalance: number;
  accountsCount: number;
  confirmedAccountsCount: number;
  unconfirmedAccountsCount: number;
  accountsBreakdown: Array<{
    label: string;
    entity: 'PF' | 'PJ';
    balance: number;
    balanceConfirmed: boolean;
  }>;
  transactionsCount: number;
  totalIncome: number;
  totalExpenses: number;
  netPeriod: number;
  topExpenseCategories: Array<{
    category: string;
    total: number;
    pct: number;
  }>;
  recurringsCount: number;
  monthlyRecurringExpenses: number;
  monthlyRecurringIncome: number;
  installmentsCount: number;
  monthlyInstallmentsTotal: number;
  googleAccessCount: number;
}

interface AiSummaryNarrative {
  headline: string;
  narrative: string;
  balanceExplanation: string;
  spendingExplanation: string;
  recurringExplanation: string;
  familyExplanation: string;
  highlights: string[];
  closingQuestion: string;
}

interface AiSummaryPayload {
  metrics: AiSummaryMetrics;
  summary: AiSummaryNarrative;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  quickReplies?: string[];
  attachments?: string[];
  analysisBatch?: AnalysisBatchSummary;
  holderIdsToClarify?: string[];
  aiSummary?: AiSummaryPayload;
  showAuthCard?: boolean;
  showUploadCard?: boolean;
  uploadHint?: string;
  showFamilyCard?: boolean;
}

interface OnboardingChatScreenProps {
  user: User | null;
  authLoading: boolean;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onLogout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  onCompleteOnboarding: (payload: CompleteOnboardingPayload) => Promise<void>;
  onResetAllForTesting: () => Promise<void>;
  themePreference: ThemePreference;
  isDark: boolean;
  onChangeThemePreference: (next: ThemePreference) => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.csv,.txt,.png,.jpg,.jpeg,.webp';

const RELATIONSHIP_OPTIONS = [
  'Esposa',
  'Marido',
  'Filho',
  'Filha',
  'Mãe',
  'Pai',
  'Outro familiar',
] as const;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () =>
      reject(new Error(`Não foi possível ler o arquivo "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function getFirstName(user: User | null): string {
  if (!user) return '';
  const display = (user.displayName || '').trim();
  if (display) return display.split(/\s+/)[0];
  const email = (user.email || '').trim();
  return email ? email.split('@')[0] : '';
}

function normalizeNameKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const OnboardingChatScreen: React.FC<OnboardingChatScreenProps> = ({
  user,
  authLoading,
  authError,
  onSignIn,
  onLogout,
  getIdToken,
  onCompleteOnboarding,
  onResetAllForTesting,
  themePreference,
  isDark,
  onChangeThemePreference,
}) => {
  const [stage, setStage] = useState<OnboardingStage>(user ? 'perfil' : 'auth');
  const [uploadUnlocked, setUploadUnlocked] = useState(false);
  const [aiSummaryGenerated, setAiSummaryGenerated] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (user) {
      const first = getFirstName(user);
      return [
        {
          id: 'welcome-signed-in',
          role: 'assistant',
          text: `Olá${first ? `, ${first}` : ''}! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua família do zero com você — primeiro entendendo sua rotina, depois analisando os extratos que você enviar para detectar contas fixas e montar um resumo completo antes de abrir o painel.\n\nPara começar: como você quer chamar este espaço e vai controlar apenas Pessoa Física (PF) ou também empresa/MEI (PF + PJ)?`,
          quickReplies: [
            'Só Pessoa Física (PF)',
            'Pessoa Física + Empresa (PF e PJ)',
          ],
        },
      ];
    }
    return [
      {
        id: 'welcome-guest',
        role: 'assistant',
        text: 'Olá! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua casa do zero com base na sua rotina e nos extratos que conversarmos — organizando contas, lançamentos, recorrências e acessos da família.',
      },
      {
        id: 'auth-step',
        role: 'assistant',
        text: 'Para criarmos sua base exclusiva e segura, comece vinculando sua conta Google abaixo:',
        showAuthCard: true,
      },
    ];
  });

  // Draft system blueprint assembled during conversation
  const [familyName, setFamilyName] = useState('');
  const [profileType, setProfileType] = useState<WorkspaceProfileType>('PF');
  const [profileTypeChosen, setProfileTypeChosen] = useState(false);
  const [banksMentioned, setBanksMentioned] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<DraftAccount[]>([]);
  const [transactions, setTransactions] = useState<DraftTransaction[]>([]);
  const [recurrings, setRecurrings] = useState<DraftRecurring[]>([]);
  const [installments, setInstallments] = useState<DraftInstallment[]>([]);
  const [familyMembers, setFamilyMembers] = useState<DraftFamilyMember[]>([]);
  const [detectedHolders, setDetectedHolders] = useState<DetectedHolder[]>([]);
  const [coveredEntities, setCoveredEntities] = useState<Array<'PF' | 'PJ'>>([]);
  const [uploadedFileNames, setUploadedFileNames] = useState<string[]>([]);

  // Inline holder clarification state (holderId -> selected relationship + optional email)
  const [holderDrafts, setHolderDrafts] = useState<
    Record<string, { relationship: string; email: string }>
  >({});

  // Inline family form inputs
  const [chatInput, setChatInput] = useState('');
  const [memberNameInput, setMemberNameInput] = useState('');
  const [memberRelationInput, setMemberRelationInput] = useState('Esposa');
  const [memberEmailInput, setMemberEmailInput] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [activeFamilyQuery, setActiveFamilyQuery] = useState('');

  // Google Contacts suggestions state (in-memory session token only)
  const [googleContacts, setGoogleContacts] = useState<GoogleContactSuggestion[]>([]);
  const [liveSearchContacts, setLiveSearchContacts] = useState<GoogleContactSuggestion[]>([]);
  const [contactsConnected, setContactsConnected] = useState<boolean>(() =>
    Boolean(getGoogleContactsAccessToken())
  );
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);

  // Loading & error states
  const [sendingChat, setSendingChat] = useState(false);
  const [analyzingFiles, setAnalyzingFiles] = useState(false);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [buildingSystem, setBuildingSystem] = useState(false);
  const [resettingTest, setResettingTest] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [lastFailedFiles, setLastFailedFiles] = useState<File[] | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const greetedUserUidRef = useRef<string | null>(user ? user.uid : null);

  // Transition smoothly when user signs in via the inline Google button
  useEffect(() => {
    if (!user) {
      greetedUserUidRef.current = null;
      setStage('auth');
      setUploadUnlocked(false);
      return;
    }
    if (greetedUserUidRef.current !== user.uid) {
      greetedUserUidRef.current = user.uid;
      const first = getFirstName(user);
      setStage('perfil');
      setUploadUnlocked(false);
      setMessages((prev) => {
        const cleaned = prev.map((m) =>
          m.showAuthCard ? { ...m, showAuthCard: false } : m
        );
        return [
          ...cleaned,
          {
            id: `google-linked-${Date.now()}`,
            role: 'user',
            text: `Conta Google vinculada (${user.email || user.displayName || 'conectada'})`,
          },
          {
            id: `ask-profile-${Date.now()}`,
            role: 'assistant',
            text: `Perfeito${first ? `, ${first}` : ''}! Sua conta está vinculada. Agora me diga: como você quer chamar este espaço (ex.: "Família Silva", "Casa da Ana e João") e você quer controlar só Pessoa Física (PF) ou também empresa/MEI (PF + PJ)?`,
            quickReplies: [
              'Só Pessoa Física (PF)',
              'Pessoa Física + Empresa (PF e PJ)',
            ],
          },
        ];
      });
    }
  }, [user]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    requestAnimationFrame(() => {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth',
      });
    });
  }, [messages, sendingChat, analyzingFiles, generatingSummary]);

  const loadGoogleContacts = async (accessToken: string, uid: string) => {
    setLoadingContacts(true);
    setContactsError(null);
    try {
      const list = await fetchGoogleContactsSuggestions(accessToken, uid);
      setGoogleContacts(list);
      setContactsConnected(true);
    } catch (err) {
      if (err instanceof ContactsAuthError) {
        clearGoogleContactsAccessToken();
        setContactsConnected(false);
        setContactsError(
          'Permissão dos Contatos do Google expirada. Clique para reconectar.'
        );
      } else {
        setContactsError(
          'Não foi possível carregar os contatos do Google agora.'
        );
      }
    } finally {
      setLoadingContacts(false);
    }
  };

  // Automatically fetch Google Contacts when signed in and OAuth token is in memory
  useEffect(() => {
    if (!user) {
      setGoogleContacts([]);
      setLiveSearchContacts([]);
      setContactsConnected(false);
      setContactsError(null);
      return;
    }
    const token = getGoogleContactsAccessToken();
    if (token && googleContacts.length === 0 && !loadingContacts) {
      void loadGoogleContacts(token, user.uid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, stage, detectedHolders.length]);

  // Debounced live People API search when typing >= 2 chars so large contact lists are covered too
  useEffect(() => {
    const query = activeFamilyQuery.trim();
    const token = getGoogleContactsAccessToken();
    if (!user || !token || query.length < 2) {
      setLiveSearchContacts([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const remote = await searchGoogleContactsLive(token, query);
        if (!cancelled) {
          setLiveSearchContacts(remote);
        }
      } catch (err) {
        if (!cancelled && err instanceof ContactsAuthError) {
          clearGoogleContactsAccessToken();
          setContactsConnected(false);
        }
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeFamilyQuery, user]);

  const handleConnectGoogleContacts = async () => {
    if (!user || loadingContacts) return;
    setLoadingContacts(true);
    setContactsError(null);
    try {
      const token = await requestGoogleContactsAccess(user.email);
      if (!token) {
        setContactsError(
          'Não foi possível obter acesso aos Contatos do Google. Tente novamente.'
        );
        setLoadingContacts(false);
        return;
      }
      await loadGoogleContacts(token, user.uid);
    } catch {
      setContactsError(
        'A janela de permissão foi fechada antes de conectar os Contatos do Google.'
      );
      setLoadingContacts(false);
    }
  };

  const excludedContactEmails = useMemo(() => {
    const set = new Set<string>();
    if (user?.email) set.add(user.email.trim().toLowerCase());
    for (const m of familyMembers) {
      if (m.email) set.add(m.email.trim().toLowerCase());
    }
    return set;
  }, [user?.email, familyMembers]);

  const combinedGoogleContacts = useMemo(() => {
    if (liveSearchContacts.length === 0) return googleContacts;
    const byEmail = new Map<string, GoogleContactSuggestion>();
    for (const c of googleContacts) byEmail.set(c.email.toLowerCase(), c);
    for (const c of liveSearchContacts) {
      const key = c.email.toLowerCase();
      if (!byEmail.has(key)) byEmail.set(key, c);
    }
    return Array.from(byEmail.values());
  }, [googleContacts, liveSearchContacts]);

  const filteredFamilySuggestions = useMemo(
    () =>
      filterGoogleContactSuggestions(
        combinedGoogleContacts,
        activeFamilyQuery,
        excludedContactEmails,
        6
      ),
    [combinedGoogleContacts, activeFamilyQuery, excludedContactEmails]
  );

  const handlePickContactForFamilyForm = (contact: GoogleContactSuggestion) => {
    setMemberError(null);
    upsertFamilyMember({
      name: contact.name,
      relationship: memberRelationInput || 'Outro familiar',
      email: contact.email,
    });
    setMemberNameInput('');
    setMemberEmailInput('');
    setActiveFamilyQuery('');
  };

  const handleUpdateFamilyMemberRelationship = (
    id: string,
    relationship: string
  ) => {
    setFamilyMembers((prev) =>
      prev.map((m) => (m.id === id ? { ...m, relationship } : m))
    );
  };

  const handleContinueFromFamilyCard = () => {
    const pendingEmail = memberEmailInput.trim().toLowerCase();
    const pendingName =
      memberNameInput.trim() ||
      (pendingEmail ? pendingEmail.split('@')[0] : '');

    if (pendingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pendingEmail)) {
      setMemberError('Informe um e-mail Google válido ou limpe o campo.');
      return;
    }

    let nextMembers = familyMembers;
    if (pendingName || pendingEmail) {
      const ownerEmail = (user?.email || '').trim().toLowerCase();
      if (pendingEmail && pendingEmail === ownerEmail) {
        setMemberError('Seu próprio e-mail já tem acesso como criador do espaço.');
        return;
      }
      const alreadyExists = familyMembers.some(
        (m) =>
          (pendingEmail && m.email && m.email.toLowerCase() === pendingEmail) ||
          (pendingName &&
            normalizeNameKey(m.name) === normalizeNameKey(pendingName))
      );
      if (!alreadyExists && familyMembers.length < 9) {
        const addedMember: DraftFamilyMember = {
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: pendingName,
          relationship: memberRelationInput || 'Outro familiar',
          email: pendingEmail,
        };
        nextMembers = [...familyMembers, addedMember];
        setFamilyMembers(nextMembers);
      }
      setMemberNameInput('');
      setMemberEmailInput('');
      setActiveFamilyQuery('');
      setMemberError(null);
    }

    void handleGenerateAiSummary({ familyMembersOverride: nextMembers });
  };

  const selectedAccounts = useMemo(
    () => accounts.filter((a) => a.selected),
    [accounts]
  );
  const selectedRecurrings = useMemo(
    () => recurrings.filter((r) => r.selected),
    [recurrings]
  );
  const selectedInstallments = useMemo(
    () => installments.filter((i) => i.selected),
    [installments]
  );
  const unresolvedHolders = useMemo(
    () => detectedHolders.filter((h) => !h.resolved),
    [detectedHolders]
  );
  const totalConfirmedBalance = useMemo(
    () =>
      selectedAccounts
        .filter((a) => a.balanceConfirmed)
        .reduce((sum, a) => sum + a.balance, 0),
    [selectedAccounts]
  );
  const hasAnyConfirmedBalance = useMemo(
    () => selectedAccounts.some((a) => a.balanceConfirmed),
    [selectedAccounts]
  );

  const missingPjForProfile =
    profileType === 'PF_PJ' &&
    coveredEntities.includes('PF') &&
    !coveredEntities.includes('PJ');
  const missingPfForProfile =
    profileType === 'PF_PJ' &&
    coveredEntities.includes('PJ') &&
    !coveredEntities.includes('PF');

  const stepIndex = useMemo(() => {
    if (!user || stage === 'auth') return 1;
    if (stage === 'perfil') return 2;
    if (stage === 'extratos') return 3;
    if (stage === 'familia') return 4;
    return 5;
  }, [user, stage]);

  const pushAssistantMessage = (msg: Omit<ChatMessage, 'id' | 'role'>) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `asst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        ...msg,
      },
    ]);
  };

  const upsertFamilyMember = (incoming: {
    name: string;
    relationship?: string;
    email?: string;
  }) => {
    const ownerEmail = (user?.email || '').trim().toLowerCase();
    const cleanEmail = (incoming.email || '').trim().toLowerCase();
    const validEmail =
      cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) && cleanEmail !== ownerEmail
        ? cleanEmail
        : '';
    const cleanName =
      incoming.name.trim() || (validEmail ? validEmail.split('@')[0] : '');
    const cleanRel = (incoming.relationship || '').trim();
    if (!cleanName && !validEmail) return;

    const normName = normalizeNameKey(cleanName);
    setFamilyMembers((prev) => {
      // Update existing member if same email or matching name
      const idx = prev.findIndex(
        (m) =>
          (validEmail && m.email && m.email.toLowerCase() === validEmail) ||
          (normName && normalizeNameKey(m.name) === normName)
      );
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          name: cleanName || updated[idx].name,
          relationship: cleanRel || updated[idx].relationship,
          email: validEmail || updated[idx].email,
        };
        return updated;
      }
      if (prev.length >= 9) return prev;
      return [
        ...prev,
        {
          id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          relationship: cleanRel,
          email: validEmail,
        },
      ];
    });
  };

  const handleGenerateAiSummary = async (overrides?: {
    familyNameOverride?: string;
    profileTypeOverride?: WorkspaceProfileType;
    familyMembersOverride?: DraftFamilyMember[];
  }) => {
    if (!user || generatingSummary || buildingSystem) return;
    setErrorBanner(null);
    setGeneratingSummary(true);
    setStage('revisao');

    const resolvedFamilyName =
      (overrides?.familyNameOverride ?? familyName).trim() ||
      (getFirstName(user) ? `Família ${getFirstName(user)}` : 'Lobby Familiar');
    if (!familyName.trim()) {
      setFamilyName(resolvedFamilyName);
    }
    const resolvedProfileType = overrides?.profileTypeOverride ?? profileType;
    const resolvedMembers = overrides?.familyMembersOverride ?? familyMembers;

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Sessão expirada. Reconecte sua conta Google.');
      }

      const res = await fetch('/api/onboarding-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          familyName: resolvedFamilyName,
          profileType: resolvedProfileType,
          primaryUserName: user.displayName || getFirstName(user) || 'Você',
          accounts: selectedAccounts.map((a) => ({
            label: a.label,
            entity: a.entity,
            balance: a.balance,
            balanceConfirmed: a.balanceConfirmed,
          })),
          transactions: transactions.map((t) => ({
            tipo: t.tipo,
            cat: t.cat,
            val: t.val,
            ent: t.ent,
          })),
          recurrings: selectedRecurrings.map((r) => ({
            desc: r.desc,
            tipo: r.tipo,
            val: r.val,
            diaVencimento: r.diaVencimento,
          })),
          installments: selectedInstallments.map((i) => ({
            cartao: i.cartao,
            desc: i.desc,
            valor: i.valor,
          })),
          familyMembers: resolvedMembers.map((m) => ({
            name: m.name,
            relationship: m.relationship,
            email: m.email,
          })),
        }),
      });

      const parsedRes = await safeParseApiResponse<{
        metrics: AiSummaryMetrics;
        summary: AiSummaryNarrative;
      }>(res, 'Não foi possível gerar o resumo da IA agora.');
      if (!parsedRes.ok || !parsedRes.data) {
        throw new Error(
          parsedRes.errorMessage || 'Não foi possível gerar o resumo da IA agora.'
        );
      }
      const data = parsedRes.data;

      setAiSummaryGenerated(true);
      pushAssistantMessage({
        text: data.summary?.narrative || `Preparei o resumo inicial de ${resolvedFamilyName}:`,
        aiSummary: {
          metrics: data.metrics,
          summary: data.summary,
        },
      });
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar o resumo financeiro com a IA.'
      );
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (
      !text ||
      !user ||
      sendingChat ||
      analyzingFiles ||
      generatingSummary ||
      buildingSystem
    ) {
      return;
    }

    setErrorBanner(null);
    if (!overrideText) setChatInput('');

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      text,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setSendingChat(true);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Sessão expirada. Reconecte sua conta Google.');
      }

      const res = await fetch('/api/onboarding-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: text,
          history: nextHistory
            .slice(-14)
            .map((m) => ({ role: m.role, text: m.text })),
          state: {
            stage: stage === 'auth' ? 'perfil' : stage,
            familyName,
            profileType: profileTypeChosen ? profileType : '',
            banksMentioned,
            accountsCount: selectedAccounts.length,
            transactionsCount: transactions.length,
            recurringsCount: selectedRecurrings.length,
            coveredEntities,
            pendingHolders: unresolvedHolders.map((h) => h.name),
            familyMembers: familyMembers.map((m) => ({
              name: m.name,
              relationship: m.relationship,
              email: m.email,
            })),
            familyMembersCount: familyMembers.length,
            userName: user.displayName || getFirstName(user),
          },
        }),
      });

      const parsedRes = await safeParseApiResponse<Record<string, any>>(
        res,
        'Não foi possível falar com o assistente.'
      );
      if (!parsedRes.ok || !parsedRes.data) {
        throw new Error(
          parsedRes.errorMessage || 'Não foi possível falar com o assistente.'
        );
      }
      const data = parsedRes.data;

      // Apply extracted profile details
      const extProfile = data.extractedProfile || {};
      let nextFamilyName = familyName;
      let nextProfileType = profileType;

      if (typeof extProfile.familyName === 'string' && extProfile.familyName.trim()) {
        nextFamilyName = extProfile.familyName.trim();
        setFamilyName(nextFamilyName);
      }
      if (extProfile.profileType === 'PF' || extProfile.profileType === 'PF_PJ') {
        nextProfileType = extProfile.profileType;
        setProfileType(nextProfileType);
        setProfileTypeChosen(true);
      }
      if (Array.isArray(extProfile.banksMentioned) && extProfile.banksMentioned.length > 0) {
        setBanksMentioned((prev) => {
          const merged = new Set([...prev, ...extProfile.banksMentioned]);
          return Array.from(merged).slice(0, 12);
        });
      }

      // Apply any family members (with relationship & optional email) extracted from chat
      const updatedMembersSnapshot = [...familyMembers];
      if (Array.isArray(data.extractedMembers) && data.extractedMembers.length > 0) {
        for (const raw of data.extractedMembers) {
          const name = String(raw.name || '').trim();
          const relationship = String(raw.relationship || '').trim();
          const email = String(raw.email || '').trim().toLowerCase();
          upsertFamilyMember({ name, relationship, email });
          if (name || email) {
            updatedMembersSnapshot.push({
              id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: name || email.split('@')[0],
              relationship,
              email,
            });
          }
        }
      }

      // Mark any clarified statement holders as resolved
      if (
        Array.isArray(data.resolvedHolderNames) &&
        data.resolvedHolderNames.length > 0
      ) {
        const resolvedNorms = data.resolvedHolderNames
          .map((n: unknown) => normalizeNameKey(String(n || '')))
          .filter(Boolean);
        setDetectedHolders((prev) =>
          prev.map((h) => {
            const hNorm = normalizeNameKey(h.name);
            const matched = resolvedNorms.some(
              (r: string) => hNorm.includes(r) || r.includes(hNorm)
            );
            return matched ? { ...h, resolved: true } : h;
          })
        );
      }

      const nextStage: OnboardingStage =
        data.nextStage === 'extratos' ||
        data.nextStage === 'familia' ||
        data.nextStage === 'revisao' ||
        data.nextStage === 'perfil'
          ? data.nextStage
          : stage;
      setStage(nextStage);

      const shouldShowUpload = Boolean(data.requestStatementUpload);
      if (shouldShowUpload) {
        setUploadUnlocked(true);
      }

      const shouldTriggerSummary = Boolean(data.triggerSummary) || nextStage === 'revisao';

      pushAssistantMessage({
        text: data.reply,
        quickReplies:
          !shouldTriggerSummary && Array.isArray(data.suggestedQuickReplies)
            ? data.suggestedQuickReplies
            : undefined,
        showUploadCard: shouldShowUpload,
        uploadHint:
          nextProfileType === 'PF_PJ' &&
          coveredEntities.includes('PF') &&
          !coveredEntities.includes('PJ')
            ? 'Envie agora o extrato PJ (ou outro extrato PF/fatura se quiser)'
            : undefined,
        showFamilyCard: nextStage === 'familia' && !shouldTriggerSummary,
      });

      if (shouldTriggerSummary) {
        setSendingChat(false);
        await handleGenerateAiSummary({
          familyNameOverride: nextFamilyName,
          profileTypeOverride: nextProfileType,
          familyMembersOverride: updatedMembersSnapshot,
        });
        return;
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Erro ao conversar com o assistente.'
      );
    } finally {
      setSendingChat(false);
    }
  };

  const handleFilesSelected = async (
    fileList: FileList | File[],
    isRetry = false
  ) => {
    const picked = Array.from(fileList).slice(0, 6);
    if (picked.length === 0 || !user || analyzingFiles || buildingSystem) return;

    const MAX_SINGLE_BYTES = 10 * 1024 * 1024;
    const MAX_BATCH_BYTES = 16 * 1024 * 1024;
    const oversized = picked.find((f) => f.size > MAX_SINGLE_BYTES);
    if (oversized) {
      setLastFailedFiles(null);
      setErrorBanner(
        `O arquivo "${oversized.name}" ultrapassa o limite de 10 MB. Tente exportar um período menor ou um PDF/CSV mais leve.`
      );
      return;
    }
    const totalRawBytes = picked.reduce((acc, f) => acc + f.size, 0);
    if (totalRawBytes > MAX_BATCH_BYTES) {
      setLastFailedFiles(null);
      setErrorBanner(
        'O conjunto de arquivos ficou grande demais para enviar de uma só vez (máximo 16 MB por envio). Envie 1 ou 2 extratos por vez.'
      );
      return;
    }

    setErrorBanner(null);
    setLastFailedFiles(null);
    setAnalyzingFiles(true);
    setUploadUnlocked(true);

    const names = picked.map((f) => f.name);
    if (!isRetry) {
      setMessages((prev) => [
        ...prev,
        {
          id: `usr-files-${Date.now()}`,
          role: 'user',
          text:
            picked.length === 1
              ? `Enviei o extrato: ${names[0]}`
              : `Enviei ${picked.length} extratos para análise`,
          attachments: names,
        },
      ]);
    }

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Sessão expirada. Reconecte sua conta Google.');
      }

      const encodedFiles = await Promise.all(
        picked.map(async (f) => ({
          fileName: f.name,
          mimeType: f.type || '',
          fileBase64: await fileToBase64(f),
        }))
      );

      const res = await fetch('/api/onboarding-analyze-statements', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          files: encodedFiles,
          profile: {
            familyName: familyName || `Família ${getFirstName(user)}`,
            profileType,
          },
          primaryUserName: user.displayName || getFirstName(user) || '',
          alreadyCoveredEntities: coveredEntities,
          knownFamilyNames: familyMembers.map((m) => m.name),
          existingTransactions: transactions.slice(-100).map((t) => ({
            data: t.data,
            desc: t.desc,
            val: t.val,
            tipo: t.tipo,
          })),
          existingRecurrings: recurrings.map((r) => r.desc),
        }),
      });

      const parsedRes = await safeParseApiResponse<Record<string, any>>(
        res,
        'Não foi possível analisar os extratos.'
      );
      if (!parsedRes.ok || !parsedRes.data) {
        throw new Error(
          parsedRes.errorMessage || 'Não foi possível analisar os extratos.'
        );
      }
      const data = parsedRes.data;

      const newAccounts: DraftAccount[] = Array.isArray(data.accounts)
        ? data.accounts
        : [];
      const newTxs: DraftTransaction[] = Array.isArray(data.transactions)
        ? data.transactions
        : [];
      const newRecs: DraftRecurring[] = Array.isArray(data.detectedRecurrings)
        ? data.detectedRecurrings
        : [];
      const newInsts: DraftInstallment[] = Array.isArray(data.detectedInstallments)
        ? data.detectedInstallments
        : [];

      const batchCovered: Array<'PF' | 'PJ'> = Array.isArray(data.coveredEntities)
        ? data.coveredEntities.filter(
            (e: unknown): e is 'PF' | 'PJ' => e === 'PF' || e === 'PJ'
          )
        : [];

      if (batchCovered.length > 0) {
        setCoveredEntities((prev) =>
          Array.from(new Set([...prev, ...batchCovered]))
        );
      }

      // Track any newly detected different account holders (other people)
      const newDifferentHolders: DetectedHolder[] = [];
      if (Array.isArray(data.detectedHolders)) {
        const existingNorms = new Set([
          ...detectedHolders.map((h) => normalizeNameKey(h.name)),
          ...familyMembers.map((m) => normalizeNameKey(m.name)),
        ]);
        for (let i = 0; i < data.detectedHolders.length; i++) {
          const raw = data.detectedHolders[i];
          if (!raw?.isDifferentFromUser || !raw?.name) continue;
          const norm = normalizeNameKey(String(raw.name));
          if (!norm || existingNorms.has(norm)) continue;
          existingNorms.add(norm);
          newDifferentHolders.push({
            id: `holder-${Date.now()}-${i}`,
            name: String(raw.name).trim(),
            entity: raw.entity === 'PJ' ? 'PJ' : 'PF',
            sourceFile: String(raw.sourceFile || names[0] || ''),
            resolved: false,
          });
        }
      }
      if (newDifferentHolders.length > 0) {
        setDetectedHolders((prev) => [...prev, ...newDifferentHolders]);
      }

      // Merge accounts avoiding duplicates by normalized label
      const addedAccIds: string[] = [];
      setAccounts((prev) => {
        const byLabel = new Map(
          prev.map((a) => [a.label.trim().toLowerCase(), a])
        );
        for (const acc of newAccounts) {
          const key = acc.label.trim().toLowerCase();
          const existing = byLabel.get(key);
          if (existing) {
            if (acc.balanceConfirmed && !existing.balanceConfirmed) {
              byLabel.set(key, {
                ...existing,
                balance: acc.balance,
                balanceConfirmed: true,
                detail: acc.detail || existing.detail,
              });
            }
          } else {
            byLabel.set(key, acc);
            addedAccIds.push(acc.tempId);
          }
        }
        return Array.from(byLabel.values());
      });

      setTransactions((prev) => [...prev, ...newTxs]);
      setRecurrings((prev) => [...prev, ...newRecs]);
      setInstallments((prev) => [...prev, ...newInsts]);
      setUploadedFileNames((prev) => Array.from(new Set([...prev, ...names])));
      setStage('extratos');

      pushAssistantMessage({
        text: data.reply,
        quickReplies: Array.isArray(data.suggestedQuickReplies)
          ? data.suggestedQuickReplies
          : undefined,
        holderIdsToClarify:
          newDifferentHolders.length > 0
            ? newDifferentHolders.map((h) => h.id)
            : undefined,
        analysisBatch: {
          fileNames: names,
          accountsCount: newAccounts.length,
          transactionsCount: newTxs.length,
          recurringsCount: newRecs.length,
          installmentsCount: newInsts.length,
          recurringIds: newRecs.map((r) => r.tempId),
          accountIds:
            addedAccIds.length > 0
              ? addedAccIds
              : newAccounts.map((a) => a.tempId),
          installmentIds: newInsts.map((i) => i.tempId),
          coveredEntities: batchCovered,
        },
      });
    } catch (err) {
      setLastFailedFiles(picked);
      setErrorBanner(
        err instanceof Error ? err.message : 'Erro ao analisar os arquivos.'
      );
    } finally {
      setAnalyzingFiles(false);
    }
  };

  const handleConfirmHolderAsFamily = (
    holder: DetectedHolder,
    relationship: string,
    email: string
  ) => {
    const cleanEmail = email.trim().toLowerCase();
    upsertFamilyMember({
      name: holder.name,
      relationship,
      email: cleanEmail,
    });
    setDetectedHolders((prev) =>
      prev.map((h) => (h.id === holder.id ? { ...h, resolved: true } : h))
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `usr-holder-${Date.now()}`,
        role: 'user',
        text: cleanEmail
          ? `Sim, ${holder.name} é da família (${relationship}) — e-mail Google: ${cleanEmail}`
          : `Sim, ${holder.name} é da família (${relationship}), sem e-mail de acesso por enquanto.`,
      },
      {
        id: `asst-holder-${Date.now()}`,
        role: 'assistant',
        text: cleanEmail
          ? `Anotado! Adicionei ${holder.name} (${relationship}) com acesso compartilhado em ${cleanEmail}.`
          : `Anotado! Registrei ${holder.name} (${relationship}) na estrutura da família. Se quiser dar acesso depois com o e-mail Google, é só informar na etapa de família.`,
      },
    ]);
  };

  const handleDismissHolderNotFamily = (holder: DetectedHolder) => {
    setDetectedHolders((prev) =>
      prev.map((h) => (h.id === holder.id ? { ...h, resolved: true } : h))
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `usr-holder-no-${Date.now()}`,
        role: 'user',
        text: `${holder.name} não faz parte da família.`,
      },
      {
        id: `asst-holder-no-${Date.now()}`,
        role: 'assistant',
        text: `Combinado! Não vou incluir ${holder.name} como membro da família.`,
      },
    ]);
  };

  const handleRequestMoreStatementsInChat = (hint?: string) => {
    setStage('extratos');
    setUploadUnlocked(true);
    pushAssistantMessage({
      text:
        hint ||
        'Claro! Pode enviar o próximo extrato, fatura ou comprovante aqui embaixo que eu analiso e cruzo com o que já lemos.',
      showUploadCard: true,
      uploadHint: hint,
    });
  };

  const handleGoToFamilyStage = () => {
    setStage('familia');
    const existingNote =
      familyMembers.length > 0
        ? `Já registrei ${familyMembers
            .map((m) => (m.relationship ? `${m.name} (${m.relationship})` : m.name))
            .join(', ')}. Quer adicionar o e-mail Google de alguém ou incluir mais algum familiar?`
        : 'Agora me diga: mais alguém da sua família faz parte desse controle ou vai acessar o Lobby Familiar com você? Você pode informar nome, parentesco (marido, esposa, filho, filha...) e o e-mail Google da pessoa abaixo, ou seguir só com você por enquanto.';
    pushAssistantMessage({
      text: existingNote,
      showFamilyCard: true,
    });
  };

  const handleAddFamilyMember = (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(null);
    const email = memberEmailInput.trim().toLowerCase();
    const name = memberNameInput.trim() || (email ? email.split('@')[0] : '');
    const relationship = memberRelationInput.trim();
    if (!name && !email) {
      setMemberError('Informe pelo menos o nome do familiar.');
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMemberError('Informe um e-mail Google válido ou deixe em branco.');
      return;
    }
    if (email && user?.email && email === user.email.trim().toLowerCase()) {
      setMemberError('Seu próprio e-mail já tem acesso como criador do espaço.');
      return;
    }
    if (email && familyMembers.some((m) => m.email && m.email === email)) {
      setMemberError('Este e-mail já foi adicionado.');
      return;
    }
    if (familyMembers.length >= 9) {
      setMemberError('Limite de até 9 familiares atingido.');
      return;
    }
    upsertFamilyMember({ name, relationship, email });
    setMemberNameInput('');
    setMemberEmailInput('');
  };

  const handleRemoveFamilyMember = (id: string) => {
    setFamilyMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const toggleRecurring = (tempId: string) => {
    setRecurrings((prev) =>
      prev.map((r) => (r.tempId === tempId ? { ...r, selected: !r.selected } : r))
    );
  };

  const toggleAccount = (tempId: string) => {
    setAccounts((prev) =>
      prev.map((a) => (a.tempId === tempId ? { ...a, selected: !a.selected } : a))
    );
  };

  const toggleInstallment = (tempId: string) => {
    setInstallments((prev) =>
      prev.map((i) => (i.tempId === tempId ? { ...i, selected: !i.selected } : i))
    );
  };

  const handleFinishBuild = async (emptyStart = false) => {
    if (!user || buildingSystem) return;
    setErrorBanner(null);
    setBuildingSystem(true);
    try {
      const finalFamilyName =
        familyName.trim() ||
        (getFirstName(user) ? `Família ${getFirstName(user)}` : 'Lobby Familiar');

      // Only family members with a valid Google email become shared login invites
      const membersWithEmail = familyMembers
        .filter((m) => Boolean(m.email && m.email.includes('@')))
        .map((m) => ({
          name: m.relationship ? `${m.name} (${m.relationship})` : m.name,
          email: m.email,
        }));

      const payload: CompleteOnboardingPayload = emptyStart
        ? {
            familyName: finalFamilyName,
            profileType,
            accounts: [],
            transactions: [],
            recurrings: [],
            installments: [],
            familyMembers: membersWithEmail,
          }
        : {
            familyName: finalFamilyName,
            profileType,
            accounts: selectedAccounts.map((a) => ({
              label: a.label,
              institution: a.institution,
              entity: a.entity,
              category: a.category,
              balance: a.balance,
              detail: a.detail,
            })),
            transactions: transactions.map((t) => ({
              data: t.data,
              comp: t.comp,
              desc: t.desc,
              tipo: t.tipo,
              cat: t.cat,
              val: t.val,
              ent: t.ent,
              via: t.via,
              status: 'Confirmado',
              obs: t.obs,
            })),
            recurrings: selectedRecurrings.map((r) => ({
              desc: r.desc,
              tipo: r.tipo,
              cat: r.cat,
              val: r.val,
              diaVencimento: r.diaVencimento,
              ent: r.ent,
              via: r.via,
              obs: r.patternReason,
            })),
            installments: selectedInstallments.map((i) => ({
              cartao: i.cartao,
              desc: i.desc,
              atual: i.atual,
              total: i.total,
              valor: i.valor,
              fim: i.fim,
            })),
            familyMembers: membersWithEmail,
          };

      await onCompleteOnboarding(payload);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Erro ao montar o sistema. Tente novamente.'
      );
      setBuildingSystem(false);
    }
  };

  const handleLocalAndCloudReset = async () => {
    if (resettingTest) return;
    setResettingTest(true);
    setErrorBanner(null);
    setLastFailedFiles(null);
    try {
      if (user) {
        await onResetAllForTesting();
      }
      setFamilyName('');
      setProfileType('PF');
      setProfileTypeChosen(false);
      setBanksMentioned([]);
      setAccounts([]);
      setTransactions([]);
      setRecurrings([]);
      setInstallments([]);
      setFamilyMembers([]);
      setDetectedHolders([]);
      setHolderDrafts({});
      setCoveredEntities([]);
      setUploadedFileNames([]);
      setUploadUnlocked(false);
      setAiSummaryGenerated(false);
      setChatInput('');
      setMemberNameInput('');
      setMemberRelationInput('Esposa');
      setMemberEmailInput('');
      setMemberError(null);
      if (user) {
        const first = getFirstName(user);
        setStage('perfil');
        setMessages([
          {
            id: `reset-welcome-${Date.now()}`,
            role: 'assistant',
            text: `Tudo limpo${first ? `, ${first}` : ''}! Começando do zero novamente. Como você quer chamar o espaço da sua família e vai controlar apenas Pessoa Física (PF) ou também empresa/MEI (PF + PJ)?`,
            quickReplies: [
              'Só Pessoa Física (PF)',
              'Pessoa Física + Empresa (PF e PJ)',
            ],
          },
        ]);
      } else {
        setStage('auth');
        setMessages([
          {
            id: `reset-guest-1-${Date.now()}`,
            role: 'assistant',
            text: 'Olá! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua casa do zero com base na sua rotina e nos extratos que conversarmos.',
          },
          {
            id: `reset-guest-2-${Date.now()}`,
            role: 'assistant',
            text: 'Para começar, vincule sua conta Google abaixo:',
            showAuthCard: true,
          },
        ]);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Erro ao limpar os dados.'
      );
    } finally {
      setResettingTest(false);
    }
  };

  const stepLabels = [
    { idx: 1, label: 'Google' },
    { idx: 2, label: 'Perfil' },
    { idx: 3, label: 'Extratos' },
    { idx: 4, label: 'Família' },
    { idx: 5, label: 'Resumo da IA' },
  ];

  const isBusy =
    sendingChat || analyzingFiles || generatingSummary || buildingSystem;

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 shrink-0 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/lobby-familiar-icon.png"
            alt="Lobby Familiar"
            className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              Lobby Familiar
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              Configuração inicial assistida por IA
            </p>
          </div>
        </div>

        {/* Clean inline step indicator */}
        <nav
          aria-label="Etapas de configuração"
          className="hidden md:flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500"
        >
          {stepLabels.map((s, i) => {
            const done = stepIndex > s.idx;
            const active = stepIndex === s.idx;
            return (
              <React.Fragment key={s.idx}>
                {i > 0 && (
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                )}
                <span
                  className={`inline-flex items-center gap-1 whitespace-nowrap ${
                    active
                      ? 'font-bold text-indigo-600 dark:text-indigo-400'
                      : done
                        ? 'font-medium text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {done && <Check className="w-3 h-3" />}
                  {s.idx}. {s.label}
                </span>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={resettingTest || buildingSystem}
            onClick={handleLocalAndCloudReset}
            title="Limpa toda a conversa e a base para testar o início novamente"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-900/60 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            {resettingTest ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5" />
            )}
            <span>Limpar tudo</span>
          </button>

          <ThemeToggle
            preference={themePreference}
            isDark={isDark}
            onChangePreference={onChangeThemePreference}
            variant="compact"
          />

          {user && (
            <button
              type="button"
              onClick={onLogout}
              title="Sair da conta Google"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Sair da conta Google"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:overflow-hidden">
        {/* Chat Column */}
        <section
          className={`lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border transition-colors overflow-hidden h-[calc(100dvh-5.5rem)] lg:h-full min-h-0 ${
            isDraggingFiles && uploadUnlocked
              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
          onDragOver={(e) => {
            if (!user || !uploadUnlocked || isBusy) return;
            e.preventDefault();
            setIsDraggingFiles(true);
          }}
          onDragLeave={() => setIsDraggingFiles(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            if (!user || !uploadUnlocked || isBusy) return;
            if (e.dataTransfer.files?.length) {
              handleFilesSelected(e.dataTransfer.files);
            }
          }}
        >
          {/* Chat Header — clean, no premature upload CTA */}
          <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Assistente do Lobby Familiar
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Vamos conversar passo a passo até montar e revisar seu sistema financeiro
                </p>
              </div>
            </div>
          </div>

          {/* Messages Stream */}
          <div
            ref={messagesContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5 space-y-5"
          >
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-3.5 h-3.5" />
                    </div>
                  )}

                  <div
                    className={`max-w-[94%] sm:max-w-[88%] space-y-3 ${
                      isUser ? 'items-end flex flex-col' : 'w-full'
                    }`}
                  >
                    <div
                      className={`px-4 py-3 rounded-2xl text-sm leading-relaxed ${
                        isUser
                          ? 'bg-indigo-600 text-white rounded-tr-sm'
                          : 'bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/70 rounded-tl-sm'
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>

                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-indigo-500/40 flex flex-wrap gap-2 text-xs text-indigo-100">
                          {msg.attachments.map((name) => (
                            <span
                              key={name}
                              className="inline-flex items-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate max-w-[200px]">{name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Inline Google Sign-In Card */}
                    {msg.showAuthCard && !user && (
                      <div className="w-full max-w-md p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                          <Landmark className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>Vincular conta Google</span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          Seus dados ficam isolados em uma base própria vinculada à
                          sua conta. Se alguém da família já convidou seu e-mail,
                          você entra direto no espaço compartilhado.
                        </p>
                        <GoogleSignInButton
                          onClick={onSignIn}
                          disabled={authLoading}
                          label={
                            authLoading
                              ? 'Conectando...'
                              : 'Vincular conta Google'
                          }
                        />
                        {authError && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            {authError}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Inline Statement Upload Card — shown ONLY when the AI asks for statements */}
                    {msg.showUploadCard && user && (
                      <div className="w-full p-4 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-indigo-300 dark:border-indigo-700/80 space-y-3">
                        <div className="flex items-start gap-2.5">
                          <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                            <FileSpreadsheet className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {msg.uploadHint ||
                                'Envie extratos bancários, faturas ou comprovantes'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Aceita PDF, CSV, TXT ou print/foto (até 6 arquivos por
                              vez). Você também pode arrastar e soltar os arquivos aqui
                              no chat.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            {missingPjForProfile
                              ? 'Enviar extrato PJ ou outro arquivo'
                              : missingPfForProfile
                                ? 'Enviar extrato PF ou outro arquivo'
                                : 'Selecionar extratos'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={handleGoToFamilyStage}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            {uploadedFileNames.length > 0
                              ? 'Já enviei todos, seguir para família'
                              : 'Não tenho extratos agora'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Clarification Card for Different Account Holders Found in Statements */}
                    {msg.holderIdsToClarify && msg.holderIdsToClarify.length > 0 && (
                      <div className="space-y-2.5">
                        {detectedHolders
                          .filter(
                            (h) =>
                              msg.holderIdsToClarify!.includes(h.id) && !h.resolved
                          )
                          .map((holder) => {
                            const draft = holderDrafts[holder.id] || {
                              relationship: '',
                              email: '',
                            };
                            return (
                              <div
                                key={holder.id}
                                className="w-full p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 space-y-3"
                              >
                                <div className="flex items-start gap-2.5">
                                  <UserCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                      Extrato em nome de {holder.name}
                                    </p>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                      Encontrado em {holder.sourceFile}. Essa pessoa faz
                                      parte da família? Escolha o parentesco abaixo ou
                                      responda no chat:
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap gap-1.5">
                                  {RELATIONSHIP_OPTIONS.map((rel) => {
                                    const active = draft.relationship === rel;
                                    return (
                                      <button
                                        key={rel}
                                        type="button"
                                        onClick={() =>
                                          setHolderDrafts((prev) => ({
                                            ...prev,
                                            [holder.id]: {
                                              relationship: rel,
                                              email: prev[holder.id]?.email || '',
                                            },
                                          }))
                                        }
                                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                          active
                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                                        }`}
                                      >
                                        {rel}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => handleDismissHolderNotFamily(holder)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                                  >
                                    Não é da família
                                  </button>
                                </div>

                                {draft.relationship && (
                                  <div className="pt-2 border-t border-amber-200/70 dark:border-amber-800/50 space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                                        Quer liberar acesso compartilhado para{' '}
                                        <span className="font-semibold">{holder.name}</span>{' '}
                                        ({draft.relationship})? O e-mail Google é opcional:
                                      </p>
                                      {!contactsConnected && (
                                        <button
                                          type="button"
                                          disabled={loadingContacts}
                                          onClick={handleConnectGoogleContacts}
                                          className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap"
                                        >
                                          {loadingContacts
                                            ? 'Carregando contatos...'
                                            : 'Sugerir do Google'}
                                        </button>
                                      )}
                                    </div>
                                    <div className="flex flex-col sm:flex-row gap-2">
                                      <input
                                        type="email"
                                        value={draft.email}
                                        onChange={(e) =>
                                          setHolderDrafts((prev) => ({
                                            ...prev,
                                            [holder.id]: {
                                              ...draft,
                                              email: e.target.value,
                                            },
                                          }))
                                        }
                                        placeholder="E-mail Google (opcional)"
                                        className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                      />
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleConfirmHolderAsFamily(
                                            holder,
                                            draft.relationship,
                                            draft.email
                                          )
                                        }
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        Confirmar {draft.relationship}
                                      </button>
                                    </div>
                                    {contactsConnected &&
                                      (() => {
                                        const holderSuggestions =
                                          filterGoogleContactSuggestions(
                                            combinedGoogleContacts,
                                            draft.email.trim() || holder.name,
                                            excludedContactEmails,
                                            4
                                          );
                                        if (holderSuggestions.length === 0) return null;
                                        return (
                                          <div className="rounded-lg border border-amber-200/80 dark:border-amber-800/60 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                                            {holderSuggestions.map((contact) => (
                                              <button
                                                key={contact.id}
                                                type="button"
                                                onClick={() =>
                                                  setHolderDrafts((prev) => ({
                                                    ...prev,
                                                    [holder.id]: {
                                                      ...draft,
                                                      email: contact.email,
                                                    },
                                                  }))
                                                }
                                                className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 transition-colors"
                                              >
                                                {contact.photoUrl ? (
                                                  <img
                                                    src={contact.photoUrl}
                                                    alt=""
                                                    referrerPolicy="no-referrer"
                                                    className="w-6 h-6 rounded-full object-cover shrink-0"
                                                  />
                                                ) : (
                                                  <span className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold flex items-center justify-center shrink-0">
                                                    {contact.name.charAt(0).toUpperCase()}
                                                  </span>
                                                )}
                                                <div className="min-w-0 flex-1">
                                                  <p className="text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                    {contact.name}
                                                  </p>
                                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                                    {contact.email}
                                                  </p>
                                                </div>
                                              </button>
                                            ))}
                                          </div>
                                        );
                                      })()}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {/* Inline Statement Analysis & Recurring Pattern Review Card */}
                    {msg.analysisBatch && (
                      <div className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden">
                        {/* Summary Strip */}
                        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            Leitura concluída
                            {msg.analysisBatch.coveredEntities.length > 0
                              ? ` · ${msg.analysisBatch.coveredEntities.join(' + ')}`
                              : ''}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {msg.analysisBatch.accountsCount} conta(s) ·{' '}
                            {msg.analysisBatch.transactionsCount} lançamento(s) ·{' '}
                            {msg.analysisBatch.recurringsCount} recorrência(s)
                            {msg.analysisBatch.installmentsCount > 0
                              ? ` · ${msg.analysisBatch.installmentsCount} parcelamento(s)`
                              : ''}
                          </span>
                        </div>

                        <div className="p-4 space-y-4">
                          {/* Detected Recurrings (Interactive checkboxes) */}
                          {msg.analysisBatch.recurringIds.length > 0 && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                  <Repeat className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                  Padrões de gastos recorrentes detectados
                                </p>
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Marque o que deseja cadastrar como fixo
                                </span>
                              </div>
                              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
                                {recurrings
                                  .filter((r) =>
                                    msg.analysisBatch!.recurringIds.includes(r.tempId)
                                  )
                                  .map((rec) => (
                                    <label
                                      key={rec.tempId}
                                      className="flex items-start gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={rec.selected}
                                        onChange={() => toggleRecurring(rec.tempId)}
                                        className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-baseline justify-between gap-2">
                                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                            {rec.desc}
                                          </span>
                                          <span
                                            className={`text-xs font-bold tabular-nums shrink-0 ${
                                              rec.tipo === 'Receita'
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-slate-900 dark:text-slate-100'
                                            }`}
                                          >
                                            {rec.tipo === 'Receita' ? '+' : ''}
                                            {fmtBRL(rec.val, { forceVisible: true })}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                          {rec.cat} · {rec.diaVencimento} · {rec.via} ·{' '}
                                          {rec.ent}
                                        </p>
                                        <p className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                                          {rec.patternReason}
                                        </p>
                                      </div>
                                    </label>
                                  ))}
                              </div>
                            </div>
                          )}

                          {/* Detected Accounts */}
                          {msg.analysisBatch.accountIds.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <Landmark className="w-3.5 h-3.5 text-slate-500" />
                                Contas identificadas
                              </p>
                              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
                                {accounts
                                  .filter((a) =>
                                    msg.analysisBatch!.accountIds.includes(a.tempId)
                                  )
                                  .map((acc) => (
                                    <label
                                      key={acc.tempId}
                                      className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={acc.selected}
                                        onChange={() => toggleAccount(acc.tempId)}
                                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-baseline justify-between gap-2">
                                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                            {acc.label}
                                          </span>
                                          <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                                            {acc.balanceConfirmed
                                              ? fmtBRL(acc.balance, { forceVisible: true })
                                              : 'Saldo a confirmar'}
                                          </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                          {acc.entity} · {acc.category}
                                          {acc.detail ? ` · ${acc.detail}` : ''}
                                        </p>
                                      </div>
                                    </label>
                                  ))}
                              </div>
                            </div>
                          )}

                          {/* Detected Installments */}
                          {msg.analysisBatch.installmentIds.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                                Parcelamentos encontrados
                              </p>
                              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-xl overflow-hidden">
                                {installments
                                  .filter((i) =>
                                    msg.analysisBatch!.installmentIds.includes(i.tempId)
                                  )
                                  .map((inst) => (
                                    <label
                                      key={inst.tempId}
                                      className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={inst.selected}
                                        onChange={() => toggleInstallment(inst.tempId)}
                                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      <div className="flex-1 min-w-0 flex items-baseline justify-between gap-2">
                                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                          {inst.desc}{' '}
                                          <span className="text-slate-400">
                                            ({inst.atual}/{inst.total} · {inst.cartao})
                                          </span>
                                        </span>
                                        <span className="text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200 shrink-0">
                                          {fmtBRL(inst.valor, { forceVisible: true })}/mês
                                        </span>
                                      </div>
                                    </label>
                                  ))}
                              </div>
                            </div>
                          )}

                          {/* Contextual Action Footer */}
                          <div className="pt-1 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => fileInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 bg-indigo-50/60 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {missingPjForProfile
                                ? 'Enviar extrato PJ'
                                : missingPfForProfile
                                  ? 'Enviar extrato PF'
                                  : 'Enviar outro extrato'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={handleGoToFamilyStage}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              Continuar para família
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Inline Family Members Card */}
                    {msg.showFamilyCard && user && (
                      <div className="w-full p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                            <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                            <span>Quem faz parte da família e acessos Google</span>
                          </div>
                          {!contactsConnected ? (
                            <button
                              type="button"
                              disabled={loadingContacts}
                              onClick={handleConnectGoogleContacts}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-950 border border-indigo-200/80 dark:border-indigo-800/70 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              {loadingContacts ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Search className="w-3 h-3" />
                              )}
                              <span>Ativar sugestões do Google</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-1">
                              <Check className="w-3 h-3" />
                              Contatos do Google ativos
                            </span>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => {
                            handleAddFamilyMember(e);
                            setActiveFamilyQuery('');
                          }}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                        >
                          <input
                            type="text"
                            value={memberNameInput}
                            onChange={(e) => {
                              setMemberNameInput(e.target.value);
                              setActiveFamilyQuery(e.target.value);
                            }}
                            onFocus={() => {
                              if (memberNameInput.trim()) {
                                setActiveFamilyQuery(memberNameInput);
                              }
                            }}
                            placeholder="Nome (ex.: Maria)"
                            className="sm:col-span-3 px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <select
                            value={memberRelationInput}
                            onChange={(e) => setMemberRelationInput(e.target.value)}
                            aria-label="Parentesco"
                            className="sm:col-span-3 px-2.5 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            {RELATIONSHIP_OPTIONS.map((rel) => (
                              <option key={rel} value={rel}>
                                {rel}
                              </option>
                            ))}
                          </select>
                          <input
                            type="email"
                            value={memberEmailInput}
                            onChange={(e) => {
                              setMemberEmailInput(e.target.value);
                              setActiveFamilyQuery(e.target.value);
                            }}
                            onFocus={() => {
                              if (memberEmailInput.trim()) {
                                setActiveFamilyQuery(memberEmailInput);
                              }
                            }}
                            placeholder="E-mail Google (opcional)"
                            className="sm:col-span-4 px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            type="submit"
                            className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Incluir
                          </button>
                        </form>

                        {contactsError && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400">
                            {contactsError}
                          </p>
                        )}

                        {/* Live Filtered Google Contacts Suggestions */}
                        {contactsConnected && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-medium">
                                {activeFamilyQuery.trim()
                                  ? `Sugestões do seu Google para "${activeFamilyQuery.trim()}"`
                                  : 'Sugestões dos seus Contatos do Google'}
                              </span>
                              {loadingContacts && (
                                <Loader2 className="w-3 h-3 animate-spin text-indigo-500" />
                              )}
                            </div>

                            {filteredFamilySuggestions.length > 0 ? (
                              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-lg overflow-hidden bg-slate-50/50 dark:bg-slate-800/30">
                                {filteredFamilySuggestions.map((contact) => (
                                  <button
                                    key={contact.id}
                                    type="button"
                                    onClick={() =>
                                      handlePickContactForFamilyForm(contact)
                                    }
                                    className="w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 transition-colors"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {contact.photoUrl ? (
                                        <img
                                          src={contact.photoUrl}
                                          alt=""
                                          referrerPolicy="no-referrer"
                                          className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                        />
                                      ) : (
                                        <span className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center shrink-0">
                                          {contact.name.charAt(0).toUpperCase()}
                                        </span>
                                      )}
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                          {contact.name}
                                        </p>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                          {contact.email}
                                        </p>
                                      </div>
                                    </div>
                                    <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 shrink-0 whitespace-nowrap">
                                      + Selecionar
                                    </span>
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                                {activeFamilyQuery.trim()
                                  ? 'Nenhum contato encontrado com esse termo — você pode digitar o e-mail completo normalmente.'
                                  : 'Nenhum contato com e-mail encontrado na sua conta Google.'}
                              </p>
                            )}
                          </div>
                        )}

                        {memberError && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            {memberError}
                          </p>
                        )}

                        {familyMembers.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                              Selecionados para a família ({familyMembers.length})
                            </p>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/30 dark:bg-indigo-950/20 rounded-lg">
                              {familyMembers.map((m) => (
                                <div
                                  key={m.id}
                                  className="px-3 py-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                      {m.name}
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {m.email || 'Sem login Google'}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <select
                                      value={m.relationship || 'Outro familiar'}
                                      onChange={(e) =>
                                        handleUpdateFamilyMemberRelationship(
                                          m.id,
                                          e.target.value
                                        )
                                      }
                                      aria-label={`Parentesco de ${m.name}`}
                                      className="px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                    >
                                      {RELATIONSHIP_OPTIONS.map((rel) => (
                                        <option key={rel} value={rel}>
                                          {rel}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveFamilyMember(m.id)}
                                      className="p-1 text-slate-400 hover:text-rose-600 transition-colors shrink-0"
                                      aria-label={`Remover ${m.name}`}
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {(() => {
                          const pendingLabel =
                            memberNameInput.trim() ||
                            memberEmailInput.trim().split('@')[0];
                          const hasPending = Boolean(
                            memberNameInput.trim() || memberEmailInput.trim()
                          );
                          const totalSelected =
                            familyMembers.length + (hasPending ? 1 : 0);

                          let continueLabel =
                            'Por enquanto só eu — ver resumo da IA';
                          if (totalSelected === 1) {
                            const onlyName =
                              familyMembers[0]?.name || pendingLabel || 'este contato';
                            const firstOnly = onlyName.split(/\s+/)[0];
                            continueLabel = `Seguir com ${firstOnly} e ver resumo da IA`;
                          } else if (totalSelected > 1) {
                            continueLabel = `Seguir com ${totalSelected} familiares e ver resumo da IA`;
                          }

                          return (
                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={handleContinueFromFamilyCard}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap disabled:opacity-50"
                              >
                                <BarChart3 className="w-3.5 h-3.5" />
                                {continueLabel}
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Pre-Finalization AI Financial Summary Card */}
                    {msg.aiSummary && user && (
                      <div className="w-full rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 overflow-hidden">
                        {/* Header */}
                        <div className="px-4 py-3 bg-indigo-50/70 dark:bg-indigo-950/40 border-b border-indigo-100 dark:border-indigo-900/60 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {msg.aiSummary.summary.headline}
                            </h2>
                          </div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                            {msg.aiSummary.metrics.profileType === 'PF_PJ'
                              ? 'PF + PJ'
                              : 'PF'}
                          </span>
                        </div>

                        <div className="p-4 space-y-4">
                          {/* Exact Numeric Metrics Strip */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Total em conta
                              </p>
                              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                                {msg.aiSummary.metrics.confirmedAccountsCount > 0
                                  ? fmtBRL(
                                      msg.aiSummary.metrics.totalConfirmedBalance,
                                      { forceVisible: true }
                                    )
                                  : 'A informar'}
                              </p>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Entradas lidas
                              </p>
                              <p className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                                {fmtBRL(msg.aiSummary.metrics.totalIncome, {
                                  forceVisible: true,
                                })}
                              </p>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Gastos lidos
                              </p>
                              <p className="text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                                {fmtBRL(msg.aiSummary.metrics.totalExpenses, {
                                  forceVisible: true,
                                })}
                              </p>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Fixos / mês
                              </p>
                              <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                                {fmtBRL(
                                  msg.aiSummary.metrics.monthlyRecurringExpenses,
                                  { forceVisible: true }
                                )}
                              </p>
                            </div>
                          </div>

                          {/* AI Explanations */}
                          <div className="space-y-3 text-xs leading-relaxed">
                            <div className="space-y-1">
                              <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <Wallet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                Total em conta
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {msg.aiSummary.summary.balanceExplanation}
                              </p>
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2">
                              <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <BarChart3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                Como estão seus gastos
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {msg.aiSummary.summary.spendingExplanation}
                              </p>

                              {msg.aiSummary.metrics.topExpenseCategories.length > 0 && (
                                <div className="pt-1 space-y-1.5">
                                  {msg.aiSummary.metrics.topExpenseCategories.map(
                                    (cat) => (
                                      <div key={cat.category} className="space-y-0.5">
                                        <div className="flex items-baseline justify-between gap-2 text-[11px]">
                                          <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                                            {cat.category}
                                          </span>
                                          <span className="tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                                            {fmtBRL(cat.total, {
                                              forceVisible: true,
                                            })}{' '}
                                            · {cat.pct}%
                                          </span>
                                        </div>
                                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                          <div
                                            className="h-full rounded-full bg-indigo-500"
                                            style={{
                                              width: `${Math.max(4, Math.min(100, cat.pct))}%`,
                                            }}
                                          />
                                        </div>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                              <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <Repeat className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                Recorrências e compromissos fixos
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {msg.aiSummary.summary.recurringExplanation}
                              </p>
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
                              <p className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                Família e acessos
                              </p>
                              <p className="text-slate-600 dark:text-slate-300">
                                {msg.aiSummary.summary.familyExplanation}
                              </p>
                            </div>

                            {msg.aiSummary.summary.highlights.length > 0 && (
                              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                                <p className="font-bold text-slate-900 dark:text-slate-100">
                                  Pontos de atenção da IA
                                </p>
                                <ul className="space-y-1 text-slate-600 dark:text-slate-300">
                                  {msg.aiSummary.summary.highlights.map((item) => (
                                    <li
                                      key={item}
                                      className="flex items-start gap-2"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                      <span>{item}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <p className="pt-2.5 border-t border-slate-100 dark:border-slate-800 font-medium text-slate-800 dark:text-slate-200">
                              {msg.aiSummary.summary.closingQuestion}
                            </p>
                          </div>

                          {/* Final Confirmation & Adjustments */}
                          <div className="pt-1 space-y-2">
                            <button
                              type="button"
                              disabled={buildingSystem}
                              onClick={() => handleFinishBuild(false)}
                              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-60"
                            >
                              {buildingSystem ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Montando seu Lobby Familiar...
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-4 h-4" />
                                  Tudo certo — Criar meu Lobby Familiar
                                </>
                              )}
                            </button>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleRequestMoreStatementsInChat(
                                    'Pode enviar mais um extrato ou fatura aqui embaixo. Depois eu atualizo o resumo da IA para você.'
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                Enviar mais um extrato
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={handleGoToFamilyStage}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                              >
                                <UserPlus className="w-3.5 h-3.5" />
                                Ajustar família
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Quick-reply buttons (hidden on family card once user selected/typed a member so solo replies don't contradict) */}
                    {msg.quickReplies &&
                      msg.quickReplies.length > 0 &&
                      !(
                        msg.showFamilyCard &&
                        (familyMembers.length > 0 ||
                          Boolean(memberNameInput.trim() || memberEmailInput.trim()))
                      ) &&
                      user &&
                      !isBusy && (
                        <div className="flex flex-wrap gap-1.5">
                          {msg.quickReplies.map((qr) => (
                            <button
                              key={qr}
                              type="button"
                              onClick={() => handleSendMessage(qr)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 transition-colors"
                            >
                              {qr}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              );
            })}

            {/* Busy indicators */}
            {(sendingChat || analyzingFiles || generatingSummary) && (
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
                <div className="px-4 py-2.5 rounded-2xl rounded-tl-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300">
                  {analyzingFiles
                    ? 'Lendo seus extratos, identificando titulares, contas e padrões de gastos recorrentes...'
                    : generatingSummary
                      ? 'Preparando o resumo financeiro da IA com seus gastos, total em conta e recorrências...'
                      : 'Pensando na resposta...'}
                </div>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {errorBanner && (
            <div className="shrink-0 mx-4 mb-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
              <span className="min-w-0">{errorBanner}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {lastFailedFiles && lastFailedFiles.length > 0 && !analyzingFiles && (
                  <button
                    type="button"
                    onClick={() => handleFilesSelected(lastFailedFiles, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Tentar novamente
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setErrorBanner(null);
                    setLastFailedFiles(null);
                  }}
                  className="p-0.5 hover:opacity-70"
                  aria-label="Fechar aviso"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Chat Composer — paperclip ONLY unlocks once the AI asks for statements */}
          <div className="shrink-0 p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_EXTENSIONS}
              onChange={(e) => {
                if (e.target.files?.length) {
                  handleFilesSelected(e.target.files);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex items-center gap-2"
            >
              {user && uploadUnlocked && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  title="Anexar extratos bancários ou faturas (PDF, CSV, TXT, imagem)"
                  className="p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-950 transition-colors disabled:opacity-40 shrink-0"
                  aria-label="Anexar extratos"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
              )}

              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={!user || isBusy}
                placeholder={
                  !user
                    ? 'Vincule sua conta Google acima para conversar...'
                    : stage === 'perfil'
                      ? 'Ex.: Família Silva, usamos PF e PJ no Nubank e Itaú...'
                      : stage === 'extratos'
                        ? 'Responda no chat ou anexe seus extratos no clipe ao lado...'
                        : stage === 'familia'
                          ? 'Ex.: Minha esposa Maria (maria@gmail.com) ou só eu por enquanto...'
                          : 'Peça algum ajuste ou clique em Criar meu Lobby Familiar...'
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
              />

              <button
                type="submit"
                disabled={!user || !chatInput.trim() || isBusy}
                className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-40 shrink-0"
                aria-label="Enviar mensagem"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>

        {/* Live System Blueprint Rail */}
        <aside className="lg:col-span-4 flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto overscroll-contain lg:pr-1">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Estrutura sendo montada
              </h2>
              {uploadedFileNames.length > 0 && (
                <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {uploadedFileNames.length} extrato(s)
                </span>
              )}
            </div>

            {/* Identity & Profile */}
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">
                  Conta Google
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                  {user ? user.email || user.displayName : 'Pendente'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Espaço</span>
                <input
                  type="text"
                  disabled={!user}
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  placeholder="Nome da família..."
                  className="text-right font-semibold text-slate-900 dark:text-slate-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:outline-none w-40 disabled:opacity-50"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">Perfil</span>
                <div className="flex items-center gap-1">
                  {(['PF', 'PF_PJ'] as const).map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      disabled={!user}
                      onClick={() => {
                        setProfileType(pt);
                        setProfileTypeChosen(true);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                        profileType === pt && profileTypeChosen
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pt === 'PF' ? 'Só PF' : 'PF + PJ'}
                    </button>
                  ))}
                </div>
              </div>

              {hasAnyConfirmedBalance && (
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500 dark:text-slate-400">
                    Total em conta
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {fmtBRL(totalConfirmedBalance, { forceVisible: true })}
                  </span>
                </div>
              )}
            </div>

            {/* Live Counters */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Contas', value: selectedAccounts.length },
                { label: 'Lançamentos', value: transactions.length },
                { label: 'Recorrências', value: selectedRecurrings.length },
                { label: 'Parcelamentos', value: selectedInstallments.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70"
                >
                  <p className="text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                    {stat.value}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>

            {/* Selected Recurrings preview */}
            {selectedRecurrings.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recorrências marcadas
                </p>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {selectedRecurrings.map((r) => (
                    <div
                      key={r.tempId}
                      className="py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-slate-700 dark:text-slate-300">
                        {r.desc}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                        {fmtBRL(r.val, { forceVisible: true })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Family Members list */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  Família ({user ? 1 + familyMembers.length : 0})
                </p>
                {user && stage !== 'familia' && stage !== 'perfil' && (
                  <button
                    type="button"
                    onClick={handleGoToFamilyStage}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    + Gerenciar
                  </button>
                )}
              </div>
              {user ? (
                <div className="text-xs space-y-1 text-slate-600 dark:text-slate-300">
                  <p className="truncate">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {user.displayName || 'Você'}
                    </span>{' '}
                    · Criador
                  </p>
                  {familyMembers.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        {m.name}
                        {m.relationship ? ` · ${m.relationship}` : ''}
                        <span className="text-slate-400">
                          {' '}
                          · {m.email || 'sem login'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFamilyMember(m.id)}
                        className="text-slate-400 hover:text-rose-500 shrink-0"
                        aria-label={`Remover ${m.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500">
                  Vincule sua conta Google primeiro.
                </p>
              )}
            </div>

            {/* Stage-aware Action Controls — requires AI Summary before final Create */}
            {user && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                {aiSummaryGenerated ? (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleFinishBuild(false)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
                    >
                      {buildingSystem ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Criando sistema...
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          Criar meu Lobby Familiar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleGenerateAiSummary()}
                      className="w-full text-center py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                    >
                      Atualizar resumo da IA
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy || !profileTypeChosen}
                    onClick={() => handleGenerateAiSummary()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity disabled:opacity-40"
                  >
                    {generatingSummary ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Gerando resumo da IA...
                      </>
                    ) : (
                      <>
                        <BarChart3 className="w-3.5 h-3.5" />
                        Ver resumo da IA
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleFinishBuild(true)}
                  className="w-full text-center py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  Pular e abrir painel vazio
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
