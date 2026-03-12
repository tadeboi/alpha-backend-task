# Design Notes

## Part A — Python Service

### Schema Design
- `briefings` holds the main record including a `rendered_html` TEXT column. This avoids a separate report storage table and keeps retrieval simple. For large scale, this could move to object storage.
- `briefing_points` stores both `key_point` and `risk` entries in a single table, distinguished by a `point_type` column. This is simpler than two separate tables and query patterns are identical.
- `briefing_metrics` has a unique constraint on `(briefing_id, name)` enforced at the DB level, in addition to the Pydantic validator.
- `display_order` on both child tables preserves insertion order during rendering.

### Validation
Validation lives entirely in the Pydantic schema (`BriefingCreate`). The `field_validator` approach keeps rules co-located with the schema rather than scattered in the service layer. Ticker normalisation happens here too so the service layer always receives clean data.

### Report Generation
The formatter is a separate class (`ReportFormatter`) that produces a `ReportViewModel` dataclass from ORM objects before rendering. This decouples the template from ORM internals and makes the view model independently testable. Jinja2 autoescaping is enabled so user input is always HTML-safe.

### Tradeoffs
- Rendered HTML is stored in the DB column for simplicity. In production I'd write it to S3/GCS and store the key.
- No pagination on list endpoints — acceptable for the scope of this task.

---

## Part B — TypeScript Service

### LLM Provider Strategy
The `SUMMARIZATION_PROVIDER` token is resolved at startup: if `GEMINI_API_KEY` is present, the `GeminiSummarizationProvider` is used; otherwise the `FakeSummarizationProvider` is injected. This means the application code never branches on provider type — it only calls `generateCandidateSummary()`.

The Gemini response is parsed and validated before being persisted. If the JSON is malformed or missing required fields (`score`, `summary`), the worker catches the error, sets `status = 'failed'`, and stores the error message — it never persists garbage data.

**LLM Provider used:** Google Gemini 2.0 Flash via `generativelanguage.googleapis.com`.  
**API Key:** Obtain a free key from [Google AI Studio](https://aistudio.google.com/). Add to `.env` as `GEMINI_API_KEY`.  
**Tests:** Tests use `FakeSummarizationProvider` exclusively — no live API calls.

### Async Worker Pattern
The queue (`QueueService`) is an in-memory store (as provided in the starter). Summary generation is fire-and-forget: the controller returns `202 Accepted` immediately with the `summaryId`, and the worker processes in the background. The summary record starts as `pending` and transitions to `completed` or `failed`. This is the correct pattern even with an in-memory queue — swapping to BullMQ or SQS later would only change the `enqueue` call.

### Access Control
`assertCandidateBelongsToWorkspace` is called at the start of every service method. It fetches the candidate and compares `workspaceId` to the authenticated user's `workspaceId`. Recruiters from workspace A cannot read or act on candidates in workspace B — they receive a `403 Forbidden`.

### Schema Design
- `candidate_documents.storage_key` stores a local path prefix (`uploads/<candidateId>/<uuid>-<filename>`). In production this would be an S3 object key.
- `candidate_summaries` uses `text[]` arrays for `strengths` and `concerns`. These are not queried independently so a join table would add unnecessary complexity.
- Both tables have FK → `sample_candidates` with `ON DELETE CASCADE`.

### What I'd Improve With More Time
- Replace in-memory queue with BullMQ (Redis-backed) for true async + retry logic.
- Add pagination to list endpoints.
- Add integration/e2e tests using a test database.
- Introduce a proper storage abstraction for document files (S3/local adapter).
- Add OpenAPI decorators (`@ApiProperty`) for documentation.
- Add a `promptVersion` enum and migration path for prompt changes.
