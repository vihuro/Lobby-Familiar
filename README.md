# Lobby da Família

Central compartilhada da família, com o módulo de **Finanças da Família**: contas do mês, saldos, extrato, parcelamentos, contas fixas, auditoria e categorias, tudo em um só lugar.

Os membros da família podem acessar o mesmo espaço financeiro com seus próprios logins Google.

## Funcionalidades

- **Visão Geral**: resumo do mês e indicadores principais.
- **Contas do Mês**: lançamentos e saldos por conta e cartão.
- **Fluxo Mensal**: entradas e saídas ao longo do mês.
- **Extrato**: histórico de lançamentos.
- **Parcelamentos**: acompanhamento de compras parceladas.
- **Contas Fixas**: recorrências e assinaturas.
- **Auditoria & PJ**: apontamentos e controle de contas de empresa/MEI.
- **Categorias**: organização dos tipos de gasto.
- **Banco de Dados**: visualização e gerenciamento dos dados.

### Recursos com IA (Gemini)

- **Análise de comprovantes**: envio de fotos, PDFs ou extratos (CSV/TXT) para extração automática de lançamentos.
- **Lançamentos por voz**: conversa com um assistente que registra despesas a partir da fala.
- **Onboarding**: assistente que guia o primeiro acesso, coleta o perfil da família, os membros e pode receber extratos iniciais.

## Tecnologias

- **Frontend**: React 19, Vite, Tailwind CSS 4, Recharts, Motion
- **Backend**: Node.js com Express (`server.ts`), executado via `tsx`
- **Autenticação e dados**: Firebase (Authentication, Firestore e Firebase Admin)
- **IA**: Google Gen AI SDK (`@google/genai`)

## Pré-requisitos

- Node.js (versão LTS recente)
- Um gerenciador de pacotes (o projeto tem `bun.lock`, mas `npm` também funciona)
- Uma chave de API do Gemini
- Um projeto Firebase configurado com login Google

## Instalação

```bash
git clone https://github.com/vihuro/lobby-familiar.git
cd lobby-familiar
npm install
```

## Configuração

1. Copie o arquivo de exemplo de variáveis de ambiente:

   ```bash
   cp .env.example .env
   ```

2. Preencha as variáveis:

   | Variável         | Descrição                                                                 |
   | ---------------- | ------------------------------------------------------------------------- |
   | `GEMINI_API_KEY` | Chave da API do Gemini usada nas funções de IA.                           |
   | `APP_URL`        | URL pública onde a aplicação está hospedada (usada em links e endpoints). |

3. O arquivo `firebase-applet-config.json` contém a configuração pública do cliente Firebase. As regras de segurança estão em `firestore.rules` e a especificação está em `security_spec.md`.

> Nunca faça commit do arquivo `.env`. Ele já está no `.gitignore`.

## Executando

Ambiente de desenvolvimento (servidor Express com Vite):

```bash
npm run dev
```

Build de produção e execução:

```bash
npm run build
npm start
```

Outros scripts:

- `npm run preview`: visualiza o build gerado pelo Vite.
- `npm run lint`: verificação de tipos com `tsc --noEmit`.
- `npm run clean`: remove `dist` e `server.js`.

## Estrutura do projeto

```
├── server.ts              # Servidor Express e rotas de API de IA
├── server/                # Schemas de resposta da IA e carregamento de prompts
├── prompts/               # Prompts usados pelos recursos de IA
├── src/
│   ├── App.tsx            # Aplicação principal e navegação entre abas
│   ├── components/        # Modais, telas e abas (tabs/)
│   ├── services/          # Autenticação Google e cliente Firestore (sqliteClient.ts)
│   ├── lib/               # Inicialização do Firebase Admin
│   ├── utils/             # Regras de negócio e formatação
│   └── types/             # Tipos TypeScript do domínio financeiro
├── firestore.rules        # Regras de segurança do Firestore
├── security_spec.md       # Especificação de segurança e casos de teste
└── public/                # Arquivos estáticos
```

## Endpoints da API

| Método | Rota                    | Função                                      |
| ------ | ----------------------- | ------------------------------------------- |
| GET    | `/api/health`           | Verificação de saúde do servidor.           |
| POST   | `/api/analyze-receipt`  | Extrai lançamentos de comprovantes.         |
| POST   | `/api/voice-chat`       | Processa a conversa do lançamento por voz.  |
| POST   | `/api/onboarding-chat`  | Conduz o fluxo de primeiro acesso.          |

## Segurança e acesso da família

- Todo acesso exige login Google com e-mail verificado.
- Cada espaço financeiro pertence a um dono (`ownerId`) e pode ser compartilhado com até 10 e-mails de familiares.
- Convites ficam restritos ao criador e ao convidado.
- Qualquer coleção não listada nas regras é bloqueada por padrão.

Detalhes e casos de teste estão em `security_spec.md`.
