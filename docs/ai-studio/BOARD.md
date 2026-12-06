# Quadro de tarefas (AI Studio ↔ Claude)

Responsáveis definidos em `README.md` → "Divisão de responsabilidades". O AI Studio só pega linhas com responsável `AI Studio`.

| ID | Tarefa | Responsável | Status | Arquivo |
|----|--------|-------------|--------|---------|
| 001 | Reestruturar o banco para `families/{familyId}` com papéis e migração | AI Studio (executada antes da divisão); revisão: Claude | AGUARDANDO REVISÃO | tarefas/tarefa-001.md |
| 002 | Validar contador de extratos e métricas com o Firestore real | AI Studio | A FAZER | tarefas/tarefa-002.md |
| 003 | Verificar migração de famílias com mais de 5 pessoas | AI Studio | A FAZER | tarefas/tarefa-003.md |
| 004 | Testar no navegador o aviso de lançamento duplicado (contra o Firestore real) | AI Studio | A FAZER | tarefas/tarefa-004.md |

As tarefas 002 e 003 ficam com o AI Studio porque precisam do Firestore real (ambiente Google). Se o Claude ganhar acesso de leitura por credencial local, elas podem passar para ele.

Pendentes de decisão do usuário (não iniciar): limite mensal de uso de voz; tela do painel interno.
