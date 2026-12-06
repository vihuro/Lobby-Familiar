# Histórico de versões

Cada versão publicada ganha uma seção aqui. Como subir a versão: veja "Versionamento" no `README.md`.

## 1.1.0 (06/12/2026)

- Lançamento único: aviso quando já existe um lançamento confirmado parecido (valor, data e descrição), antes de salvar. Não salva de novo uma conta fixa já registrada.
- Importação de planilha segue como antes.

## 1.0.0 (04/12/2026)

Primeira versão numerada.

- Finanças da Família: visão geral, contas do mês, fluxo mensal, extrato, parcelamentos, contas fixas, auditoria e PJ, categorias.
- IA (Gemini): análise de comprovantes e extratos, lançamentos por voz e onboarding por chat.
- Banco reestruturado para famílias (`families/{familyId}`) com papéis.
- Onboarding com uma pergunta por mensagem e linguagem mais simples.
- Nova identidade visual: logo em SVG, barra lateral azul-marinho e favicon.
- Número da versão visível no app e em `/api/health`.
