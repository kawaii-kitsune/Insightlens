# InsightLens

InsightLens is a deploy-ready NLP analyzer that scores sentiment, clusters topics, and surfaces keywords with a bold visual dashboard.

## Features

- Paste text or upload CSV files for analysis
- Sentiment scoring with distribution and trend charts
- Topic clustering with top-term summaries + rename/merge
- Auto highlights for top positives/negatives
- Optional evaluation endpoint with confusion matrix
- Export analysis to CSV or JSON
- Shareable snapshot report links (short links if Supabase is set)
- Projects, saved runs, and compare mode
- Alerting demo with webhook simulator

## API

### POST `/api/analyze`

```json
{
  "documents": [{ "id": "doc-1", "text": "Great onboarding experience." }],
  "topics": 4,
  "mode": "fast"
}
```

### POST `/api/evaluate`

```json
{
  "labeled": [{ "text": "Slow response", "label": "negative" }]
}
```

### POST `/api/share`

```json
{
  "payload": { "analysis": { "summary": { "total": 3 } }, "generatedAt": "...", "mode": "fast" }
}
```

## Run locally

```bash
npm install
npm run dev
```

Then open `http://localhost:3000`.

## Deploy

- Vercel: import the repo and deploy with defaults.
- Render/Fly: use `npm install` and `npm run build` with `npm run start`.

## Environment variables

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
HUGGINGFACE_API_TOKEN=
HUGGINGFACE_MODEL=cardiffnlp/twitter-roberta-base-sentiment-latest
```

`HUGGINGFACE_API_TOKEN` enables the accurate sentiment mode.

## Supabase schema (recommended)

```sql
create table projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  created_at timestamptz default now()
);

create table runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references projects(id) on delete cascade,
  payload jsonb not null,
  created_at timestamptz default now()
);

create table share_links (
  id uuid primary key default gen_random_uuid(),
  payload jsonb not null,
  created_at timestamptz default now()
);
```

For public share links, add RLS policies that allow `insert` and `select` on `share_links`.

## Notes

- CSV label column accepts `positive`, `neutral`, or `negative`.
- CSV date column enables the sentiment trend chart.
- Topic clustering uses TF-IDF + k-means for quick, deterministic results.
