# Protocolo de trabalho com o Google AI Studio

Este arquivo é a instrução permanente para o **Google AI Studio** (e para qualquer agente que trabalhe neste repositório). Ele define como receber tarefas, registrar o que foi feito e aguardar a revisão do Claude.

## Divisão de responsabilidades

O AI Studio está no plano gratuito. Para economizar, ele faz só o que depende do Google ou é ajuste visual. Todo o resto é feito pelo Claude.

**Google AI Studio faz:**
- o que depende do ambiente Google: Firebase Console (login Google, domínios autorizados), segredos do AI Studio, deploy pelo AI Studio, testes contra o Firestore real ou o Gemini real;
- ajustes de front-end: layout, estilo (Tailwind), textos da tela, componentes visuais em `src/`, sem mudar regras de negócio nem acesso a dados.

**Claude faz:**
- back-end: `server.ts`, `server/`, rotas, cotas, métricas;
- banco e segurança: `firestore.rules`, `security_spec.md`, serviços de dados em `src/services/`, migrações e scripts;
- lógica de negócio do front-end (cálculos, estado, integração com dados);
- testes, tipos, build, refatorações, documentação;
- prompts em `prompts/`, sempre com autorização do usuário.

Se uma tarefa misturar as duas coisas, o Claude faz a parte dele e cria uma tarefa separada e pequena só com a parte do Google ou visual.

**Se o AI Studio receber algo fora da sua lista:** não execute. Responda que a tarefa é do Claude e registre em `BOARD.md` com responsável `Claude`.

## Como o trabalho acontece

1. O **Claude** (orquestrador) escreve tarefas em `tarefas/`, uma por arquivo, e atualiza o quadro `BOARD.md`, com o responsável de cada uma.
2. O **AI Studio** lê o `BOARD.md`, pega apenas tarefas com responsável `AI Studio` e status `A FAZER`, muda para `EM ANDAMENTO` e executa.
3. Ao terminar, o AI Studio escreve um relatório em `relatorios/` e muda a tarefa para `AGUARDANDO REVISÃO`.
4. O **Claude** revisa o código e o relatório. Ele escreve observações em `revisoes/` e muda o status para `APROVADA` ou `DEVOLVIDA`.
5. Se `DEVOLVIDA`, o AI Studio corrige conforme a revisão e registra um novo relatório com sufixo `-v2`, `-v3` etc.

Nada é dado como concluído sem aprovação do Claude. O usuário dono do projeto decide prioridades.

## Regras para o AI Studio

- **Branch:** trabalhe sempre na branch `docs/readme` (ou na branch indicada na tarefa). Nunca faça push na `main`.
- **Commits:** um commit por tarefa, com mensagem no formato `tarefa-NNN: resumo curto`.
- **Escopo:** faça só o que a tarefa pede. Não reescreva arquivos fora do escopo.
- **Não mexer sem autorização:**
  - os arquivos em `prompts/` (são o comportamento da IA);
  - a autenticação Google;
  - as regras de segurança (`firestore.rules`), exceto quando a tarefa pedir;
  - segredos e arquivos `.env`.
- **Banco de dados:** mudanças de estrutura seguem `docs/PROMPT_BANCO_AI_STUDIO.md`. Não altere dados de produção.
- **Dúvida:** se algo estiver ambíguo, não invente. Registre a dúvida no relatório com status `BLOQUEADA` e espere.
- **Testes:** antes de pedir revisão, rode `npm run lint` (type check) e o build (`npm run build`). Se houver testes, rode-os também e cole o resultado no relatório.

## Formato do relatório

Use o modelo `TEMPLATE_RELATORIO.md` e salve como `relatorios/tarefa-NNN.md`. Ele deve conter:

- o que foi feito, em lista curta;
- arquivos alterados;
- commit (hash) e branch;
- resultado dos testes e do build (copie a saída relevante);
- o que **não** foi testado e por quê;
- dúvidas ou riscos.

Não diga que algo funciona sem ter executado. Se não conseguiu testar, diga isso.

## Formato da tarefa

Cada arquivo em `tarefas/` tem:

- **Objetivo:** o resultado esperado em uma frase.
- **Escopo:** arquivos e pastas permitidos.
- **Critérios de aceite:** lista verificável.
- **Fora do escopo:** o que não deve ser tocado.

## Quadro

O `BOARD.md` é a fonte da verdade do status. Só o Claude muda para `APROVADA`. O AI Studio muda para `EM ANDAMENTO` e `AGUARDANDO REVISÃO`.

Status válidos: `A FAZER`, `EM ANDAMENTO`, `AGUARDANDO REVISÃO`, `DEVOLVIDA`, `APROVADA`, `BLOQUEADA`.
