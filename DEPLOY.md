# Deploy no Google Cloud Run

Este guia publica o Lobby Familiar no Cloud Run usando o `Dockerfile` do repositório.

A região `us-central1` é usada de propósito: a franquia gratuita do Cloud Run é calculada com os preços dessa região.

## 1. Pré-requisitos

- Conta de faturamento ativa no Google Cloud.
- Projeto Google Cloud (o do Firebase, `gen-lang-client-0863734228`, ou outro).
- `gcloud` instalado e autenticado:

  ```bash
  gcloud auth login
  gcloud config set project SEU_PROJECT_ID
  ```

- APIs habilitadas:

  ```bash
  gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
  ```

## 2. Guardar a chave do Gemini como segredo

Não coloque a chave no código nem no `Dockerfile`.

```bash
printf '%s' "SUA_GEMINI_API_KEY" | gcloud secrets create GEMINI_API_KEY --data-file=-
```

Dê ao serviço de Cloud Run permissão para ler o segredo (troque `PROJECT_NUMBER` pelo número do projeto):

```bash
gcloud secrets add-iam-policy-binding GEMINI_API_KEY \
  --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

## 3. Publicar

Na raiz do repositório:

```bash
gcloud run deploy lobby-familiar \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest \
  --min-instances 0 \
  --max-instances 3
```

- `--allow-unauthenticated` deixa o site público. A proteção dos dados é feita pelo login Google e pelas regras do Firestore, não pelo Cloud Run.
- `--max-instances 3` limita o custo caso o link vaze.

No fim, o comando mostra a URL do serviço.

## 4. Depois do primeiro deploy

1. **Firebase Auth:** em Authentication > Settings > Authorized domains, adicione o domínio do Cloud Run (algo como `lobby-familiar-xxxx-uc.a.run.app`). Sem isso, o login Google falha no site publicado.
2. **Firebase Admin:** a validação de login (`verifyIdToken`) usa as chaves públicas do Google, então não precisa de permissão extra na conta de serviço do Cloud Run.
3. **Teste:** abra a URL, faça login e envie um comprovante de teste.

## 5. Atualizar

Rode de novo o comando do passo 3. O Cloud Run cria uma nova revisão e mantém a anterior para reverter, se precisar.

## Observações

- O `.env` não é enviado para a imagem (está no `.dockerignore`). Em produção, as variáveis vêm do próprio Cloud Run.
- Os custos da IA (Gemini) são cobrados à parte da franquia do Cloud Run.
