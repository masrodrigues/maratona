# Maratona

MVP web para acompanhar series, temporadas e episodios assistidos.

## Como executar localmente

Use Node.js 18 ou superior:

```bash
npm start
```

Depois acesse:

```text
http://127.0.0.1:5174
```

## O que ja existe

- Frontend em HTML, CSS e JavaScript.
- Backend REST em Node.js sem dependencias externas.
- Cadastro e login com senha hasheada via PBKDF2.
- Token assinado para autenticacao.
- Persistencia em Supabase PostgreSQL no ambiente publicado.
- Fallback local em `data/db.json` para desenvolvimento sem credenciais.
- Busca de series na API publica do TVmaze.
- Traducao automatica das sinopses para portugues com fallback para o texto original.
- Traducao automatica dos titulos de episodios para portugues, preservando o titulo original em cache.
- Cache local de series, temporadas e episodios.
- Alternancia entre tema claro e tema escuro com preferencia salva no navegador.
- Tela de login com fundo visual de capas de series e degradê para manter legibilidade.
- Biblioteca por usuario.
- Secao de sugestoes Top 10 no dashboard usando uma curadoria inicial baseada em dados da TVmaze.
- Marcacao de episodios assistidos.
- Marcacao ou desmarcacao de todos os episodios de uma temporada.
- Calculo de progresso por serie.
- Dashboard com series em andamento, finalizadas e nao iniciadas.

## Endpoints principais

```text
POST   /api/auth/register
POST   /api/auth/login
GET    /api/auth/me
GET    /api/health
GET    /api/search/series?query=dark
GET    /api/series/:seriesId
GET    /api/library
GET    /api/suggestions/top
POST   /api/library/series
DELETE /api/library/series/:seriesId
POST   /api/library/series/:seriesId/episodes/:episodeId/watch
DELETE /api/library/series/:seriesId/episodes/:episodeId/watch
POST   /api/library/series/:seriesId/seasons/:seasonNumber/watch
DELETE /api/library/series/:seriesId/seasons/:seasonNumber/watch
GET    /api/dashboard
```

## Publicar com Render e Supabase

### 1. Criar o banco gratuito

1. Crie um projeto em `https://supabase.com`.
2. No Supabase, abra `SQL Editor`.
3. Execute o arquivo `supabase/schema.sql`.
4. Em `Project Settings > API`, guarde:
   - `Project URL`
   - chave `service_role`

Nunca coloque a chave `service_role` no frontend ou em commits.

### 2. Subir o codigo para GitHub

Crie um repositorio e envie os arquivos do projeto. O arquivo `.gitignore` evita publicar dados locais e segredos.

### 3. Criar o Web Service no Render

1. Acesse `https://render.com`.
2. Crie um `Blueprint` usando este repositorio. O arquivo `render.yaml` ja descreve o servico.
3. Informe as variaveis solicitadas:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
4. O Render gera `JWT_SECRET` automaticamente.
5. Finalize o deploy.

O health check do Render usa:

```text
GET /api/health
```

### 4. Migrar dados locais existentes (opcional)

No PowerShell, configure temporariamente as variaveis e rode:

```powershell
$env:SUPABASE_URL="https://seu-projeto.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="sua-chave-service-role"
npm run migrate:supabase
```

## Proximo passo tecnico

Normalizar o JSONB em tabelas relacionais conforme o volume de usuarios crescer e separar o frontend em React/Next.js quando necessario.
