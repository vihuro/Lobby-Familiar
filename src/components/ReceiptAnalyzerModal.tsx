import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Landmark,
  Loader2,
  MessageSquare,
  PlusCircle,
  Repeat,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BankBalance,
  EntityType,
  RecurringCommitment,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  AnalyzedReceiptItem,
  ReceiptAnalysisResult,
  ReceiptApplyPlan,
  ReceiptMatchDecision,
  VoiceChatApplyPlan,
} from '../types/receipt';
import { safeParseApiResponse } from '../utils/safeFetchJson';
import { getFirebaseIdToken } from '../services/googleAuth';
import {
  findDuplicateTransaction,
  normalizeBrDate,
  sortTransactionsMostRecentFirst,
} from '../utils/deduplication';
import { fmtBRL, HIDDEN_VALUE_MASK, parseBRL } from '../utils/format';
import { VoiceChatPanel } from './VoiceChatPanel';

export type AiModalSourceTab = 'device' | 'chat' | 'manual';

interface ReceiptAnalyzerModalProps {
  isOpen: boolean;
  initialTab?: AiModalSourceTab;
  initialHideValues?: boolean;
  onClose: () => void;
  spreadsheetTitle: string;
  defaultMonth: string;
  availableMonths: string[];
  availableCategories: string[];
  transactions: Transaction[];
  recurrings: RecurringCommitment[];
  bankBalances: BankBalance[];
  onApplyPlan: (plan: ReceiptApplyPlan) => Promise<void>;
  onApplyVoicePlan: (plan: VoiceChatApplyPlan) => Promise<void>;
  onOpenManualTransaction?: () => void;
  onOpenImportCsv?: () => void;
  onOpenNewRecurring?: () => void;
}

interface SelectedReceiptFile {
  uid: string;
  deviceFingerprint?: string;
  file: File;
  source: 'device';
  previewUrl: string | null;
  modifiedTime?: string;
}

interface EditableItemState {
  included: boolean;
  action: ReceiptMatchDecision | 'ignorar';
  item: AnalyzedReceiptItem;
  matchedTransactionId?: string;
  matchedRecurringId?: string;
}

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () =>
      reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function maskLocalCurrencyText(text: string, hideValues: boolean): string {
  if (!hideValues || !text) return text;
  return text.replace(/-?\s*R\$\s*[\d.,]+/gi, HIDDEN_VALUE_MASK);
}

