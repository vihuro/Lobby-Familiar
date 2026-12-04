# tarefa-002: validar contador e métricas

**Objetivo:** confirmar que `server/usageQuota.ts` e `server/adminMetrics.ts` funcionam com o Firestore real (banco nomeado `ai-studio-lobbydafamlia-d1c54213-a984-4923-bb9c-bad34c39ea84`).

**Escopo:** `server/usageQuota.ts`, `server/adminMetrics.ts`, `server.ts` (somente a rota `/api/admin/metrics`), testes em `tests/server/`.

**Critérios de aceite:**
1. Reservar 10 extratos passa; o 11º retorna 429 e não grava nada.
2. Falha na análise devolve as reservas (`releaseStatementQuota`).
3. `/api/admin/metrics` retorna 401 sem login, 403 para e-mail fora de `ADMIN_EMAILS` e 200 para admin.
4. A resposta do admin não contém valores financeiros.

**Fora do escopo:** mudar o limite de 10, mexer em prompts, mudar regras.
