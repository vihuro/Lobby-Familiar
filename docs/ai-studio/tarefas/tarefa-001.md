# tarefa-001: reestruturar o banco

**Objetivo:** aplicar `docs/PROMPT_BANCO_AI_STUDIO.md` (estrutura `families/{familyId}`, papéis `admin`/`editor`/`viewer`, convites com validade e migração idempotente).

**Escopo:** `firestore.rules`, `security_spec.md`, `src/services/sqliteClient.ts`, um script de migração em `scripts/`, testes em `tests/rules/`.

**Critérios de aceite:**
1. Todos os 12 ataques de `security_spec.md` são testes automatizados com o emulador e passam.
2. Membro removido perde `get` e `list` imediatamente.
3. Cliente não lê `usageMonthly` nem `users` direto.
4. Migração tem modo `--dry-run` e é idempotente (rodar duas vezes não duplica).
5. `npm run lint` e `npm run build` passam.

**Fora do escopo:** `prompts/`, rotas de IA em `server.ts`, autenticação Google, dados de produção (não rodar a migração de verdade, só o dry-run).
