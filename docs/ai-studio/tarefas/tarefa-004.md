# tarefa-004: testar o aviso de lançamento duplicado

**Objetivo:** confirmar no app real (Firestore) que o aviso de duplicidade aparece nos casos certos e não aparece nos casos errados.

**Branch:** `feat/duplicidade-lancamento-unico` (versão 1.1.0).

**Escopo:** teste no navegador, sem alterar código. Usar uma família de teste, nunca os dados reais.

**Casos a testar:**
1. Criar um lançamento confirmado (ex.: "Mercado", R$ 150,00, hoje). Criar outro igual: deve aparecer o aviso e não salvar.
2. Mesmo caso, mas com a data de 2 dias antes e a mesma descrição: deve avisar.
3. Mesmo valor, descrição totalmente diferente e data distante (mais de 2 dias): não deve avisar.
4. Mesmo valor e data, mas o primeiro lançamento está pendente (não confirmado): não deve avisar.
5. Conta fixa já quitada no mês: confirmar de novo deve mostrar o aviso e não registrar.
6. Importação de planilha: deve continuar salvando como antes.

**Critérios de aceite:**
1. Relatório com o resultado de cada caso (passou ou falhou), com a mensagem que apareceu.
2. Se algum caso falhar, descrever os passos exatos para reproduzir.
3. O relatório é salvo em `relatorios/tarefa-004.md`.

**Fora do escopo:** corrigir código. Qualquer ajuste vai para o Claude, por tarefa própria.
