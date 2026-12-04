// Valores gravados no momento do build pelo Vite (ver `define` em vite.config.ts).
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __APP_BUILD_TIME__: string;

export const APP_VERSION = __APP_VERSION__;
/** Hash curto do commit; vazio quando o build roda sem git (ex.: Docker/Cloud Run). */
export const APP_COMMIT = __APP_COMMIT__;
/** Data e hora do build em ISO (UTC). */
export const APP_BUILD_TIME = __APP_BUILD_TIME__;

function formatBuildTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Ex.: "v1.0.0 · a1b2c3d · 04/12/2026, 14:30" */
export function getVersionLabel(): string {
  return [`v${APP_VERSION}`, APP_COMMIT, formatBuildTime(APP_BUILD_TIME)]
    .filter(Boolean)
    .join(' · ');
}
