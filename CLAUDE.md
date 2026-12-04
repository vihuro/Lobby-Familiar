# Lobby Familiar: instruções para o Claude

## Divisão de trabalho com o Google AI Studio

O usuário usa o AI Studio no plano gratuito. Para economizar, o AI Studio só faz:
- o que depende do ambiente Google (Firebase Console, segredos do AI Studio, deploy pelo AI Studio, testes contra o Firestore ou o Gemini reais);
- ajustes visuais de front-end (layout, Tailwind, textos, componentes sem lógica).

Todo o resto é com o Claude: back-end, regras do Firestore, serviços de dados, lógica de negócio, testes, scripts, refatorações e documentação.

Protocolo completo, quadro e tarefas: `docs/ai-studio/` (README.md, BOARD.md). Ao criar uma tarefa para o AI Studio, deixe-a pequena e restrita à parte Google ou visual, e marque o responsável no `BOARD.md`.

## Rodar localmente

- `npm install`, depois `npm run dev` (Express + Vite em http://localhost:3000).
- `.env`: `GEMINI_API_KEY`, `APP_URL`, `ADMIN_EMAILS` (opcional), `PORT` (opcional).
- `npm run lint` (type check) e `npm run build` antes de dar algo por concluído.
- Os dados ficam no Firestore (banco nomeado, ver `docs/PROMPT_BANCO_AI_STUDIO.md`). `pg` e `drizzle` estão no package.json, mas não são usados.

## Não mexer sem autorização

`prompts/`, autenticação Google, segredos e `.env`, dados de produção.
