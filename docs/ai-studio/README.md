# Protocolo de trabalho com o Google AI Studio

Este arquivo é a instrução permanente para o **Google AI Studio** (e para qualquer agente que trabalhe neste repositório). Ele define como receber tarefas, registrar o que foi feito e aguardar a revisão do Claude.

## Como o trabalho acontece

1. O **Claude** (orquestrador) escreve tarefas em `tarefas/`, uma por arquivo, e atualiza o quadro `BOARD.md`.
2. O **AI Studio** lê o `BOARD.md`, pega apenas tarefas com status `A FAZER`, muda para `EM ANDAMENTO` e executa.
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
