import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Loader2,
  Lock,
  Upload,
  X,
} from 'lucide-react';
import {
  DetectedSheetSchema,
  SheetTabData,
  Transaction,
  TransactionType,
} from '../types/finance';
import { ENUM_LABELS } from '../utils/financeEnums';
import {
  fmtBRL,
  normalizeText,
  parseBRL,
} from '../utils/format';
import {
  deriveMonthCompFromDate,
  findDuplicateTransaction,
} from '../utils/deduplication';
import { buildTransactionRowPreview } from '../utils/tablePreview';

export interface ParsedCsvRow {
  data: string;
  desc: string;
  tipo: TransactionType;
  val: number;
  cat: string;
}

export interface CsvReconciliationPlan {
  tabTitle: string;
  comp: string;
  viaLabel: string;
  conversions: Array<{
    existing: Transaction;
    updatedValues: Array<string | number>;
    csvDesc: string;
  }>;
  additions: Array<{
    previewDesc: string;
    data: string;
    tipo: TransactionType;
    val: number;
    values: Array<string | number>;
  }>;
  skippedCount: number;
}

interface ImportCsvModalProps {
  isOpen: boolean;
  onClose: () => void;
  spreadsheetTitle: string;
  currentUserLabel: string;
  availableMonths: string[];
  availableTabs: SheetTabData[];
  lancamentosSchema?: DetectedSheetSchema;
  existingTransactions: Transaction[];
  onConfirmReconcile: (plan: CsvReconciliationPlan) => Promise<void>;
}

function splitCsvLine(line: string, sep: string): string[] {
  const cols: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let j = 0; j < line.length; j++) {
    const ch = line[j];
    if (ch === '"') {
      if (inQuotes && line[j + 1] === '"') {
        current += '"';
        j++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      cols.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cols.push(current.trim());
  return cols;
}

function detectDelimiter(line: string): string {
  const counts: Array<{ sep: string; count: number }> = [
    { sep: ';', count: 0 },
    { sep: ',', count: 0 },
    { sep: '\t', count: 0 },
  ];
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      for (const c of counts) {
        if (ch === c.sep) c.count++;
      }
    }
  }
  counts.sort((a, b) => b.count - a.count);
  return counts[0].count > 0 ? counts[0].sep : ',';
}

function isExcludedAmountHeader(normHeader: string): boolean {
  return (
    normHeader.includes('saldo') ||
    normHeader.includes('us$') ||
    normHeader.includes('usd') ||
    normHeader.includes('dolar') ||
    normHeader.includes('cotacao') ||
    normHeader.includes('docto') ||
    normHeader.includes('documento') ||
    normHeader.includes('nsu') ||
    normHeader.includes('identificador') ||
    normHeader.includes('autenticacao') ||
    normHeader.includes('final') ||
    normHeader.includes('parcela') ||
    normHeader.includes('cpf') ||
    normHeader.includes('cnpj') ||
    normHeader.includes('agencia') ||
    normHeader.includes('limite') ||
    normHeader === 'id'
  );
}

function isCsvSummaryRow(desc: string, firstCol: string): boolean {
  const joined = normalizeText(`${firstCol} ${desc}`);
  if (!joined) return true;
  if (
    joined.includes('saldo anterior') ||
    joined.includes('saldo do dia') ||
    joined.includes('saldo final') ||
    joined.includes('saldo total') ||
    joined.includes('saldo disponivel') ||
    joined.includes('saldo bloqueado') ||
    joined.includes('saldo atual') ||
    joined.includes('s a l d o') ||
    joined.includes('total do periodo') ||
    joined.includes('total geral') ||
    joined.includes('total da fatura') ||
    joined.includes('subtotal') ||
    joined.includes('lancamentos futuros')
  ) {
    return true;
  }
  const normDesc = normalizeText(desc);
  return (
    normDesc === 'total' ||
    normDesc === 'saldo' ||
    normDesc === 'resumo' ||
    normDesc.startsWith('total ') ||
    normDesc.startsWith('total:')
  );
}