function getActionMeta(action: ReceiptMatchDecision | 'ignorar'): {
  label: string;
  shortDesc: string;
  accentClass: string;
} {
  switch (action) {
    case 'quitar_pendente':
      return {
        label: 'Marcar conta prevista como paga',
        shortDesc: 'Atualiza o lançamento que já estava em aberto na planilha',
        accentClass:
          'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/60',
      };
    case 'quitar_recorrente':
      return {
        label: 'Pagar conta fixa do mês',
        shortDesc: 'Registra o pagamento de uma conta fixa recorrente',
        accentClass:
          'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200 dark:border-indigo-800/60',
      };
    case 'possivel_duplicidade':
      return {
        label: 'Possível duplicado (já lançado)',
        shortDesc: 'Encontramos um lançamento parecido já confirmado',
        accentClass:
          'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60',
      };
    case 'ignorar':
      return {
        label: 'Ignorar este item',
        shortDesc: 'Não será salvo na planilha',
        accentClass:
          'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      };
    default:
      return {
        label: 'Adicionar como lançamento novo',
        shortDesc: 'Cria uma nova linha confirmada na planilha',
        accentClass:
          'text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700',
      };
  }
}

export const ReceiptAnalyzerModal: React.FC<ReceiptAnalyzerModalProps> = ({
  isOpen,
  initialTab = 'device',
  initialHideValues = true,
  onClose,
  spreadsheetTitle,
  defaultMonth,
  availableMonths,
  availableCategories,
  transactions,
  recurrings,
  bankBalances,
  onApplyPlan,
  onApplyVoicePlan,
  onOpenManualTransaction,
  onOpenImportCsv,
  onOpenNewRecurring,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fileSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  // Isolated value-visibility state for this AI screen ONLY (never mutates global hideValues)
  const [modalHideValues, setModalHideValues] =
    useState<boolean>(initialHideValues);

  const [sourceTab, setSourceTab] = useState<AiModalSourceTab>(initialTab);
  const [selectedFiles, setSelectedFiles] = useState<SelectedReceiptFile[]>([]);
  const [userNote, setUserNote] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isVoiceChatBusy, setIsVoiceChatBusy] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
  } | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<ReceiptAnalysisResult | null>(null);
  const [analyzedFileNames, setAnalyzedFileNames] = useState<string[]>([]);
  const [editableItems, setEditableItems] = useState<EditableItemState[]>([]);
  const [applyBalanceUpdate, setApplyBalanceUpdate] = useState(false);
  const [applyEstimatedBalance, setApplyEstimatedBalance] = useState(false);
  const [estimatedAccountId, setEstimatedAccountId] =
    useState<string>('__new__');
  const [estimatedBalanceOverride, setEstimatedBalanceOverride] = useState<
    string | null
  >(null);

  // Sync initial tab & isolated visibility whenever modal opens fresh
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSourceTab(initialTab);
      setModalHideValues(initialHideValues);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialTab, initialHideValues]);

  // Isolated currency formatter for this modal (never reads/writes global valuesHidden)
  const fmtModalBRL = useCallback(
    (value: number) =>
      modalHideValues
        ? HIDDEN_VALUE_MASK
        : fmtBRL(value, { forceVisible: true }),
    [modalHideValues]
  );

  const pendingTransactions = useMemo(
    () => transactions.filter((t) => t.statusEnum !== 'CONFIRMADO'),
    [transactions]
  );

  const recentConfirmedTransactions = useMemo(
    () =>
      sortTransactionsMostRecentFirst(
        transactions.filter((t) => t.statusEnum === 'CONFIRMADO')
      ).slice(0, 120),
    [transactions]
  );

  const availableAccounts = useMemo(() => {
    const set = new Set<string>();
    bankBalances.forEach((b) => {
      if (b.label) set.add(b.label);
    });
    transactions.forEach((t) => {
      if (t.via) set.add(t.via);
    });
    if (set.size === 0) {
      set.add('Conta Corrente');
      set.add('Conta PJ');
    }
    return Array.from(set).slice(0, 40);
  }, [bankBalances, transactions]);

  const txById = useMemo(() => {
    const map = new Map<string, Transaction>();
    transactions.forEach((t) => map.set(t.id, t));
    return map;
  }, [transactions]);

  const recById = useMemo(() => {
    const map = new Map<string, RecurringCommitment>();
    recurrings.forEach((r) => map.set(r.id, r));
    return map;
  }, [recurrings]);



  const statementNetDelta = useMemo(() => {
    let delta = 0;
    for (const e of editableItems) {
      if (!e.included || e.action === 'ignorar') continue;
      if (e.item.status !== 'Confirmado') continue;
      if (e.item.tipo === 'Receita') delta += e.item.val;
      else delta -= e.item.val;
    }
    return Math.round(delta * 100) / 100;
  }, [editableItems]);

  const selectedExistingAccount = useMemo(
    () =>
      estimatedAccountId !== '__new__'
        ? bankBalances.find((b) => b.id === estimatedAccountId)
        : undefined,
    [bankBalances, estimatedAccountId]
  );

  const computedEstimatedBalance = useMemo(() => {
    const base = selectedExistingAccount ? selectedExistingAccount.value : 0;
    return Math.round((base + statementNetDelta) * 100) / 100;
  }, [selectedExistingAccount, statementNetDelta]);

  const resolvedEstimatedBalance = useMemo(() => {
    if (
      estimatedBalanceOverride === null ||
      estimatedBalanceOverride.trim() === ''
    ) {
      return computedEstimatedBalance;
    }
    const parsed = /\d/.test(estimatedBalanceOverride)
      ? parseBRL(estimatedBalanceOverride)
      : NaN;
    return Number.isFinite(parsed)
      ? Math.round(parsed * 100) / 100
      : computedEstimatedBalance;
  }, [estimatedBalanceOverride, computedEstimatedBalance]);

  if (!isOpen) return null;

  const revokeAllPreviews = (files: SelectedReceiptFile[]) => {
    files.forEach((f) => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
  };

  const resetAll = () => {
    revokeAllPreviews(selectedFiles);
    setSourceTab(initialTab);
    setSelectedFiles([]);
    setUserNote('');
    setAnalysis(null);
    setAnalyzedFileNames([]);
    setEditableItems([]);
    setApplyBalanceUpdate(false);
    setApplyEstimatedBalance(false);
    setEstimatedAccountId('__new__');
    setEstimatedBalanceOverride(null);
    setErrorMsg(null);
    setIsAnalyzing(false);
    setAnalyzeProgress(null);
    setIsApplying(false);
    setIsVoiceChatBusy(false);
  };

  const isModalBusy = isAnalyzing || isApplying || isVoiceChatBusy;

  const handleClose = () => {
    if (isModalBusy) return;
    resetAll();
    onClose();
  };

  const handleDeviceFilesPicked = (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);

    const incoming = Array.from(fileList);
    const rejectedMessages: string[] = [];
    const acceptedEntries: SelectedReceiptFile[] = [];

    for (const file of incoming) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejectedMessages.push(
          `"${file.name}" (${formatFileSize(file.size)}) passa do limite de 10 MB.`
        );
        continue;
      }

      const mime = (file.type || '').toLowerCase();
      const lower = file.name.toLowerCase();
      const isAllowed =
        mime.startsWith('image/') ||
        mime === 'application/pdf' ||
        mime === 'text/plain' ||
        mime === 'text/csv' ||
        mime === 'application/csv' ||
        mime === 'text/comma-separated-values' ||
        mime === 'text/x-csv' ||
        mime === 'application/x-csv' ||
        (mime === 'application/vnd.ms-excel' && lower.endsWith('.csv')) ||
        lower.endsWith('.pdf') ||
        lower.endsWith('.csv') ||
        lower.endsWith('.txt');

      if (!isAllowed) {
        rejectedMessages.push(
          `"${file.name}" tem formato não suportado (use JPG, PNG, WebP, PDF, CSV ou TXT).`
        );
        continue;
      }

      const fingerprint = `${file.name}::${file.size}::${file.lastModified}`;
      fileSeqRef.current += 1;
      acceptedEntries.push({
        uid: `device:${fileSeqRef.current}:${fingerprint}`,
        deviceFingerprint: fingerprint,
        file,
        source: 'device',
        previewUrl: mime.startsWith('image/') ? URL.createObjectURL(file) : null,
      });
    }

    if (rejectedMessages.length > 0) {
      setErrorMsg(rejectedMessages.join(' '));
    }

    if (acceptedEntries.length > 0) {
      setSelectedFiles((prev) => {
        const existingDeviceFingerprints = new Set(
          prev
            .filter((f) => f.source === 'device' && f.deviceFingerprint)
            .map((f) => f.deviceFingerprint!)
        );
        const uniqueToAdd: SelectedReceiptFile[] = [];
        for (const entry of acceptedEntries) {
          if (
            entry.deviceFingerprint &&
            existingDeviceFingerprints.has(entry.deviceFingerprint)
          ) {
            if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
            continue;
          }
          if (entry.deviceFingerprint) {
            existingDeviceFingerprints.add(entry.deviceFingerprint);
          }
          uniqueToAdd.push(entry);
        }
        return [...prev, ...uniqueToAdd];
      });
      setAnalysis(null);
      setEditableItems([]);
    }
  };

  const handleRemoveSelectedFile = (uid: string) => {
    setSelectedFiles((prev) => {
      const target = prev.find((f) => f.uid === uid);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.uid !== uid);
    });
  };

  const handleClearAllSelectedFiles = () => {
    revokeAllPreviews(selectedFiles);
    setSelectedFiles([]);
  };



  const handleAnalyze = async () => {
    if (selectedFiles.length === 0) return;
    setErrorMsg(null);
    setIsAnalyzing(true);

    const contextPayload = {
      currentDate: new Date().toLocaleDateString('pt-BR'),
      defaultMonth,
      availableMonths,
      availableCategories,
      availableAccounts,
      pendingTransactions: pendingTransactions.slice(0, 120).map((t) => ({
        id: t.id,
        data: t.data,
        comp: t.comp,
        desc: t.desc,
        tipo: t.tipo,
        cat: t.cat,
        val: t.val,
        ent: t.ent,
        via: t.via,
        status: t.status,
      })),
      recentConfirmed: recentConfirmedTransactions.map((t) => ({
        id: t.id,
        data: t.data,
        comp: t.comp,
        desc: t.desc,
        tipo: t.tipo,
        cat: t.cat,
        val: t.val,
        ent: t.ent,
        via: t.via,
        status: t.status,
      })),
      recurrings: recurrings.slice(0, 80).map((r) => ({
        id: r.id,
        desc: r.desc,
        tipo: r.tipo,
        cat: r.cat,
        val: r.val,
        diaVencimento: r.diaVencimento,
        ent: r.ent,
        via: r.via,
      })),
      bankBalances: bankBalances.slice(0, 40).map((b) => ({
        id: b.id,
        label: b.label,
        institution: b.institution,
        entity: b.entity,
        value: b.value,
      })),
    };

    try {
      const mergedItems: AnalyzedReceiptItem[] = [];
      const summaries: string[] = [];
      const failedFiles: string[] = [];
      const succeededNames: string[] = [];
      let combinedDocType: ReceiptAnalysisResult['documentType'] = 'outro';
      let combinedDocLabel = 'Documento financeiro';
      let combinedConfidence: ReceiptAnalysisResult['confidence'] = 'alta';
      let officialBalance: ReceiptAnalysisResult['detectedAccountBalance'] =
        null;
      let fallbackStatementWithoutBalance: ReceiptAnalysisResult['statementWithoutBalance'] =
        null;

      for (let fIdx = 0; fIdx < selectedFiles.length; fIdx++) {
        const sf = selectedFiles[fIdx];
        setAnalyzeProgress({
          current: fIdx + 1,
          total: selectedFiles.length,
          fileName: sf.file.name,
        });

        try {
          const fileBase64 = await readFileAsBase64(sf.file);
          const lower = sf.file.name.toLowerCase();
          let mimeType = (sf.file.type || '').split(';')[0].trim().toLowerCase();
          if (lower.endsWith('.csv')) {
            mimeType = 'text/csv';
          } else if (lower.endsWith('.txt')) {
            mimeType = 'text/plain';
          } else if (lower.endsWith('.pdf')) {
            mimeType = 'application/pdf';
          } else if (
            mimeType === 'application/csv' ||
            mimeType === 'text/comma-separated-values' ||
            mimeType === 'text/x-csv' ||
            mimeType === 'application/x-csv'
          ) {
            mimeType = 'text/csv';
          } else if (!mimeType) {
            mimeType = 'image/jpeg';
          }

          const idToken = await getFirebaseIdToken();
          if (!idToken) {
            throw new Error(
              'Sessão expirada. Faça login novamente com sua conta Google.'
            );
          }

          const res = await fetch('/api/analyze-receipt', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              fileBase64,
              mimeType,
              fileName: sf.file.name,
              userNote: userNote.trim(),
              context: contextPayload,
            }),
          });

          const parsedRes = await safeParseApiResponse<ReceiptAnalysisResult>(
            res,
            'Não foi possível analisar este arquivo agora.'
          );
          if (!parsedRes.ok || !parsedRes.data) {
            throw new Error(
              parsedRes.errorMessage ||
                'Não foi possível analisar este arquivo agora.'
            );
          }

          const result = parsedRes.data;
          succeededNames.push(sf.file.name);

          if (succeededNames.length === 1) {
            combinedDocType = result.documentType;
            combinedDocLabel = result.documentLabel;
            combinedConfidence = result.confidence;
          } else {
            combinedDocLabel = `${succeededNames.length} documentos analisados`;
            if (result.confidence === 'baixa') combinedConfidence = 'baixa';
            else if (
              result.confidence === 'media' &&
              combinedConfidence === 'alta'
            ) {
              combinedConfidence = 'media';
            }
          }

          if (result.summary) {
            summaries.push(
              selectedFiles.length > 1
                ? `${sf.file.name}: ${result.summary}`
                : result.summary
            );
          }

          if (result.detectedAccountBalance) {
            officialBalance = result.detectedAccountBalance;
          } else if (
            !officialBalance &&
            result.statementWithoutBalance
          ) {
            fallbackStatementWithoutBalance = result.statementWithoutBalance;
          }

          (result.items || []).forEach((it, itemIdx) => {
            mergedItems.push({
              ...it,
              tempId: `ai-f${fIdx + 1}-i${itemIdx + 1}`,
              sourceFileName: sf.file.name,
              sourceDocumentLabel: result.documentLabel,
            });
          });
        } catch (fileErr: unknown) {
          const msg =
            fileErr instanceof Error
              ? fileErr.message
              : 'Erro desconhecido ao ler o arquivo.';
          failedFiles.push(`${sf.file.name} (${msg})`);
        }
      }

      if (succeededNames.length === 0) {
        throw new Error(
          failedFiles[0] ||
            'Não foi possível analisar os arquivos selecionados. Tente novamente.'
        );
      }

      if (failedFiles.length > 0) {
        setErrorMsg(
          `Alguns arquivos não puderam ser lidos: ${failedFiles.join(' · ')}. Os demais foram analisados abaixo.`
        );
      }

      // Deterministic post-AI guard: compare every proposed item against ALL
      // confirmed transactions (not only the recent slice sent to the model)
      // to catch cross-month entries, renamed descriptions, or Liquidação matches.
      const consumedDupIds = new Set<string>();
      const guardedItems: AnalyzedReceiptItem[] = mergedItems.map((item) => {
        const normalizedDate = normalizeBrDate(item.data) || item.data;
        const baseItem =
          normalizedDate !== item.data
            ? { ...item, data: normalizedDate }
            : item;

        if (baseItem.matchDecision === 'possivel_duplicidade') {
          if (baseItem.matchedTransactionId) {
            consumedDupIds.add(baseItem.matchedTransactionId);
          }
          return baseItem;
        }

        if (baseItem.matchDecision === 'quitar_pendente') {
          return baseItem;
        }

        const dup = findDuplicateTransaction(
          {
            data: baseItem.data,
            comp: baseItem.comp,
            desc: baseItem.desc,
            tipo: baseItem.tipo,
            val: baseItem.val,
            via: baseItem.via,
          },
          transactions,
          {
            onlyConfirmed: true,
            maxDaysDiff: 2,
            valueTolerance: 0.05,
            excludeIds: consumedDupIds,
          }
        );

        if (dup) {
          consumedDupIds.add(dup.transaction.id);
          return {
            ...baseItem,
            matchDecision: 'possivel_duplicidade',
            matchedTransactionId: dup.transaction.id,
            reason: `Possível duplicidade detectada: ${dup.reason}`,
          };
        }

        return baseItem;
      });

      const combinedResult: ReceiptAnalysisResult = {
        documentType: combinedDocType,
        documentLabel: combinedDocLabel,
        summary:
          summaries.join(' ') ||
          `Foram identificados ${guardedItems.length} lançamento(s) nos ${succeededNames.length} arquivo(s) selecionado(s).`,
        confidence: combinedConfidence,
        detectedAccountBalance: officialBalance,
        statementWithoutBalance: officialBalance
          ? null
          : fallbackStatementWithoutBalance,
        items: guardedItems,
      };

      setAnalyzedFileNames(succeededNames);
      setAnalysis(combinedResult);
      setEditableItems(
        guardedItems.map((item) => ({
          included: item.matchDecision !== 'possivel_duplicidade',
          action:
            item.matchDecision === 'possivel_duplicidade'
              ? 'possivel_duplicidade'
              : item.matchDecision,
          item,
          matchedTransactionId: item.matchedTransactionId,
          matchedRecurringId: item.matchedRecurringId,
        }))
      );
      setApplyBalanceUpdate(Boolean(combinedResult.detectedAccountBalance));
      const hasStatementWithoutBal = Boolean(
        !combinedResult.detectedAccountBalance &&
          combinedResult.statementWithoutBalance
      );
      setApplyEstimatedBalance(hasStatementWithoutBal);
      setEstimatedAccountId(
        combinedResult.statementWithoutBalance?.matchedBankBalanceId ||
          '__new__'
      );
      setEstimatedBalanceOverride(null);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao analisar o comprovante. Tente novamente.'
      );
    } finally {
      setIsAnalyzing(false);
      setAnalyzeProgress(null);
    }
  };

  const updateItemState = (
    idx: number,
    updater: (prev: EditableItemState) => EditableItemState
  ) => {
    setEditableItems((list) =>
      list.map((row, i) => (i === idx ? updater(row) : row))
    );
  };

  const selectedItemsCount = editableItems.filter(
    (e) => e.included && e.action !== 'ignorar'
  ).length;

  const canConfirm =
    selectedItemsCount > 0 ||
    Boolean(applyBalanceUpdate && analysis?.detectedAccountBalance) ||
    Boolean(applyEstimatedBalance && analysis?.statementWithoutBalance);

  const handleConfirmApply = async () => {
    if (!analysis || selectedFiles.length === 0 || !canConfirm) return;
    setErrorMsg(null);
    setIsApplying(true);

    try {
      let balancePlan: ReceiptApplyPlan['updateAccountBalance'] = null;
      if (applyBalanceUpdate && analysis.detectedAccountBalance) {
        balancePlan = {
          ...analysis.detectedAccountBalance,
          isEstimated: false,
        };
      } else if (applyEstimatedBalance && analysis.statementWithoutBalance) {
        const swb = analysis.statementWithoutBalance;
        balancePlan = {
          bankName: selectedExistingAccount?.label || swb.bankName,
          entity: selectedExistingAccount?.entity || swb.entity,
          balance: resolvedEstimatedBalance,
          matchedBankBalanceId: selectedExistingAccount?.id,
          note:
            swb.note ||
            'Falta o extrato completo com o saldo da conta para confirmar o saldo real.',
          isEstimated: true,
        };
      }

      const planFileName =
        analyzedFileNames.length === 1
          ? analyzedFileNames[0]
          : analyzedFileNames.length > 1
            ? `${analyzedFileNames.length} arquivos`
            : selectedFiles[0].file.name;

      const plan: ReceiptApplyPlan = {
        fileName: planFileName,
        documentLabel: analysis.documentLabel,
        items: editableItems
          .filter((e) => e.included && e.action !== 'ignorar')
          .map((e) => ({
            item: e.item,
            action:
              e.action === 'possivel_duplicidade'
                ? 'novo_lancamento'
                : e.action,
            matchedTransactionId: e.matchedTransactionId,
            matchedRecurringId: e.matchedRecurringId,
          })),
        updateAccountBalance: balancePlan,
      };

      await onApplyPlan(plan);
      resetAll();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar na planilha. Tente novamente.'
      );
    } finally {
      setIsApplying(false);
    }
  };

  const modalTitle = analysis
    ? 'Confira o que a IA encontrou'
    : sourceTab === 'chat'
      ? 'Lançar por voz ou chat com IA'
      : sourceTab === 'manual'
        ? 'Lançamento manual e importação'
        : 'Comprovantes e lançamentos';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
              {sourceTab === 'chat' && !analysis ? (
                <MessageSquare className="w-4 h-4" />
              ) : sourceTab === 'manual' && !analysis ? (
                <PlusCircle className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {modalTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {spreadsheetTitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Isolated Visibility Toggle (affects ONLY this AI modal, never the dashboard behind it) */}
            <button
              type="button"
              onClick={() => setModalHideValues((prev) => !prev)}
              aria-pressed={!modalHideValues}
              title={
                modalHideValues
                  ? 'Mostrar valores somente nesta janela de IA'
                  : 'Ocultar valores somente nesta janela de IA'
              }
              aria-label={
                modalHideValues
                  ? 'Mostrar valores nesta janela'
                  : 'Ocultar valores nesta janela'
              }
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold border rounded-lg transition-colors shrink-0 ${
                modalHideValues
                  ? 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  : 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
              }`}
            >
              {modalHideValues ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Mostrar valores</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Ocultar valores</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleClose}
              disabled={isModalBusy}
              aria-label="Fechar janela"
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {!analysis ? (
            /* STEP 1: Select Files (Device / Drive) OR Voice/Chat Assistant */
            <div className="space-y-4">
              {/* Source Switcher: Do aparelho | Chat / Voz | Novo / Manual */}
              <div className="grid grid-cols-3 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl gap-1">
                <button
                  type="button"
                  disabled={isModalBusy}
                  onClick={() => setSourceTab('device')}
                  className={`min-h-[40px] px-2.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                    sourceTab === 'device'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">Do aparelho</span>
                </button>
                <button
                  type="button"
                  disabled={isModalBusy}
                  onClick={() => setSourceTab('chat')}
                  className={`min-h-[40px] px-2.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                    sourceTab === 'chat'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">Chat / Voz</span>
                </button>
                <button
                  type="button"
                  disabled={isModalBusy}
                  onClick={() => setSourceTab('manual')}
                  className={`min-h-[40px] px-2.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                    sourceTab === 'manual'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <PlusCircle className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="truncate">Novo / Manual</span>
                </button>
              </div>

              {sourceTab === 'chat' ? (
                <VoiceChatPanel
                  defaultMonth={defaultMonth}
                  availableMonths={availableMonths}
                  availableCategories={availableCategories}
                  availableAccounts={availableAccounts}
                  transactions={transactions}
                  recurrings={recurrings}
                  bankBalances={bankBalances}
                  hideValues={modalHideValues}
                  onRevealValues={() => setModalHideValues(false)}
                  onApplyVoicePlan={onApplyVoicePlan}
                  onBusyChange={setIsVoiceChatBusy}
                />
              ) : sourceTab === 'manual' ? (
                <div className="space-y-3">
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Prefere preencher manualmente ou importar um extrato CSV direto sem usar IA? Escolha uma opção abaixo:
                  </p>

                  <div className="grid grid-cols-1 gap-2.5">
                    {onOpenManualTransaction && (
                      <button
                        type="button"
                        onClick={() => {
                          resetAll();
                          onClose();
                          onOpenManualTransaction();
                        }}
                        className="w-full p-4 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-left flex items-center justify-between gap-3 transition-colors group"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                            <PlusCircle className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Novo lançamento manual
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                              Cadastre uma despesa, receita ou transferência escolhendo data, categoria, conta e status.
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </button>
                    )}

                    {onOpenImportCsv && (
                      <button
                        type="button"
                        onClick={() => {
                          resetAll();
                          onClose();
                          onOpenImportCsv();
                        }}
                        className="w-full p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left flex items-center justify-between gap-3 transition-colors group"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Importar extrato ou fatura (CSV direto)
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Concilia arquivos CSV do banco direto na base, com detecção automática de mês e proteção anti-duplicidade.
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </button>
                    )}

                    {onOpenNewRecurring && (
                      <button
                        type="button"
                        onClick={() => {
                          resetAll();
                          onClose();
                          onOpenNewRecurring();
                        }}
                        className="w-full p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left flex items-center justify-between gap-3 transition-colors group"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Repeat className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                              Nova conta fixa mensal
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Cadastre uma conta recorrente com dia de vencimento para aparecer todo mês em Contas do Mês.
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Selecione um ou vários arquivos (foto, print, PDF ou{' '}
                    <strong>extrato CSV</strong>) de{' '}
                    <strong>comprovante PIX</strong>, <strong>boleto</strong>,{' '}
                    <strong>fatura</strong> ou <strong>extrato bancário</strong>{' '}
                    do seu aparelho. A IA cruza com seus lançamentos para
                    identificar o que já está pago e quitar suas contas em aberto.
                  </p>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,application/pdf,.csv,.txt"
                    onChange={(e) => {
                      handleDeviceFilesPicked(e.target.files);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />

                  {/* Persistent Multi-File Selection Queue (shown across both Device and Drive tabs) */}
                  {selectedFiles.length > 0 && (
                    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 overflow-hidden">
                      <div className="px-3.5 py-2.5 border-b border-emerald-200/80 dark:border-emerald-800/50 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200 truncate">
                            {selectedFiles.length === 1
                              ? '1 arquivo selecionado para análise'
                              : `${selectedFiles.length} arquivos selecionados para análise`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearAllSelectedFiles}
                          disabled={isAnalyzing}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-900 dark:text-emerald-300 hover:underline shrink-0 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          Limpar todos
                        </button>
                      </div>

                      <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/40 max-h-44 overflow-y-auto">
                        {selectedFiles.map((sf) => (
                          <div
                            key={sf.uid}
                            className="px-3.5 py-2 flex items-center justify-between gap-2.5 bg-white/70 dark:bg-slate-900/70"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {sf.previewUrl ? (
                                <img
                                  src={sf.previewUrl}
                                  alt=""
                                  className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 object-cover shrink-0 bg-white dark:bg-slate-800"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center shrink-0">
                                  <FileText className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {sf.file.name}
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {formatFileSize(sf.file.size)} · Do aparelho
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveSelectedFile(sf.uid)}
                              disabled={isAnalyzing}
                              aria-label={`Remover ${sf.file.name}`}
                              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors shrink-0 disabled:opacity-50"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      handleDeviceFilesPicked(e.dataTransfer.files);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-colors ${
                      isDragging
                        ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                        : selectedFiles.length > 0
                          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/20 dark:bg-emerald-950/20 hover:border-indigo-400 dark:hover:border-indigo-500'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/30 dark:hover:bg-indigo-950/30'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="w-12 h-12 mx-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-400 flex items-center justify-center">
                        <Upload className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {selectedFiles.length > 0
                            ? 'Toque para adicionar mais arquivos ou arraste aqui'
                            : 'Toque para escolher um ou vários arquivos'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          Aceita foto da câmera, print (PNG/JPG/WebP), PDF ou CSV
                          até 10 MB por arquivo
                        </p>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="receipt-user-note"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Observação opcional para ajudar a IA
                    </label>
                    <input
                      id="receipt-user-note"
                      type="text"
                      value={userNote}
                      onChange={(e) => setUserNote(e.target.value)}
                      placeholder="Ex: Pagamento do aluguel, conta da empresa PJ, extrato C6..."
                      className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <p className="font-semibold text-slate-800 dark:text-slate-100">
                      O que acontece depois?
                    </p>
                    <p>
                      Nada é alterado automaticamente. Primeiro você vê tudo o
                      que a IA extraiu de cada arquivo selecionado, pode editar
                      qualquer campo e só salva na planilha quando clicar em
                      confirmar.
                    </p>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* STEP 2: Review & Edit */
            <div className="space-y-4">
              {/* Plain-Portuguese Summary Banner */}
              <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                    <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                      {analysis.documentLabel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAnalysis(null);
                      setEditableItems([]);
                      setErrorMsg(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Escolher outros arquivos
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                  {maskLocalCurrencyText(analysis.summary, modalHideValues)}
                </p>
              </div>

              {/* Optional Detected Account Balance Update (Official Balance) */}
              {analysis.detectedAccountBalance && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
                  <input
                    id="apply-detected-balance"
                    type="checkbox"
                    checked={applyBalanceUpdate}
                    onChange={(e) => setApplyBalanceUpdate(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-emerald-400 dark:border-emerald-600 text-emerald-700 focus:ring-emerald-500"
                  />
                  <label
                    htmlFor="apply-detected-balance"
                    className="flex-1 text-xs space-y-1 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Landmark className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        Confirmar saldo oficial da conta:{' '}
                        {analysis.detectedAccountBalance.bankName} (
                        {analysis.detectedAccountBalance.entity})
                      </span>
                      <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                        {fmtModalBRL(analysis.detectedAccountBalance.balance)}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">
                      {maskLocalCurrencyText(
                        analysis.detectedAccountBalance.note ||
                          'Saldo final encontrado no extrato. Ao salvar, remove qualquer pendência anterior de saldo desta conta.',
                        modalHideValues
                      )}
                    </p>
                  </label>
                </div>
              )}

              {/* Statement WITHOUT Ending Balance -> Estimated Balance Update + Pending Note */}
              {!analysis.detectedAccountBalance &&
                analysis.statementWithoutBalance && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/35 p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <input
                        id="apply-estimated-balance"
                        type="checkbox"
                        checked={applyEstimatedBalance}
                        onChange={(e) =>
                          setApplyEstimatedBalance(e.target.checked)
                        }
                        className="mt-1 h-4 w-4 rounded border-amber-500 text-amber-700 focus:ring-amber-500 shrink-0"
                      />
                      <label
                        htmlFor="apply-estimated-balance"
                        className="flex-1 text-xs space-y-1 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                          <span className="font-bold text-amber-950 dark:text-amber-200">
                            Extrato sem saldo final — atualizar saldo estimado e
                            deixar nota pendente
                          </span>
                        </div>
                        <p className="text-amber-900/90 dark:text-amber-200/85 leading-relaxed">
                          Este extrato não mostra o saldo final da conta. Vamos
                          atualizar o saldo usando os lançamentos deste extrato
                          e registrar uma <strong>nota pendente</strong>{' '}
                          avisando que ainda falta o extrato completo com o
                          saldo da conta para confirmar o valor real.
                        </p>
                      </label>
                    </div>

                    {applyEstimatedBalance && (
                      <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-semibold text-amber-950 dark:text-amber-200 mb-1">
                            Conta que receberá a atualização
                          </label>
                          <select
                            value={estimatedAccountId}
                            onChange={(e) => {
                              setEstimatedAccountId(e.target.value);
                              setEstimatedBalanceOverride(null);
                            }}
                            className="w-full min-h-[38px] px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-amber-300 dark:border-amber-700/70 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                          >
                            {bankBalances.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.label} ({b.entity}) · atual{' '}
                                {fmtModalBRL(b.value)}
                              </option>
                            ))}
                            <option value="__new__">
                              Criar nova conta:{' '}
                              {analysis.statementWithoutBalance.bankName} (
                              {analysis.statementWithoutBalance.entity})
                            </option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-amber-950 dark:text-amber-200 mb-1">
                            Saldo estimado após este extrato (R$)
                          </label>
                          {modalHideValues ? (
                            <button
                              type="button"
                              onClick={() => setModalHideValues(false)}
                              className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700/70 hover:border-amber-500 rounded-lg inline-flex items-center justify-between gap-2"
                            >
                              <span>{HIDDEN_VALUE_MASK}</span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-sans font-semibold text-indigo-700 dark:text-indigo-400">
                                <Eye className="w-3.5 h-3.5" />
                                Mostrar
                              </span>
                            </button>
                          ) : (
                            <input
                              type="number"
                              step="0.01"
                              value={
                                estimatedBalanceOverride !== null
                                  ? estimatedBalanceOverride
                                  : computedEstimatedBalance
                              }
                              onChange={(e) =>
                                setEstimatedBalanceOverride(e.target.value)
                              }
                              className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono font-bold tabular-nums bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-amber-300 dark:border-amber-700/70 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                            />
                          )}
                          <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 mt-1 font-mono tabular-nums">
                            {selectedExistingAccount
                              ? `Anterior ${fmtModalBRL(selectedExistingAccount.value)} `
                              : `Base ${fmtModalBRL(0)} `}
                            {statementNetDelta >= 0
                              ? `+ ${fmtModalBRL(statementNetDelta)}`
                              : `- ${fmtModalBRL(Math.abs(statementNetDelta))}`}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {/* Extracted Items */}
              {editableItems.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-6 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Nenhum lançamento financeiro foi encontrado nos arquivos.
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Tente enviar uma foto mais nítida ou o PDF original do
                    comprovante ou extrato.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {editableItems.length > 1 && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Conciliação do extrato ({editableItems.length} itens):
                      </span>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          {
                            editableItems.filter(
                              (e) =>
                                e.included &&
                                (e.action === 'quitar_pendente' ||
                                  e.action === 'quitar_recorrente')
                            ).length
                          }{' '}
                          para quitar
                        </span>
                        <span className="text-indigo-700 dark:text-indigo-400">
                          {
                            editableItems.filter(
                              (e) => e.included && e.action === 'novo_lancamento'
                            ).length
                          }{' '}
                          novos
                        </span>
                        <span className="text-amber-700 dark:text-amber-400">
                          {
                            editableItems.filter(
                              (e) =>
                                !e.included || e.action === 'possivel_duplicidade'
                            ).length
                          }{' '}
                          já pagos / ignorados
                        </span>
                      </div>
                    </div>
                  )}
                  {editableItems.map((entry, idx) => {
                    const meta = getActionMeta(entry.action);
                    const matchedPendingTx = entry.matchedTransactionId
                      ? txById.get(entry.matchedTransactionId)
                      : undefined;
                    const matchedRec = entry.matchedRecurringId
                      ? recById.get(entry.matchedRecurringId)
                      : undefined;

                    return (
                      <div
                        key={entry.item.tempId}
                        className={`rounded-xl border p-4 space-y-3 transition-opacity ${
                          entry.included && entry.action !== 'ignorar'
                            ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 opacity-70'
                        }`}
                      >
                        {/* Item Header: Checkbox + Action Selector + Amount */}
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={
                                entry.included && entry.action !== 'ignorar'
                              }
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateItemState(idx, (prev) => ({
                                  ...prev,
                                  included: checked,
                                  action:
                                    checked && prev.action === 'ignorar'
                                      ? 'novo_lancamento'
                                      : prev.action,
                                }));
                              }}
                              aria-label={`Incluir ${entry.item.desc}`}
                              className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-700 focus:ring-indigo-500 shrink-0"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${meta.accentClass}`}
                                >
                                  {entry.action === 'quitar_pendente' && (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  {entry.action === 'quitar_recorrente' && (
                                    <Repeat className="w-3 h-3" />
                                  )}
                                  {entry.action === 'novo_lancamento' && (
                                    <PlusCircle className="w-3 h-3" />
                                  )}
                                  {entry.action === 'possivel_duplicidade' && (
                                    <AlertTriangle className="w-3 h-3" />
                                  )}
                                  {meta.label}
                                </span>
                                {analyzedFileNames.length > 1 &&
                                  entry.item.sourceFileName && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 max-w-[200px] truncate">
                                      <FileText className="w-2.5 h-2.5 shrink-0" />
                                      <span className="truncate">
                                        {entry.item.sourceFileName}
                                      </span>
                                    </span>
                                  )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                {maskLocalCurrencyText(
                                  entry.item.reason,
                                  modalHideValues
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="sm:text-right shrink-0 pl-6 sm:pl-0">
                            <p
                              className={`text-base font-bold font-mono tabular-nums ${
                                entry.item.tipo === 'Receita'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {entry.item.tipo === 'Receita' ? '+' : '-'}
                              {fmtModalBRL(entry.item.val)}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {entry.item.data} · {entry.item.comp}
                            </p>
                          </div>
                        </div>

                        {/* Action Selector Row */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                              O que fazer com este item?
                            </label>
                            <select
                              value={
                                !entry.included ? 'ignorar' : entry.action
                              }
                              onChange={(e) => {
                                const next = e.target.value as
                                  | ReceiptMatchDecision
                                  | 'ignorar';
                                updateItemState(idx, (prev) => ({
                                  ...prev,
                                  included: next !== 'ignorar',
                                  action: next,
                                  matchedTransactionId:
                                    next === 'quitar_pendente'
                                      ? prev.matchedTransactionId ||
                                        pendingTransactions[0]?.id
                                      : undefined,
                                  matchedRecurringId:
                                    next === 'quitar_recorrente'
                                      ? prev.matchedRecurringId ||
                                        recurrings[0]?.id
                                      : undefined,
                                }));
                              }}
                              className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                              {pendingTransactions.length > 0 && (
                                <option value="quitar_pendente">
                                  Quitar conta prevista em aberto
                                </option>
                              )}
                              {recurrings.length > 0 && (
                                <option value="quitar_recorrente">
                                  Registrar pagamento de conta fixa
                                </option>
                              )}
                              <option value="novo_lancamento">
                                Adicionar como lançamento novo
                              </option>
                              <option value="ignorar">
                                Ignorar (não alterar planilha)
                              </option>
                            </select>
                          </div>

                          {entry.included &&
                            entry.action === 'quitar_pendente' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                                  Conta em aberto que será quitada
                                </label>
                                <select
                                  value={entry.matchedTransactionId || ''}
                                  onChange={(e) =>
                                    updateItemState(idx, (prev) => ({
                                      ...prev,
                                      matchedTransactionId: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-emerald-50/40 dark:bg-emerald-950/40 text-slate-900 dark:text-slate-100 border border-emerald-300 dark:border-emerald-700/70 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                >
                                  {pendingTransactions.map((pt) => (
                                    <option key={pt.id} value={pt.id}>
                                      {pt.desc} · {fmtModalBRL(pt.val)} (
                                      {pt.comp})
                                    </option>
                                  ))}
                                </select>
                                {matchedPendingTx && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                    Linha {matchedPendingTx.sheetRowNumber} ·
                                    Status atual: {matchedPendingTx.status}
                                  </p>
                                )}
                              </div>
                            )}

                          {entry.included &&
                            entry.action === 'quitar_recorrente' && (
                              <div>
                                <label className="block text-[11px] font-semibold text-indigo-700 dark:text-indigo-400 mb-1">
                                  Conta fixa correspondente
                                </label>
                                <select
                                  value={entry.matchedRecurringId || ''}
                                  onChange={(e) =>
                                    updateItemState(idx, (prev) => ({
                                      ...prev,
                                      matchedRecurringId: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-indigo-50/40 dark:bg-indigo-950/40 text-slate-900 dark:text-slate-100 border border-indigo-300 dark:border-indigo-700/70 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                  {recurrings.map((rc) => (
                                    <option key={rc.id} value={rc.id}>
                                      {rc.desc} · {fmtModalBRL(rc.val)}
                                    </option>
                                  ))}
                                </select>
                                {matchedRec && (
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                    Previsto todo mês ({matchedRec.cat})
                                  </p>
                                )}
                              </div>
                            )}
                        </div>

                        {/* Editable Fields */}
                        {entry.included && entry.action !== 'ignorar' && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                            <div className="col-span-2">
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Descrição
                              </label>
                              <input
                                type="text"
                                value={entry.item.desc}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, desc: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Valor (R$)
                              </label>
                              {modalHideValues ? (
                                <button
                                  type="button"
                                  onClick={() => setModalHideValues(false)}
                                  title="Mostrar valores nesta janela para conferir ou editar"
                                  className="w-full min-h-[34px] px-2.5 py-2 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-lg inline-flex items-center justify-between gap-1"
                                >
                                  <span>{HIDDEN_VALUE_MASK}</span>
                                  <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                </button>
                              ) : (
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={entry.item.val}
                                  onChange={(e) =>
                                    updateItemState(idx, (prev) => ({
                                      ...prev,
                                      item: {
                                        ...prev.item,
                                        val: Math.max(
                                          0,
                                          Number(e.target.value) || 0
                                        ),
                                      },
                                    }))
                                  }
                                  className="w-full px-2.5 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              )}
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Data
                              </label>
                              <input
                                type="text"
                                value={entry.item.data}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, data: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Mês (Competência)
                              </label>
                              <input
                                type="text"
                                list="receipt-months-list"
                                value={entry.item.comp}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, comp: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Tipo
                              </label>
                              <select
                                value={entry.item.tipo}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: {
                                      ...prev.item,
                                      tipo: e.target.value as TransactionType,
                                    },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value="Despesa">Despesa (Saída)</option>
                                <option value="Receita">
                                  Receita (Entrada)
                                </option>
                                <option value="Liquidação">
                                  Liquidação / Fatura
                                </option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Categoria
                              </label>
                              <input
                                type="text"
                                list="receipt-categories-list"
                                value={entry.item.cat}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, cat: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Conta / Cartão
                              </label>
                              <input
                                type="text"
                                list="receipt-accounts-list"
                                value={entry.item.via}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, via: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Esfera
                              </label>
                              <select
                                value={entry.item.ent}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: {
                                      ...prev.item,
                                      ent: e.target.value as EntityType,
                                    },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value="PF">PF (Pessoal)</option>
                                <option value="PJ">PJ (Empresa)</option>
                                <option value="Neutra">Neutra</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Status
                              </label>
                              <select
                                value={entry.item.status}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: {
                                      ...prev.item,
                                      status: e.target.value as
                                        | 'Confirmado'
                                        | 'Pendente',
                                    },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value="Confirmado">
                                  Pago / Confirmado
                                </option>
                                <option value="Pendente">
                                  A vencer / Pendente
                                </option>
                              </select>
                            </div>

                            <div className="col-span-2">
                              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                                Observação
                              </label>
                              <input
                                type="text"
                                value={entry.item.obs}
                                onChange={(e) =>
                                  updateItemState(idx, (prev) => ({
                                    ...prev,
                                    item: { ...prev.item, obs: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <datalist id="receipt-months-list">
                    {availableMonths.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <datalist id="receipt-categories-list">
                    {availableCategories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  <datalist id="receipt-accounts-list">
                    {availableAccounts.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleClose}
            disabled={isModalBusy}
            className="min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 rounded-xl transition-colors"
          >
            {(sourceTab === 'chat' || sourceTab === 'manual') && !analysis
              ? 'Fechar'
              : 'Cancelar'}
          </button>

          {!analysis ? (
            sourceTab !== 'chat' && sourceTab !== 'manual' && (
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={selectedFiles.length === 0 || isAnalyzing}
                className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {analyzeProgress && analyzeProgress.total > 1
                        ? `Analisando ${analyzeProgress.current} de ${analyzeProgress.total}...`
                        : 'Analisando comprovante...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      Analisar com IA
                      {selectedFiles.length > 1
                        ? ` (${selectedFiles.length} arquivos)`
                        : ''}
                    </span>
                  </>
                )}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={handleConfirmApply}
              disabled={!canConfirm || isApplying}
              className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-50 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isApplying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Atualizando planilha...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    Confirmar e atualizar planilha
                    {selectedItemsCount > 0 ? ` (${selectedItemsCount})` : ''}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
