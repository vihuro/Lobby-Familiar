import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROMPTS_DIR = path.resolve(__dirname, '..', 'prompts');

interface PromptCacheEntry {
  content: string;
  mtimeMs: number;
}

const promptCache = new Map<string, PromptCacheEntry>();

/**
 * Lê um arquivo de prompt da pasta /prompts com cache baseado em mtime.
 * Permite editar o script da IA diretamente no arquivo sem alterar código.
 */
export function loadPromptFile(fileName: string): string {
  const safeName = path.basename(fileName);
  const fullPath = path.resolve(PROMPTS_DIR, safeName);
  if (!fullPath.startsWith(PROMPTS_DIR + path.sep)) {
    throw new Error('Caminho de prompt inválido.');
  }

  const stat = fs.statSync(fullPath);
  const cached = promptCache.get(fullPath);
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached.content;
  }

  const content = fs.readFileSync(fullPath, 'utf8').trim();
  promptCache.set(fullPath, { content, mtimeMs: stat.mtimeMs });
  return content;
}

/**
 * Remove caracteres invisíveis/controle e neutraliza sequências que poderiam
 * tentar quebrar delimitadores de texto não confiável.
 */
export function sanitizeUntrustedText(
  raw: string,
  maxLen: number
): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[<>]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

/**
 * Envolve dados não confiáveis (arquivo texto, nome do arquivo, nota do usuário)
 * com delimitadores aleatórios por requisição para bloquear tentativas de escape.
 */
export function wrapUntrustedBlock(
  label: string,
  content: string,
  nonce: string
): string {
  const safeLabel = label.replace(/[^A-Z0-9_]/g, '').toUpperCase();
  return `<${safeLabel}_${nonce}>\n${content}\n</${safeLabel}_${nonce}>`;
}

export function createRequestNonce(): string {
  return crypto.randomBytes(6).toString('hex');
}

export interface CompactContextInput {
  currentDate: string;
  defaultMonth: string;
  availableMonths: string[];
  availableCategories: string[];
  availableAccounts: string[];
  pendingTransactions: Array<{
    id: string;
    data: string;
    comp: string;
    desc: string;
    tipo: string;
    cat: string;
    val: number;
    ent: string;
    via: string;
  }>;
  recentConfirmed: Array<{
    id: string;
    data: string;
    comp: string;
    desc: string;
    val: number;
    via: string;
  }>;
  recurrings: Array<{
    id: string;
    desc: string;
    tipo: string;
    cat: string;
    val: number;
    diaVencimento: string;
    ent: string;
    via: string;
  }>;
  bankBalances: Array<{
    id: string;
    label: string;
    institution: string;
    entity: string;
    value: number;
  }>;
}

function cell(v: string | number | undefined, maxLen = 64): string {
  return String(v ?? '')
    .replace(/[|\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Serializa o contexto da planilha em formato tabular compacto (separado por `|`)
 * para reduzir em ~60% o consumo de tokens em comparação a JSON verboso.
 */
export function buildCompactSpreadsheetContext(ctx: CompactContextInput): string {
  const lines: string[] = [
    `HOJE: ${cell(ctx.currentDate, 20)} | MES_PADRAO: ${cell(ctx.defaultMonth, 20)}`,
    `MESES: ${ctx.availableMonths.slice(0, 18).map((m) => cell(m, 20)).join(', ')}`,
    `CATEGORIAS: ${ctx.availableCategories.slice(0, 50).map((c) => cell(c, 40)).join(', ')}`,
    `CONTAS: ${ctx.availableAccounts.slice(0, 25).map((a) => cell(a, 40)).join(', ')}`,
  ];

  // Prioritize pending items from defaultMonth first to stay well within token budget
  const sortedPending = [...ctx.pendingTransactions].sort((a, b) => {
    const aMatch = a.comp === ctx.defaultMonth ? 0 : 1;
    const bMatch = b.comp === ctx.defaultMonth ? 0 : 1;
    return aMatch - bMatch;
  });

  if (sortedPending.length > 0) {
    lines.push('PENDENTES (id|data|comp|desc|tipo|cat|val|ent|via):');
    for (const t of sortedPending.slice(0, 100)) {
      lines.push(
        `${cell(t.id, 60)}|${cell(t.data, 12)}|${cell(t.comp, 16)}|${cell(t.desc, 55)}|${cell(t.tipo, 12)}|${cell(t.cat, 30)}|${t.val}|${cell(t.ent, 8)}|${cell(t.via, 28)}`
      );
    }
  } else {
    lines.push('PENDENTES: (nenhum)');
  }

  if (ctx.recentConfirmed.length > 0) {
    lines.push('CONFIRMADOS (id|data|comp|desc|val|via):');
    for (const t of ctx.recentConfirmed.slice(-120)) {
      lines.push(
        `${cell(t.id, 60)}|${cell(t.data, 12)}|${cell(t.comp, 16)}|${cell(t.desc, 55)}|${t.val}|${cell(t.via, 28)}`
      );
    }
  } else {
    lines.push('CONFIRMADOS: (nenhum)');
  }

  if (ctx.recurrings.length > 0) {
    lines.push('RECORRENTES (id|desc|tipo|cat|val|dia|ent|via):');
    for (const r of ctx.recurrings.slice(0, 80)) {
      lines.push(
        `${cell(r.id, 60)}|${cell(r.desc, 55)}|${cell(r.tipo, 12)}|${cell(r.cat, 30)}|${r.val}|${cell(r.diaVencimento, 10)}|${cell(r.ent, 8)}|${cell(r.via, 28)}`
      );
    }
  } else {
    lines.push('RECORRENTES: (nenhum)');
  }

  if (ctx.bankBalances.length > 0) {
    lines.push('SALDOS (id|label|inst|ent|val):');
    for (const b of ctx.bankBalances.slice(0, 25)) {
      lines.push(
        `${cell(b.id, 60)}|${cell(b.label, 40)}|${cell(b.institution, 30)}|${cell(b.entity, 8)}|${b.value}`
      );
    }
  } else {
    lines.push('SALDOS: (nenhum)');
  }

  return lines.join('\n');
}
