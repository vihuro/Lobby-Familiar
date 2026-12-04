export interface SafeApiResult<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data: T | null;
  errorMessage: string | null;
}

/**
 * Safely parses a fetch Response as JSON, never throwing raw
 * `Unexpected token '<', "<!doctype "...` errors when a proxy, CDN,
 * timeout, or body-limit returns an HTML error page.
 */
export async function safeParseApiResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError: string
): Promise<SafeApiResult<T>> {
  const status = res.status;
  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'Não foi possível ler a resposta do servidor. Verifique sua conexão e tente novamente.',
    };
  }

  const trimmed = rawText.trim();
  let parsed: unknown = null;
  if (trimmed) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (res.ok) {
      return { ok: true, status, data: parsed as T, errorMessage: null };
    }
    const serverErr =
      typeof obj.error === 'string' && obj.error.trim()
        ? obj.error.trim()
        : fallbackError;
    return { ok: false, status, data: parsed as T, errorMessage: serverErr };
  }

  // Non-JSON response (e.g., HTML error page from Express/proxy/timeout)
  if (status === 413) {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'O arquivo ou lote de extratos é muito grande para enviar de uma vez. Tente enviar 1 ou 2 arquivos menores por vez.',
    };
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'A leitura demorou mais do que o esperado ou o servidor oscilou. Tente novamente (se o extrato for grande, envie 1 arquivo por vez).',
    };
  }
  if (status === 401 || status === 403) {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'Sua sessão Google expirou. Reconecte sua conta e tente novamente.',
    };
  }
  if (status === 429) {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'Limite temporário atingido. Aguarde alguns segundos e tente novamente.',
    };
  }
  if (status === 404 || trimmed.toLowerCase().startsWith('<!doctype') || trimmed.startsWith('<html')) {
    return {
      ok: false,
      status,
      data: null,
      errorMessage:
        'O servidor retornou uma resposta inválida (página HTML em vez de dados). Aguarde um instante e tente novamente; se persistir, recarregue a página.',
    };
  }

  return {
    ok: false,
    status,
    data: null,
    errorMessage: fallbackError,
  };
}
