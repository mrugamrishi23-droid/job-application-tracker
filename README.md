# Job Application Tracker Portal

A full-stack job-search workspace: track applications through a hiring pipeline, manage follow-ups and contacts, attach documents, import CSVs, extract job-description skills, and review application analytics.

## Prerequisites
- Docker Desktop with Docker Compose
- For manual development: Node.js 20+, npm, Python 3.11+, PostgreSQL 16+, and Redis 7+

## One-command Docker startup
From the repository root:

```bash
cp .env.example .env
docker compose --env-file .env -f infra/docker-compose.yml up --build
```

Open the web app at http://localhost:3000, API at http://localhost:3001, NLP health at http://localhost:8000/health, and MinIO console at http://localhost:9001.

Demo login: **demo@example.com** / **Demo12345!**. Change the demo password and JWT secret before exposing the system to the internet. The API creates the demo user and sample applications during container startup.

## Manual local setup
Start PostgreSQL and Redis, then configure `apps/api/.env` with a local `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `NLP_URL=http://localhost:8000`, and `WEB_ORIGIN=http://localhost:3000`.

```bash
# Terminal 1: NLP
cd apps/nlp
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# Terminal 2: API + database
cd apps/api
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run seed
npm run start:dev

# Terminal 3: reminder worker
cd apps/api
npm run worker

# Terminal 4: web
cd apps/web
cp .env.example .env.local
npm install
npm run dev
```

The web app uses `NEXT_PUBLIC_API_URL` and sends credentials with requests. For local browser development, use `http://localhost:3001`. The API stores uploads in local `uploads` storage by default. When `S3_ENDPOINT`, credentials, and `S3_BUCKET` are configured, it stores documents in S3-compatible storage (MinIO in Docker); if an upload to object storage fails, it falls back to local disk.

## CSV import
Use `infra/sample-import.csv`. Required headers: `company,roleTitle,url,stage,location,source`. Upload it as multipart form field `file` to `POST /import/csv`.

## API endpoint reference
All routes except register/login and `/health` require a JWT cookie or `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Create account / sign in |
| GET | `/auth/me` | Current user |
| GET, POST | `/applications` | List (search/stage) / create |
| GET, PATCH, DELETE | `/applications/:id` | Read / update / delete |
| PATCH | `/applications/:id/stage` | Move pipeline stage |
| POST | `/applications/:id/extract-skills` | Extract JD skills |
| GET, POST, PATCH, DELETE | `/companies`, `/contacts` | Company and contact CRUD |
| POST, PATCH, DELETE | `/tasks` and `/tasks/:id` | Create, toggle, remove reminders |
| GET | `/tasks/:id/ics` | Download calendar event |
| POST | `/docs/upload` | Upload document |
| GET, DELETE | `/docs/:id/download`, `/docs/:id` | Download / delete |
| POST, DELETE | `/notes`, `/notes/:id` | Add / delete note |
| POST | `/import/csv`, `/import/quick-add` | Bulk import / quick add |
| GET | `/reports/summary` | KPI, funnel, weekly counts |

## Tests
API: `cd apps/api && npm test -- --runInBand` (requires a test database). Browser flow: `cd apps/web && npx playwright test`.
