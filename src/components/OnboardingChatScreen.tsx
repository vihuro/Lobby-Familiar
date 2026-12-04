import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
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
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { BankAccountCategory, Transaction } from '../types/finance';
import type {
  CompleteOnboardingPayload,
  WorkspaceProfileType,
} from '../services/sqliteClient';
import { fmtBRL } from '../utils/format';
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
  email: string;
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
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  quickReplies?: string[];
  attachments?: string[];
  analysisBatch?: AnalysisBatchSummary;
  showAuthCard?: boolean;
  showUploadCard?: boolean;
  showFamilyCard?: boolean;
  showReviewCard?: boolean;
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

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error(`Não foi possível ler o arquivo "${file.name}".`));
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
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (user) {
      const first = getFirstName(user);
      return [
        {
          id: 'welcome-signed-in',
          role: 'assistant',
          text: `Olá${first ? `, ${first}` : ''}! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua família do zero com você — lendo seus extratos para detectar automaticamente contas fixas e recorrências. Para começar, como você quer chamar o espaço da sua família e vai controlar apenas Pessoa Física (PF) ou também empresa/MEI (PF + PJ)?`,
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
        text: 'Olá! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua casa do zero com base na sua rotina e nos seus extratos bancários — organizando contas, lançamentos e detectando automaticamente os gastos recorrentes.',
      },
      {
        id: 'auth-step',
        role: 'assistant',
        text: 'Para criarmos sua base exclusiva e segura, comece vinculando sua conta Google abaixo:',
        showAuthCard: true,
      },
    ];
  });

  // Draft system blueprint being assembled during chat
  const [familyName, setFamilyName] = useState('');
  const [profileType, setProfileType] = useState<WorkspaceProfileType>('PF');
  const [profileTypeChosen, setProfileTypeChosen] = useState(false);
  const [banksMentioned, setBanksMentioned] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<DraftAccount[]>([]);
  const [transactions, setTransactions] = useState<DraftTransaction[]>([]);
  const [recurrings, setRecurrings] = useState<DraftRecurring[]>([]);
  const [installments, setInstallments] = useState<DraftInstallment[]>([]);
  const [familyMembers, setFamilyMembers] = useState<DraftFamilyMember[]>([]);
  const [uploadedFileNames, setUploadedFileNames] = useState<string[]>([]);

  // Inline form inputs
  const [chatInput, setChatInput] = useState('');
  const [memberNameInput, setMemberNameInput] = useState('');
  const [memberEmailInput, setMemberEmailInput] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);

  // Loading & error states
  const [sendingChat, setSendingChat] = useState(false);
  const [analyzingFiles, setAnalyzingFiles] = useState(false);
  const [buildingSystem, setBuildingSystem] = useState(false);
  const [resettingTest, setResettingTest] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const greetedUserUidRef = useRef<string | null>(user ? user.uid : null);

  // Transition smoothly when user signs in via the inline Google button
  useEffect(() => {
    if (!user) {
      greetedUserUidRef.current = null;
      setStage('auth');
      return;
    }
    if (greetedUserUidRef.current !== user.uid) {
      greetedUserUidRef.current = user.uid;
      const first = getFirstName(user);
      setStage('perfil');
      setMessages((prev) => {
        // Remove auth card flag from previous messages and add greeting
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
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sendingChat, analyzingFiles]);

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

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || !user || sendingChat || analyzingFiles || buildingSystem) return;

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
            familyMembersCount: familyMembers.length,
            userName: getFirstName(user),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Não foi possível falar com o assistente.');
      }

      // Apply extracted profile details
      const extProfile = data.extractedProfile || {};
      if (typeof extProfile.familyName === 'string' && extProfile.familyName.trim()) {
        setFamilyName(extProfile.familyName.trim());
      }
      if (extProfile.profileType === 'PF' || extProfile.profileType === 'PF_PJ') {
        setProfileType(extProfile.profileType);
        setProfileTypeChosen(true);
      }
      if (Array.isArray(extProfile.banksMentioned) && extProfile.banksMentioned.length > 0) {
        setBanksMentioned((prev) => {
          const merged = new Set([...prev, ...extProfile.banksMentioned]);
          return Array.from(merged).slice(0, 12);
        });
      }

      // Apply any family members mentioned directly in conversation
      if (Array.isArray(data.extractedMembers) && data.extractedMembers.length > 0) {
        const ownerEmail = (user.email || '').trim().toLowerCase();
        setFamilyMembers((prev) => {
          const existing = new Set(prev.map((m) => m.email.toLowerCase()));
          if (ownerEmail) existing.add(ownerEmail);
          const added: DraftFamilyMember[] = [];
          for (const raw of data.extractedMembers) {
            const email = String(raw.email || '').trim().toLowerCase();
            if (!email || !email.includes('@') || existing.has(email)) continue;
            existing.add(email);
            added.push({
              id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: String(raw.name || '').trim() || email.split('@')[0],
              email,
            });
          }
          return [...prev, ...added].slice(0, 9);
        });
      }

      const nextStage: OnboardingStage =
        data.nextStage === 'extratos' ||
        data.nextStage === 'familia' ||
        data.nextStage === 'revisao' ||
        data.nextStage === 'perfil'
          ? data.nextStage
          : stage;
      setStage(nextStage);

      pushAssistantMessage({
        text: data.reply,
        quickReplies: Array.isArray(data.suggestedQuickReplies)
          ? data.suggestedQuickReplies
          : undefined,
        showUploadCard: nextStage === 'extratos',
        showFamilyCard: nextStage === 'familia',
        showReviewCard: nextStage === 'revisao',
      });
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

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const picked = Array.from(fileList).slice(0, 6);
    if (picked.length === 0 || !user || analyzingFiles) return;

    setErrorBanner(null);
    setAnalyzingFiles(true);

    const names = picked.map((f) => f.name);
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
          existingTransactions: transactions.slice(-100).map((t) => ({
            data: t.data,
            desc: t.desc,
            val: t.val,
            tipo: t.tipo,
          })),
          existingRecurrings: recurrings.map((r) => r.desc),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Não foi possível analisar os extratos.');
      }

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
            // Prefer confirmed balance if the new file has it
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
        analysisBatch: {
          fileNames: names,
          accountsCount: newAccounts.length,
          transactionsCount: newTxs.length,
          recurringsCount: newRecs.length,
          installmentsCount: newInsts.length,
          recurringIds: newRecs.map((r) => r.tempId),
          accountIds: addedAccIds.length > 0 ? addedAccIds : newAccounts.map((a) => a.tempId),
          installmentIds: newInsts.map((i) => i.tempId),
        },
      });
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Erro ao analisar os arquivos.'
      );
    } finally {
      setAnalyzingFiles(false);
    }
  };

  const handleGoToFamilyStage = () => {
    setStage('familia');
    pushAssistantMessage({
      text: 'Agora me diga: mais alguém da sua família vai acessar este Lobby Familiar junto com você? Basta informar o nome e o e-mail Google da pessoa abaixo (ela entra automaticamente no mesmo espaço ao fazer login), ou seguir só com você por enquanto.',
      showFamilyCard: true,
    });
  };

  const handleGoToReviewStage = () => {
    setStage('revisao');
    const resolvedFamily =
      familyName.trim() ||
      (getFirstName(user) ? `Família ${getFirstName(user)}` : 'Lobby Familiar');
    if (!familyName.trim()) {
      setFamilyName(resolvedFamily);
    }
    pushAssistantMessage({
      text: `Tudo pronto para montar o "${resolvedFamily}"! Revise o resumo abaixo e clique em Criar meu Lobby Familiar para abrir o sistema completo com sua base pronta.`,
      showReviewCard: true,
    });
  };

  const handleAddFamilyMember = (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(null);
    const email = memberEmailInput.trim().toLowerCase();
    const name = memberNameInput.trim() || email.split('@')[0] || '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setMemberError('Informe um e-mail Google válido.');
      return;
    }
    if (user?.email && email === user.email.trim().toLowerCase()) {
      setMemberError('Seu próprio e-mail já tem acesso como criador do espaço.');
      return;
    }
    if (familyMembers.some((m) => m.email === email)) {
      setMemberError('Este e-mail já foi adicionado.');
      return;
    }
    if (familyMembers.length >= 9) {
      setMemberError('Limite de até 9 familiares atingido.');
      return;
    }
    setFamilyMembers((prev) => [
      ...prev,
      { id: `mem-${Date.now()}`, name, email },
    ]);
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

      const payload: CompleteOnboardingPayload = emptyStart
        ? {
            familyName: finalFamilyName,
            profileType,
            accounts: [],
            transactions: [],
            recurrings: [],
            installments: [],
            familyMembers: familyMembers.map((m) => ({
              name: m.name,
              email: m.email,
            })),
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
            familyMembers: familyMembers.map((m) => ({
              name: m.name,
              email: m.email,
            })),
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
      setUploadedFileNames([]);
      setChatInput('');
      setMemberNameInput('');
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
            text: 'Olá! Seja bem-vindo ao Lobby Familiar. Vou montar o sistema financeiro da sua casa do zero com base na sua rotina e nos seus extratos bancários.',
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
    { idx: 1, label: 'Conta Google' },
    { idx: 2, label: 'Perfil' },
    { idx: 3, label: 'Extratos e Recorrências' },
    { idx: 4, label: 'Família' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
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
                {i > 0 && <span className="text-slate-300 dark:text-slate-700">·</span>}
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
      <div className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-0">
        {/* Chat Column */}
        <section
          className={`lg:col-span-8 flex flex-col bg-white dark:bg-slate-900 rounded-2xl border transition-colors overflow-hidden min-h-[calc(100vh-7.5rem)] max-h-[calc(100vh-7.5rem)] ${
            isDraggingFiles
              ? 'border-indigo-500 ring-2 ring-indigo-500/20'
              : 'border-slate-200 dark:border-slate-800'
          }`}
          onDragOver={(e) => {
            if (!user) return;
            e.preventDefault();
            setIsDraggingFiles(true);
          }}
          onDragLeave={() => setIsDraggingFiles(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFiles(false);
            if (!user) return;
            if (e.dataTransfer.files?.length) {
              handleFilesSelected(e.dataTransfer.files);
            }
          }}
        >
          {/* Chat Header */}
          <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Assistente de Criação do Sistema
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Converse, envie extratos (PDF, CSV, TXT ou foto) e marque recorrências
                </p>
              </div>
            </div>
            {user && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={analyzingFiles || buildingSystem}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-950 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Enviar extratos</span>
                  <span className="sm:hidden">Extratos</span>
                </button>
              </div>
            )}
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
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
                    className={`max-w-[92%] sm:max-w-[85%] space-y-3 ${
                      isUser ? 'items-end flex flex-col' : ''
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

                    {/* Inline Statement Upload Card */}
                    {msg.showUploadCard && user && (
                      <div className="w-full p-4 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-indigo-300 dark:border-indigo-700/80 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5">
                            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                              <FileSpreadsheet className="w-4 h-4" />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                Envie extratos bancários ou faturas de cartão
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Aceita PDF, CSV, TXT ou print/foto (até 6 arquivos por
                                vez). Quanto mais meses enviar, mais precisa fica a
                                detecção de recorrências.
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={analyzingFiles}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            Selecionar extratos
                          </button>
                          <button
                            type="button"
                            disabled={analyzingFiles}
                            onClick={handleGoToFamilyStage}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                          >
                            Não tenho extratos agora
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Statement Analysis & Recurring Pattern Review Card */}
                    {msg.analysisBatch && (
                      <div className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden">
                        {/* Summary Strip */}
                        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            Leitura concluída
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
                          {/* Detected Recurrings (Interactive checkboxes!) */}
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

                          {/* Action footer */}
                          <div className="pt-1 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={analyzingFiles}
                              onClick={() => fileInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Enviar outro extrato
                            </button>
                            <button
                              type="button"
                              onClick={handleGoToFamilyStage}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap"
                            >
                              Definir quem faz parte da família
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Inline Family Members Card */}
                    {msg.showFamilyCard && user && (
                      <div className="w-full p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                          <UserPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>Acesso da família (e-mail Google)</span>
                        </div>
                        <form
                          onSubmit={handleAddFamilyMember}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                        >
                          <input
                            type="text"
                            value={memberNameInput}
                            onChange={(e) => setMemberNameInput(e.target.value)}
                            placeholder="Nome (ex.: Maria)"
                            className="sm:col-span-4 px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="email"
                            value={memberEmailInput}
                            onChange={(e) => setMemberEmailInput(e.target.value)}
                            placeholder="E-mail Google (ex.: maria@gmail.com)"
                            className="sm:col-span-5 px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            type="submit"
                            className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Adicionar
                          </button>
                        </form>
                        {memberError && (
                          <p className="text-xs text-rose-600 dark:text-rose-400">
                            {memberError}
                          </p>
                        )}

                        {familyMembers.length > 0 && (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/80 dark:border-slate-700/80 rounded-lg">
                            {familyMembers.map((m) => (
                              <div
                                key={m.id}
                                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {m.name}
                                  </span>
                                  <span className="text-slate-500 dark:text-slate-400 ml-2">
                                    {m.email}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFamilyMember(m.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600 transition-colors"
                                  aria-label={`Remover ${m.name}`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={handleGoToReviewStage}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors whitespace-nowrap"
                          >
                            {familyMembers.length > 0
                              ? 'Revisar e criar sistema'
                              : 'Por enquanto só eu — revisar e criar'}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Inline Final Review & Build Card */}
                    {msg.showReviewCard && user && (
                      <div className="w-full p-4 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              {familyName ||
                                (getFirstName(user)
                                  ? `Família ${getFirstName(user)}`
                                  : 'Lobby Familiar')}
                            </span>
                          </div>
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {profileType === 'PF_PJ'
                              ? 'Pessoa Física + PJ'
                              : 'Pessoa Física (PF)'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                          {[
                            { label: 'Contas', value: selectedAccounts.length },
                            { label: 'Lançamentos', value: transactions.length },
                            { label: 'Recorrentes', value: selectedRecurrings.length },
                            {
                              label: 'Acessos',
                              value: 1 + familyMembers.length,
                            },
                          ].map((k) => (
                            <div
                              key={k.label}
                              className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70"
                            >
                              <p className="text-base font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                                {k.value}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {k.label}
                              </p>
                            </div>
                          ))}
                        </div>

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
                              Criar meu Lobby Familiar
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {/* Quick-reply buttons */}
                    {msg.quickReplies &&
                      msg.quickReplies.length > 0 &&
                      user &&
                      !sendingChat &&
                      !analyzingFiles && (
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
            {(sendingChat || analyzingFiles) && (
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                </div>
                <div className="px-4 py-2.5 rounded-2xl rounded-tl-sm bg-slate-50 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-600 dark:text-slate-300">
                  {analyzingFiles
                    ? 'Lendo seus extratos, identificando contas e analisando padrões de gastos recorrentes...'
                    : 'Pensando na resposta...'}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error Banner */}
          {errorBanner && (
            <div className="mx-4 mb-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
              <span>{errorBanner}</span>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="p-0.5 hover:opacity-70"
                aria-label="Fechar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Chat Composer */}
          <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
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
              <button
                type="button"
                disabled={!user || analyzingFiles || buildingSystem}
                onClick={() => fileInputRef.current?.click()}
                title="Anexar extratos bancários ou faturas (PDF, CSV, TXT, imagem)"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 shrink-0"
                aria-label="Anexar extratos"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={!user || sendingChat || analyzingFiles || buildingSystem}
                placeholder={
                  !user
                    ? 'Vincule sua conta Google acima para conversar...'
                    : stage === 'perfil'
                      ? 'Ex.: Família Silva, usamos só PF no Nubank e Itaú...'
                      : stage === 'extratos'
                        ? 'Envie um extrato no clipe ao lado ou escreva aqui...'
                        : stage === 'familia'
                          ? 'Digite nome e e-mail de quem vai acessar ou use o formulário...'
                          : 'Escreva uma mensagem ou ajuste algum detalhe...'
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
              />

              <button
                type="submit"
                disabled={
                  !user ||
                  !chatInput.trim() ||
                  sendingChat ||
                  analyzingFiles ||
                  buildingSystem
                }
                className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-40 shrink-0"
                aria-label="Enviar mensagem"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </section>

        {/* Live System Blueprint Rail */}
        <aside className="lg:col-span-4 flex flex-col gap-4">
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
                        profileType === pt
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pt === 'PF' ? 'Só PF' : 'PF + PJ'}
                    </button>
                  ))}
                </div>
              </div>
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
                  Acesso da família ({user ? 1 + familyMembers.length : 0})
                </p>
                {user && stage !== 'familia' && (
                  <button
                    type="button"
                    onClick={handleGoToFamilyStage}
                    className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    + Convidar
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
                        {m.name} ·{' '}
                        <span className="text-slate-400">{m.email}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveFamilyMember(m.id)}
                        className="text-slate-400 hover:text-rose-500"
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

            {/* Quick Stage / Finish Controls */}
            {user && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  disabled={buildingSystem || analyzingFiles}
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
                  disabled={buildingSystem || analyzingFiles}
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
