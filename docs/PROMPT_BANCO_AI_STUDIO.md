# Instruções para ajustar o banco (Firestore) do Lobby Familiar

Cole este documento no Google AI Studio como contexto e peça para aplicar as mudanças nos arquivos `firestore.rules`, `security_spec.md` e nos serviços de acesso a dados (`src/services/sqliteClient.ts`).

## Contexto

O Lobby Familiar é um sistema financeiro para famílias. Hoje ele funciona assim:

- O espaço de cada família é o documento `users/{uid}`, em que `uid` é o dono (`ownerId == uid`).
- Os dados ficam em subcoleções desse documento: `meta`, `accounts`, `transactions`, `recurrings`, `installments`, `categories` e `auditNotes`.
- Os membros da família são e-mails guardados em `memberEmails` (máximo 10).
- Para listagens, cada documento guarda uma cópia de `allowedEmails`, que é preenchida na criação a partir de `memberEmails`.
- Convites ficam em `familyInvites`.
- O banco usa um banco nomeado: `ai-studio-lobbydafamlia-d1c54213-a984-4923-bb9c-bad34c39ea84` (projeto `gen-lang-client-0863734228`). Não use o banco padrão.

O objetivo é vender o sistema para várias famílias, com isolamento total entre elas, papéis, planos e módulos.

## Problemas a corrigir (em ordem de prioridade)

1. **Revogação incompleta.** Quando um membro é removido de `memberEmails`, as regras de `get` bloqueiam o acesso, mas a regra de `list` usa `allowedEmails` nos documentos, e essa cópia nunca é atualizada. Um ex-membro continua listando dados. Corrija para que a permissão de listagem seja consistente com a de leitura.
2. **Não existe entidade de família.** O espaço é o usuário. Crie `families/{familyId}` para que um usuário possa administrar uma família e participar de outra.
3. **Não existem papéis.** Hoje há só dono e membro, e membro pode apagar tudo. Crie papéis `admin`, `editor` e `viewer`.
4. **Limites fixos no código.** O limite de famílias está em 5 pessoas (incluindo o dono), definido em `MAX_FAMILY_SIZE` no cliente e em `size() <= 5` nas regras (`isValidEmailList`). Planos e módulos ativos devem ser controlados por dados, não por constantes.
5. **Módulos.** Cada módulo novo exige nova subcoleção e bloco de regras. Crie um registro de módulos por família.
6. **Sem testes de isolamento.** Os 12 ataques de `security_spec.md` precisam ser testes automatizados com o emulador do Firebase.

## Estrutura alvo

```
families/{familyId}
  ownerId: string            // uid do criador; imutável
  familyName: string
  plan: string               // "free" | "pro" | ... (escrito só pelo servidor)
  status: string             // "active" | "suspended"
  createdAt, updatedAt: timestamp

families/{familyId}/members/{uid}
  email: string              // lowercase, e-mail verificado
  role: string               // "admin" | "editor" | "viewer"
  createdAt, updatedAt: timestamp

families/{familyId}/invites/{inviteId}
  email: string              // lowercase
  role: string               // "editor" | "viewer" (admin só o dono cria)
  invitedBy: uid
  expiresAt: timestamp
  acceptedAt: timestamp | null
  createdAt: timestamp

families/{familyId}/modules/{moduleId}
  enabled: bool
  updatedAt: timestamp

families/{familyId}/finance/...   // subcoleções atuais: accounts, transactions, recurrings, installments, categories, auditNotes, meta
```

Não é preciso guardar `allowedEmails` nos documentos: a permissão passa a ser checada pelo documento `members/{uid}`.

## Regras esperadas

- **Autenticação:** toda operação exige `request.auth != null` e `request.auth.token.email_verified == true`.
- **Membership:** `isMember(familyId)` lê `families/{familyId}/members/{request.auth.uid}`.
- **Papéis:**
  - `viewer`: só `get` e `list`.
  - `editor`: pode criar, editar e apagar em `finance/*`, mas não pode mexer em membros, convites, plano ou módulos.
  - `admin`: tudo que o editor faz, mais convidar, remover membros e alterar papéis (exceto o próprio dono).
  - `ownerId` e `createdAt` nunca mudam depois de criados.
- **Convites:** só `admin` ou o dono cria. O convidado lê e aceita o próprio convite, validando o e-mail verificado e a validade. Ao aceitar, cria `members/{uid}` e marca `acceptedAt`.
- **Remoção de membro:** apagar `members/{uid}` deve revogar o acesso imediatamente, sem depender de nenhuma cópia nos documentos.
- **Plano e módulos:** `plan` e `modules` só podem ser escritos pelo servidor (Admin SDK). Clientes não podem alterar.
- **Coleção `usageMonthly`:** é usada pelo servidor para contar extratos analisados e chamadas de IA por conta e mês. O ID é um hash, mas o documento guarda `email`, `month`, `count`, `features` e `lastSeenAt`. **Clientes não podem ler nem escrever** (apenas o padrão de negar tudo).
- **Tamanho da família:** `memberEmails` aceita no máximo 5 e-mails (incluindo o dono). Para planos futuros, o limite deve vir de `plan`, não de constante.
- **Negação padrão:** manter o bloco `match /{document=**} { allow read, write: if false; }`.
- **Validação de campos:** manter o padrão atual (`hasOnly` e `hasAll`, limites de tamanho, `isValidId`).

## Migração

1. Para cada `users/{uid}` existente, criar `families/{familyId}` com `familyId = uid` (preserva IDs).
2. Criar `members/{ownerUid}` com `role: "admin"`.
3. Para cada e-mail em `memberEmails`, criar um convite aceito ou pré-criar `members` quando o usuário já existir.
4. Copiar as subcoleções para `families/{familyId}/finance/...`, ou manter os caminhos antigos com regras de compatibilidade durante a transição.
5. Remover `allowedEmails` dos documentos depois da migração.

Faça a migração em um script idempotente, com dry-run antes de gravar.

## Testes obrigatórios

Crie testes com o emulador do Firebase (`@firebase/rules-unit-testing`) para:

1. Usuário sem vínculo não lê nem lista dados de uma família.
2. E-mail não verificado não acessa nada.
3. Membro `viewer` não escreve.
4. Membro `editor` não altera membros, convites nem plano.
5. Remoção de membro bloqueia `get` e `list` na hora.
6. Dono não consegue trocar o próprio `ownerId`.
7. Cliente não lê `usageMonthly`.
8. Campos extras (`isAdmin`, `role` em documentos de dados) são negados.
9. `createdAt` não pode ser forjado.
10. IDs inválidos são negados.
11. Listas acima do limite são negadas.
12. Acesso ao documento de outra família é negado mesmo quando o usuário é membro de uma família.

## Painel interno

O servidor expõe `GET /api/admin/metrics?month=AAAA-MM`, restrito a `ADMIN_EMAILS`. Ele lê `usageMonthly` e `users` pelo Admin SDK e devolve contagens de contas ativas, extratos analisados, chamadas por recurso e distribuição de tamanho das famílias. A coleção `users` não deve ser exposta ao cliente.

## Não mexer

- As rotas de IA do `server.ts` continuam como estão, exceto pelo contador de extratos (`server/usageQuota.ts`).
- Os prompts em `prompts/` não devem mudar.
- A autenticação Google continua igual.

## Critérios de aceite

- Todos os testes passam no emulador.
- Um membro removido perde acesso a leitura e listagem imediatamente.
- Uma família nunca vê documentos de outra.
- O app continua funcionando para o dono atual depois da migração.
