# Backend Engineering Assessment — Submission

This repository contains the completed assessment across two services:

- **python-service/** — InsightOps: FastAPI + SQLAlchemy (Part A)
- **ts-service/** — TalentFlow: NestJS + TypeORM (Part B)

---

## Prerequisites

- Docker
- Python 3.12
- Node.js 22+
- npm

---

## Start Postgres

```bash
docker compose up -d postgres
```

Starts PostgreSQL on `localhost:5432`:
- database: `assessment_db`
- user: `assessment_user`
- password: `assessment_pass`

---

## Part A — Python Service (InsightOps)

### Setup

```bash
cd python-service
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

### Run Migrations

```bash
python -m app.db.run_migrations up
```

### Start the Service

```bash
uvicorn app.main:app --reload --port 8000
```

### Run Tests

```bash
pytest
```

### API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/briefings` | Create a new briefing |
| GET | `/briefings/{id}` | Retrieve a briefing |
| POST | `/briefings/{id}/generate` | Generate HTML report |
| GET | `/briefings/{id}/html` | Fetch rendered HTML |

### Example Request

```bash
curl -X POST http://localhost:8000/briefings \
  -H "Content-Type: application/json" \
  -d '{
    "companyName": "Acme Holdings",
    "ticker": "acme",
    "sector": "Industrial Technology",
    "analystName": "Jane Doe",
    "summary": "Acme is benefiting from strong enterprise demand.",
    "recommendation": "Monitor before increasing exposure.",
    "keyPoints": ["Revenue grew 18% YoY.", "Guidance raised."],
    "risks": ["Top 2 customers = 41% of revenue."],
    "metrics": [{"name": "Revenue Growth", "value": "18%"}]
  }'
```

---

## Part B — TypeScript Service (TalentFlow)

### Setup

```bash
cd ts-service
npm install
cp .env.example .env
```

Optionally add a Gemini API key to `.env`:
```
GEMINI_API_KEY=your_key_here
```
If `GEMINI_API_KEY` is not set, the service falls back to the `FakeSummarizationProvider`.

### Run Migrations

```bash
npm run migration:run
```

### Start the Service

```bash
npm run start:dev
```

### Run Tests

```bash
npm test
```

### Authentication

All endpoints require two headers:
- `x-user-id`: any string user identifier
- `x-workspace-id`: the workspace the recruiter belongs to

### API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/candidates/:candidateId/documents` | Upload a document |
| POST | `/candidates/:candidateId/summaries/generate` | Request async summary generation |
| GET | `/candidates/:candidateId/summaries` | List summaries |
| GET | `/candidates/:candidateId/summaries/:summaryId` | Get a single summary |

### Example Workflow

```bash
# 1. Create a candidate via existing sample endpoint
curl -X POST http://localhost:3000/sample/candidates \
  -H "x-user-id: u1" -H "x-workspace-id: ws1" \
  -H "Content-Type: application/json" \
  -d '{"fullName": "Alice Smith", "email": "alice@example.com"}'

# 2. Upload a document (use the candidate id returned above)
curl -X POST http://localhost:3000/candidates/<candidateId>/documents \
  -H "x-user-id: u1" -H "x-workspace-id: ws1" \
  -H "Content-Type: application/json" \
  -d '{"documentType": "resume", "fileName": "alice-cv.pdf", "rawText": "Alice has 5 years of backend engineering experience..."}'

# 3. Request summary generation
curl -X POST http://localhost:3000/candidates/<candidateId>/summaries/generate \
  -H "x-user-id: u1" -H "x-workspace-id: ws1"

# 4. List summaries
curl http://localhost:3000/candidates/<candidateId>/summaries \
  -H "x-user-id: u1" -H "x-workspace-id: ws1"
```

---

## NOTES

See [NOTES.md](./NOTES.md) for design decisions, schema choices, and future improvements.