function normalizeCsvDate(raw: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[3].padStart(2, '0')}/${isoMatch[2].padStart(2, '0')}/${isoMatch[1]}`;
  }
  const brMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (brMatch) {
    const year =
      brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3];
    return `${brMatch[1].padStart(2, '0')}/${brMatch[2].padStart(2, '0')}/${year}`;
  }
  return null;
}

function isStrictMoneyCell(raw: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (/^\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?$/.test(s)) return false;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  if (/%/.test(s)) return false;
  return /^(?:\(\s*)?[+-]?\s*(?:R\$\s*)?[+-]?\s*(?:\d{1,3}(?:\.\d{3})*,\d{1,2}|\d+,\d{1,2}|\d{1,3}(?:,\d{3})*\.\d{1,2}|\d+\.\d{1,2})(?:\s*\))?$/.test(
    s
  );
}

export function parseCsvText(text: string): ParsedCsvRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  // 1. Scan up to the first 30 lines to locate the true column header row (skipping bank metadata preambles)
  let headerIdx = -1;
  let sep = ';';
  let cData = -1;
  let cDesc = -1;
  let cDescFallback = -1;
  let cEntrada = -1;
  let cSaida = -1;
  let cVal = -1;
  let cTipo = -1;
  let isCreditCardCsv = false;

  const scanLimit = Math.min(lines.length, 30);
  for (let i = 0; i < scanLimit; i++) {
    const candidateSep = detectDelimiter(lines[i]);
    const rawHeaders = splitCsvLine(lines[i], candidateSep);
    if (rawHeaders.length < 2) continue;

    const normHeaders = rawHeaders.map((h) => normalizeText(h));
    let fData = -1;
    let fDesc = -1;
    let fDescAlt = -1;
    let fEnt = -1;
    let fSai = -1;
    let fValBrl = -1;
    let fValGen = -1;
    let fTipo = -1;
    let cardSignals = 0;

    normHeaders.forEach((h, idx) => {
      if (!h) return;
      if (
        h.includes('final do cartao') ||
        h.includes('parcela') ||
        h.includes('valor (em us$)') ||
        h.includes('valor em us')
      ) {
        cardSignals++;
      }

      const isDateHeader =
        h === 'data' ||
        h === 'dt' ||
        h.startsWith('data ') ||
        h.includes('data lanc') ||
        h.includes('data compr') ||
        h.includes('data mov') ||
        h === 'date';

      if (fData < 0 && isDateHeader) {
        fData = idx;
      }

      if (isDateHeader) {
        return;
      }

      const isPrimaryDescHeader =
        h.includes('descricao') ||
        h.includes('historico') ||
        h.includes('estabelecimento') ||
        h === 'lancamento' ||
        h === 'titulo' ||
        h === 'memo' ||
        h === 'description';

      if (fDesc < 0 && isPrimaryDescHeader) {
        fDesc = idx;
      } else if (
        fDescAlt < 0 &&
        (isPrimaryDescHeader ||
          h.includes('detalhe') ||
          h.includes('favorecido') ||
          h.includes('beneficiario') ||
          h === 'nome')
      ) {
        fDescAlt = idx;
      }

      if (
        fTipo < 0 &&
        (h === 'd/c' ||
          h === 'dc' ||
          h === 'tipo' ||
          h === 'natureza' ||
          h === 'operacao' ||
          h === 'movimento')
      ) {
        fTipo = idx;
      }

      if (!isExcludedAmountHeader(h)) {
        if (
          fEnt < 0 &&
          (h.includes('entrada') ||
            h === 'credito' ||
            h.includes('valor credito') ||
            h.includes('creditos'))
        ) {
          fEnt = idx;
        }
        if (
          fSai < 0 &&
          (h.includes('saida') ||
            h === 'debito' ||
            h.includes('valor debito') ||
            h.includes('debitos'))
        ) {
          fSai = idx;
        }
        if (
          fValBrl < 0 &&
          ((h.includes('valor') && (h.includes('r$') || h.includes('brl') || h.includes('em r'))) ||
            h === 'valor (r$)' ||
            h === 'valor r$')
        ) {
          fValBrl = idx;
        } else if (
          fValGen < 0 &&
          (h === 'valor' ||
            h.startsWith('valor ') ||
            h === 'quantia' ||
            h === 'montante' ||
            h === 'amount')
        ) {
          fValGen = idx;
        }
      }
    });

    const chosenVal = fValBrl >= 0 ? fValBrl : fValGen;
    const hasAmountCol = chosenVal >= 0 || fEnt >= 0 || fSai >= 0;
    if (fData >= 0 && hasAmountCol) {
      headerIdx = i;
      sep = candidateSep;
      cData = fData;
      cDesc = fDesc >= 0 ? fDesc : fDescAlt;
      cDescFallback = fDescAlt >= 0 && fDescAlt !== cDesc ? fDescAlt : -1;
      cEntrada = fEnt;
      cSaida = fSai;
      cVal = chosenVal;
      cTipo = fTipo;
      isCreditCardCsv = cardSignals > 0;
      break;
    }
  }

  // 2. Conservative fallback only when CSV has no recognizable header row
  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  if (headerIdx < 0) {
    sep = detectDelimiter(lines[0]);
    for (let i = 0; i < Math.min(lines.length, 15); i++) {
      const cols = splitCsvLine(lines[i], sep);
      if (cols.length < 3) continue;
      const dateCol = cols.findIndex((c) => normalizeCsvDate(c) !== null);
      if (dateCol < 0) continue;
      // Pick the first strict monetary column (avoiding trailing Saldo column when 2 money cols exist)
      const moneyCols = cols
        .map((c, idx) => ({ idx, ok: isStrictMoneyCell(c) }))
        .filter((x) => x.ok && x.idx !== dateCol)
        .map((x) => x.idx);
      if (moneyCols.length === 0) continue;

      cData = dateCol;
      cVal = moneyCols[0];
      cDesc = cols.findIndex(
        (c, idx) =>
          idx !== cData &&
          idx !== cVal &&
          /[a-zA-ZÀ-ÿ]{3,}/.test(c) &&
          !isStrictMoneyCell(c)
      );
      break;
    }
  }

  if (cData < 0 || (cVal < 0 && cEntrada < 0 && cSaida < 0)) {
    return [];
  }

  const out: ParsedCsvRow[] = [];

  for (let i = startRow; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], sep);
    if (cols.length < 2) continue;

    const rawDate = cols[cData] || '';
    const parsedDate = normalizeCsvDate(rawDate);
    if (!parsedDate) continue;

    const primaryDesc = (cDesc >= 0 ? cols[cDesc] || '' : '')
      .replace(/\s+/g, ' ')
      .trim();
    const altDesc = (cDescFallback >= 0 ? cols[cDescFallback] || '' : '')
      .replace(/\s+/g, ' ')
      .trim();
    const normPrimary = normalizeText(primaryDesc);
    const normAlt = normalizeText(altDesc);
    const isGenericPrimary =
      Boolean(altDesc) &&
      (normPrimary === 'debito de cartao' ||
        normPrimary === 'compra no debito' ||
        normPrimary === 'compra debito' ||
        normPrimary === 'pagamento de boleto' ||
        normPrimary === 'transf enviada pix' ||
        normPrimary === 'transf recebida pix');
    const isRedundantAlt =
      !altDesc ||
      normPrimary === normAlt ||
      normPrimary.includes(normAlt) ||
      (normPrimary.startsWith('pix ') &&
        (normAlt === 'transf enviada pix' ||
          normAlt === 'transf recebida pix'));
    const desc = isGenericPrimary
      ? altDesc
      : primaryDesc && !isRedundantAlt
        ? `${primaryDesc} - ${altDesc}`
        : primaryDesc || altDesc || '';

    if (isCsvSummaryRow(desc, cols[0] || '')) continue;

    let signedNum = 0;
    if (cEntrada >= 0 || cSaida >= 0) {
      const ent = cEntrada >= 0 ? Math.abs(parseBRL(cols[cEntrada] || '')) : 0;
      const sai = cSaida >= 0 ? Math.abs(parseBRL(cols[cSaida] || '')) : 0;
      if (ent > 0 && sai === 0) {
        signedNum = ent;
      } else if (sai > 0 && ent === 0) {
        signedNum = -sai;
      } else if (ent !== 0 || sai !== 0) {
        signedNum = ent - sai;
      }
    } else if (cVal >= 0) {
      const rawValCell = cols[cVal] || '';
      if (!rawValCell.trim()) continue;
      const rawNum = parseBRL(rawValCell);
      if (!Number.isFinite(rawNum) || rawNum === 0) continue;

      if (cTipo >= 0 && cols[cTipo]) {
        const tipoNorm = normalizeText(cols[cTipo]);
        if (
          tipoNorm === 'd' ||
          tipoNorm.includes('debito') ||
          tipoNorm.includes('saida') ||
          tipoNorm.includes('despesa') ||
          tipoNorm.includes('compra')
        ) {
          signedNum = -Math.abs(rawNum);
        } else if (
          tipoNorm === 'c' ||
          tipoNorm.includes('credito') ||
          tipoNorm.includes('entrada') ||
          tipoNorm.includes('receita')
        ) {
          signedNum = Math.abs(rawNum);
        } else {
          signedNum = isCreditCardCsv ? -rawNum : rawNum;
        }
      } else {
        // In credit card CSVs (e.g. C6 Cartão), positive amounts are purchases (Despesa) and negative are refunds/payments
        signedNum = isCreditCardCsv ? -rawNum : rawNum;
      }
    }

    if (!Number.isFinite(signedNum) || signedNum === 0) continue;

    out.push({
      data: parsedDate,
      desc: desc || 'Lançamento CSV',
      tipo: signedNum < 0 ? 'Despesa' : 'Receita',
      val: Number(Math.abs(signedNum).toFixed(2)),
      cat: 'Outros',
    });
  }

  return out;
}

export const ImportCsvModal: React.FC<ImportCsvModalProps> = ({
  isOpen,
  onClose,
  spreadsheetTitle,
  currentUserLabel,
  availableMonths,
  availableTabs,
  lancamentosSchema,
  existingTransactions,
  onConfirmReconcile,
}) => {
  const monthOptions = useMemo(() => {
    const set = new Set<string>(availableMonths);
    if (set.size === 0) {
      const today = new Date();
      const m = today.toLocaleDateString('pt-BR', {
        month: 'long',
        year: 'numeric',
      });
      set.add(m.replace(' de ', '/').toLowerCase());
    }
    return Array.from(set);
  }, [availableMonths]);

  const viaOptions = useMemo(
    () =>
      Object.entries(ENUM_LABELS.via).map(([key, label]) => ({
        key,
        label,
      })),
    []
  );

  const [comp, setComp] = useState(monthOptions[0] || '');
  const [autoCompByDate, setAutoCompByDate] = useState(true);
  const [viaKey, setViaKey] = useState('CONTA_C6');
  const [fileName, setFileName] = useState<string>('');
  const [parsedRows, setParsedRows] = useState<ParsedCsvRow[]>([]);
  const [step, setStep] = useState<'upload' | 'confirm'>('upload');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetTabTitle =
    lancamentosSchema?.tabTitle || availableTabs[0]?.title || 'Lançamentos';

  const rawTabRows = useMemo(() => {
    const tab = availableTabs.find((t) => t.title === targetTabTitle);
    return tab?.rows || [];
  }, [availableTabs, targetTabTitle]);

  const reconciliationPlan = useMemo<CsvReconciliationPlan | null>(() => {
    if (parsedRows.length === 0) return null;

    const fallbackComp = comp || monthOptions[0] || '';
    const viaLabel = ENUM_LABELS.via[viaKey] || viaKey;

    const conversions: CsvReconciliationPlan['conversions'] = [];
    const additions: CsvReconciliationPlan['additions'] = [];
    let skippedCount = 0;

    // Consume each existing transaction ID at most once so two genuine identical-value
    // rows on the same day don't collide against the same single existing entry.
    const consumedExistingIds = new Set<string>();
    const detectedComps = new Set<string>();

    for (const row of parsedRows) {
      const rowComp = autoCompByDate
        ? deriveMonthCompFromDate(row.data, monthOptions, fallbackComp)
        : fallbackComp;
      if (rowComp) detectedComps.add(rowComp);

      // 1. Check if there is already a confirmed EXPORTADO transaction (across any month,
      // matching date ±2d, value ±0.05, compatible direction including Liquidação, even if renamed)
      const exportDup = findDuplicateTransaction(
        {
          data: row.data,
          comp: rowComp,
          desc: row.desc,
          tipo: row.tipo,
          val: row.val,
          via: viaLabel,
        },
        existingTransactions,
        {
          onlyOrigem: 'EXPORTADO',
          maxDaysDiff: 2,
          valueTolerance: 0.05,
          excludeIds: consumedExistingIds,
        }
      );

      if (exportDup) {
        consumedExistingIds.add(exportDup.transaction.id);
        skippedCount++;
        continue;
      }

      // 2. Check if there is a MANUAL transaction matching date/value/direction across months.
      // If it's already Confirmed with matching data, reconcile in place (MANUAL -> EXPORTADO)
      // preserving the user's custom description, category, and competence month.
      const manualMatch = findDuplicateTransaction(
        {
          data: row.data,
          comp: rowComp,
          desc: row.desc,
          tipo: row.tipo,
          val: row.val,
          via: viaLabel,
        },
        existingTransactions,
        {
          onlyOrigem: 'MANUAL',
          maxDaysDiff: 2,
          valueTolerance: 0.05,
          excludeIds: consumedExistingIds,
        }
      );

      if (manualMatch) {
        const existingTx = manualMatch.transaction;
        consumedExistingIds.add(existingTx.id);
        const existingRaw = rawTabRows[existingTx.sheetRowNumber - 1];
        const baseCleanObs = existingTx.obsLimpa ?? existingTx.obs ?? '';
        const nextObs = baseCleanObs
          ? baseCleanObs.includes('[Conciliado CSV]')
            ? baseCleanObs
            : `${baseCleanObs} [Conciliado CSV]`
          : '[Conciliado CSV]';

        const built = buildTransactionRowPreview(
          lancamentosSchema,
          {
            data: existingTx.data || row.data,
            comp: existingTx.comp || rowComp,
            desc: existingTx.desc,
            tipo: existingTx.tipo,
            cat: existingTx.cat,
            val: existingTx.val,
            ent: existingTx.ent,
            via: existingTx.via || viaLabel,
            status: 'Confirmado',
            origem: 'EXPORTADO',
            obs: nextObs,
            usuario: currentUserLabel,
            existingAutor: existingTx.autor,
            auditMode: 'edit',
          },
          existingRaw
        );

        conversions.push({
          existing: existingTx,
          updatedValues: built.values,
          csvDesc: row.desc,
        });
        continue;
      }

      // 3. New EXPORTADO entry using the row's own competence month
      const builtNew = buildTransactionRowPreview(lancamentosSchema, {
        data: row.data,
        comp: rowComp,
        desc: row.desc,
        tipo: row.tipo,
        cat: row.cat,
        val: row.val,
        ent: viaKey === 'CONTA_PJ' ? 'PJ' : 'PF',
        via: viaLabel,
        status: 'Confirmado',
        origem: 'EXPORTADO',
        obs: 'Importado via CSV',
        usuario: currentUserLabel,
        auditMode: 'create',
      });

      additions.push({
        previewDesc: row.desc,
        data: row.data,
        tipo: row.tipo,
        val: row.val,
        values: builtNew.values,
      });
    }

    const compSummary = autoCompByDate
      ? Array.from(detectedComps).join(', ') || fallbackComp
      : fallbackComp;

    return {
      tabTitle: targetTabTitle,
      comp: compSummary,
      viaLabel,
      conversions,
      additions,
      skippedCount,
    };
  }, [
    parsedRows,
    comp,
    autoCompByDate,
    monthOptions,
    viaKey,
    existingTransactions,
    rawTabRows,
    lancamentosSchema,
    targetTabTitle,
    currentUserLabel,
  ]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep('upload');
    setError(null);
    setFileName('');
    setParsedRows([]);
    onClose();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) {
      setFileName('');
      setParsedRows([]);
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const buffer = ev.target?.result;
      let content = '';
      if (buffer instanceof ArrayBuffer) {
        const bytes = new Uint8Array(buffer);
        const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        content = utf8.includes('\uFFFD')
          ? new TextDecoder('iso-8859-1').decode(bytes)
          : utf8;
      } else {
        content = String(buffer || '');
      }
      const rows = parseCsvText(content);
      if (rows.length === 0) {
        setError(
          'Não foi possível identificar lançamentos válidos neste CSV. Verifique se há cabeçalho e colunas de data, descrição e valor.'
        );
        setParsedRows([]);
        return;
      }
      setParsedRows(rows);
    };
    reader.onerror = () => {
      setError('Falha ao ler o arquivo CSV selecionado.');
    };
    reader.readAsArrayBuffer(file);
  };

  const isDbMode = /sqlite|postgresql|banco de dados/i.test(spreadsheetTitle);

  const handleConfirmApply = async () => {
    if (!reconciliationPlan) return;
    setSubmitting(true);
    setError(null);
    try {
      await onConfirmReconcile(reconciliationPlan);
      resetAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isDbMode
            ? 'Erro ao gravar conciliação CSV no banco de dados.'
            : 'Erro ao gravar conciliação CSV no Google Sheets.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-csv-title"
        className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="import-csv-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              {step === 'confirm'
                ? isDbMode
                  ? 'Confirmar conciliação CSV no banco de dados'
                  : 'Confirmar conciliação CSV na planilha'
                : 'Importar Extrato ou Fatura (CSV)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isDbMode ? 'Base ativa:' : 'Planilha:'} {spreadsheetTitle} ·{' '}
              {isDbMode ? 'Tabela:' : 'Aba:'} {targetTabTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={submitting}
            aria-label="Fechar"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 space-y-4">
          {step === 'upload' ? (
            <>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Regra de conciliação automática (proteção anti-duplicidade)
                </p>
                <p>
                  • Compara data (±2 dias) e valor em <strong>todos os meses</strong>{' '}
                  para evitar duplicar lançamentos renomeados, transferências ou
                  itens do mês anterior.
                </p>
                <p>
                  • Se já existir um lançamento <strong>Manual</strong>{' '}
                  compatível, ele é convertido para <strong>Exportado</strong>{' '}
                  mantendo sua descrição e categoria.
                </p>
                <p>
                  • Se já existir como <strong>Exportado</strong>, o duplicado é
                  ignorado automaticamente.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Competência do arquivo
                  </label>
                  <input
                    type="text"
                    list="csv-comp-options"
                    value={comp}
                    onChange={(e) => setComp(e.target.value)}
                    disabled={autoCompByDate}
                    placeholder="dezembro/2026"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  />
                  <datalist id="csv-comp-options">
                    {monthOptions.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCompByDate}
                      onChange={(e) => setAutoCompByDate(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
                    />
                    Definir mês automaticamente pela data de cada linha
                  </label>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Conta / Cartão (ENUM)
                  </label>
                  <select
                    value={viaKey}
                    onChange={(e) => setViaKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-600 dark:focus:ring-indigo-500"
                  >
                    {viaOptions.map((v) => (
                      <option key={v.key} value={v.key}>
                        {v.label} ({v.key})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Arquivo CSV (C6 Bank, Nubank ou Santander)
                </label>
                <label className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-xl p-6 cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-800/40">
                  <Upload className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {fileName || 'Clique para selecionar um arquivo .csv'}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Suporta separador vírgula (,) ou ponto e vírgula (;)
                  </span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              </div>

              {parsedRows.length > 0 && reconciliationPlan && (
                <div className="p-3.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-xs text-slate-800 dark:text-indigo-200 space-y-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileSpreadsheet className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                    <span className="truncate">
                      <strong>{parsedRows.length}</strong> linhas lidas:{' '}
                      <strong>{reconciliationPlan.conversions.length}</strong>{' '}
                      conversão(ões) ·{' '}
                      <strong>{reconciliationPlan.additions.length}</strong>{' '}
                      novo(s) ·{' '}
                      <strong>{reconciliationPlan.skippedCount}</strong>{' '}
                      duplicado(s)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6 text-[11px] font-mono tabular-nums">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Entradas:{' '}
                      {fmtBRL(
                        parsedRows
                          .filter((r) => r.tipo === 'Receita')
                          .reduce((s, r) => s + r.val, 0)
                      )}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400">
                      Saídas:{' '}
                      {fmtBRL(
                        parsedRows
                          .filter((r) => r.tipo === 'Despesa')
                          .reduce((s, r) => s + r.val, 0)
                      )}
                    </span>
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800/60 text-xs text-red-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={resetAndClose}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!reconciliationPlan}
                  onClick={() => setStep('confirm')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-lg transition-colors"
                >
                  Revisar conciliação
                </button>
              </div>
            </>
          ) : (
            reconciliationPlan && (
              <>
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      {isDbMode
                        ? `Confirme as alterações que serão gravadas na tabela "${reconciliationPlan.tabTitle}" do banco de dados.`
                        : `Confirme as alterações que serão gravadas na aba "${reconciliationPlan.tabTitle}" do Google Sheets.`}
                    </p>
                    <p>
                      Competência: <strong>{reconciliationPlan.comp}</strong> ·
                      Conta/Cartão:{' '}
                      <strong>{reconciliationPlan.viaLabel}</strong>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Manual → Exportado
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 mt-0.5">
                      {reconciliationPlan.conversions.length}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Novos Exportados
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {reconciliationPlan.additions.length}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Duplicados ignorados
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                      {reconciliationPlan.skippedCount}
                    </p>
                  </div>
                </div>

                {(reconciliationPlan.conversions.length > 0 ||
                  reconciliationPlan.additions.length > 0) && (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto text-xs">
                    {reconciliationPlan.conversions.map((c) => (
                      <div
                        key={`conv-${c.existing.id}`}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 bg-indigo-50/40 dark:bg-indigo-950/30"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {c.existing.desc}
                          </p>
                          <p className="text-[11px] text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 mt-0.5">
                            <Lock className="w-3 h-3" />
                            Linha {c.existing.sheetRowNumber}: Manual →
                            Exportado (Confirmado)
                          </p>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                          {fmtBRL(c.existing.val)}
                        </span>
                      </div>
                    ))}

                    {reconciliationPlan.additions.map((a, idx) => (
                      <div
                        key={`add-${idx}`}
                        className="px-4 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {a.previewDesc}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {a.data} · Novo ({a.tipo}) · Exportado
                          </p>
                        </div>
                        <span
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            a.tipo === 'Receita'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {fmtBRL(a.val)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {reconciliationPlan.conversions.length === 0 &&
                  reconciliationPlan.additions.length === 0 && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                      Todos os lançamentos deste arquivo já constam na planilha
                      como Exportados. Nenhuma alteração será gravada.
                    </p>
                  )}

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-rose-950/50 border border-red-200 dark:border-rose-800/60 text-xs text-red-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    disabled={submitting}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmApply}
                    disabled={
                      submitting ||
                      (reconciliationPlan.conversions.length === 0 &&
                        reconciliationPlan.additions.length === 0)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 rounded-lg transition-colors"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Conciliando na planilha...
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Confirmar e gravar conciliação
                      </>
                    )}
                  </button>
                </div>
              </>
            )
          )}
        </div>
      </div>
    </div>
  );
};
