import { normalizeText } from './format';

export interface AuthActor {
  displayName?: string | null;
  email?: string | null;
}

export function formatActorLabel(user: AuthActor | null | undefined): string {
  if (!user) return '';
  const name = (user.displayName || '').trim();
  const email = (user.email || '').trim();
  if (name && email) return `${name} (${email})`;
  return name || email;
}

export function formatShortActor(actor: string | undefined | null): string {
  if (!actor) return '';
  const trimmed = actor.trim();
  if (!trimmed) return '';
  const parenIdx = trimmed.indexOf('(');
  if (parenIdx > 0) {
    return trimmed.slice(0, parenIdx).trim();
  }
  const atIdx = trimmed.indexOf('@');
  if (atIdx > 0) {
    return trimmed.slice(0, atIdx).trim();
  }
  return trimmed;
}

export function formatAuditTimestamp(date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

export function parseUserColumnCell(raw: string | undefined | null): {
  autor?: string;
  atualizadoPor?: string;
} {
  const s = (raw || '').trim();
  if (!s) return {};
  const splitIdx = s.indexOf(' | Ed: ');
  if (splitIdx >= 0) {
    const autor = s.slice(0, splitIdx).trim();
    const atualizadoPor = s.slice(splitIdx + ' | Ed: '.length).trim();
    return {
      autor: autor || undefined,
      atualizadoPor: atualizadoPor || undefined,
    };
  }
  return { autor: s };
}

export function composeUserColumnCell(
  existingRaw: string | undefined | null,
  actorLabel: string,
  mode: 'create' | 'edit',
  date = new Date()
): string {
  const cleanActor = actorLabel.trim();
  if (!cleanActor) return (existingRaw || '').trim();

  if (mode === 'create') {
    return cleanActor;
  }

  const parsed = parseUserColumnCell(existingRaw);
  const stamp = `${formatShortActor(cleanActor)} (${formatAuditTimestamp(date)})`;
  if (parsed.autor) {
    return `${parsed.autor} | Ed: ${stamp}`;
  }
  return `${cleanActor} | Ed: ${stamp}`;
}

const POR_TAG_REGEX = /\s*\[Por:\s*([^\]]+)\]/gi;
const EDITADO_TAG_REGEX = /\s*\[Editado por:\s*([^\]]+)\]/gi;

export function extractAuditFromObs(obs: string | undefined | null): {
  cleanObs: string;
  autorFromObs?: string;
  atualizadoPorFromObs?: string;
} {
  const raw = (obs || '').trim();
  if (!raw) return { cleanObs: '' };

  let autorFromObs: string | undefined;
  let atualizadoPorFromObs: string | undefined;

  let m: RegExpExecArray | null;
  const porRegex = new RegExp(POR_TAG_REGEX.source, 'gi');
  while ((m = porRegex.exec(raw)) !== null) {
    if (m[1]?.trim()) autorFromObs = m[1].trim();
  }

  const edRegex = new RegExp(EDITADO_TAG_REGEX.source, 'gi');
  while ((m = edRegex.exec(raw)) !== null) {
    if (m[1]?.trim()) atualizadoPorFromObs = m[1].trim();
  }

  const cleanObs = raw
    .replace(POR_TAG_REGEX, '')
    .replace(EDITADO_TAG_REGEX, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { cleanObs, autorFromObs, atualizadoPorFromObs };
}

export function composeObsWithAudit(
  obsInput: string | undefined | null,
  options: {
    hasDedicatedUserCol: boolean;
    actorLabel?: string;
    existingAutor?: string;
    mode: 'create' | 'edit';
    date?: Date;
  }
): string {
  const { cleanObs, autorFromObs } = extractAuditFromObs(obsInput);
  if (options.hasDedicatedUserCol) {
    return cleanObs;
  }

  const actor = (options.actorLabel || '').trim();
  const parts: string[] = [];
  if (cleanObs) parts.push(cleanObs);

  const creator =
    options.mode === 'create'
      ? actor || options.existingAutor || autorFromObs
      : options.existingAutor || autorFromObs;

  if (creator) {
    parts.push(`[Por: ${creator}]`);
  }

  if (options.mode === 'edit' && actor) {
    const stamp = formatAuditTimestamp(options.date || new Date());
    parts.push(`[Editado por: ${formatShortActor(actor)} em ${stamp}]`);
  }

  return parts.join(' ').trim();
}

function extractEmail(text: string): string | null {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : null;
}

export function isDifferentAuthor(
  txAutor: string | undefined | null,
  currentUser: AuthActor | null | undefined
): boolean {
  if (!txAutor || !currentUser) return false;
  const autorEmail = extractEmail(txAutor);
  const currentEmail = (currentUser.email || '').trim().toLowerCase();
  if (autorEmail && currentEmail) {
    return autorEmail !== currentEmail;
  }
  const autorName = normalizeText(formatShortActor(txAutor));
  const currentName = normalizeText(
    currentUser.displayName || currentUser.email?.split('@')[0] || ''
  );
  if (autorName && currentName) {
    return autorName !== currentName;
  }
  return false;
}
