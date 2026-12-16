# Nexus Research Agent

**[Open the free workspace](https://axsh06.github.io/nexus-research-agent/)** · [Watch the walkthrough](demo.webm) · [Evaluation](evaluation/results.json)

Nexus turns a topic into a source-backed research brief. Try **Solar energy**, choose Quick and start. Open the query log, follow an original link and compare the wording with the selected passage. Save a report as Markdown or JSON, or use Print → Save as PDF.

![Research workspace](preview.png)

## Two ways to run

| | GitHub Pages | Docker on your machine |
|---|---|---|
| Search | Wikipedia introductions and Crossref abstracts | Same providers with a Python tool dispatcher |
| Planning | Editable keywords and bounded query expansion | LangGraph with structured Qwen tool selection or manual queries |
| Writing | Extractive report plus optional Qwen2.5 0.5B in a Web Worker | Qwen2.5 3B writer and separate review call |
| Storage | Browser local storage | PostgreSQL, account sessions and pgvector |
| Follow-up | Search quotes | Semantic retrieval from one report or all of your own indexed reports |
| Execution | Keep the tab open | Background jobs with SSE and checkpoints |

The free site works without the developer's computer. Queries are sent to Wikimedia and Crossref. AI summary downloads roughly 500 MB from external model hosting and runs on the visitor's device. A cold start may take several minutes. Browser storage is device-specific, quota-limited and visible to anyone using the same browser profile. Use public topics. The browser model can invent details and omit or mislabel references. Only the excerpts are mechanically matched.

## Local setup

Start Docker Desktop and Ollama. In the repository root run

```sh
ollama pull qwen2.5:3b
ollama pull qwen3-embedding:0.6b
docker compose up -d --build
```

Open [Nexus](http://localhost:8240), create an account with a 3–40 character Latin username and a unique password of at least 10 characters. Leave the query plan blank for automatic planning. With a custom plan, put one query per line. Interface choices are Russian, English and Kazakh. Source language is preserved. The language selector does not guarantee availability of translated evidence.

[FastAPI docs](http://localhost:8240/docs) share your browser session. Use `docker compose down` to stop services while retaining the database. The stack binds to loopback. Do not expose it directly to the internet. Run a single API process, since startup pauses previously running jobs. The built-in development password can be changed before database initialization using DB_PASSWORD in .env.

## Workflow

```mermaid
flowchart LR
 A[Topic] --> B[Plan tool calls]
 B --> C[Search fixed API hosts]
 C --> D[Deduplicate and select excerpts]
 D -->|More evidence within budget| C
 D --> E[Draft cited statements]
 E --> F[Check quotes and review support]
 F --> G[Report and semantic index]
```

Quick, Standard and Deep cap searches at 3, 8 and 15 and sources at 5, 15 and 30. Fixed endpoints prevent the model from choosing arbitrary network destinations. Up to three calls run in parallel. A stop invalidates the previous job revision. In-flight requests can finish but cannot overwrite a resumed run. Time budgets are checked between nodes. Failed tools are visible in the log. A missing abstract is skipped. Search ranking and available evidence vary over time.

The API persists progress after each node. Try POST /api/v1/research with {"topic":"Solar energy","mode":"quick","lang":"en"}. Follow /api/v1/research/{id}/events, then inspect /sources, /report or /export under that run. POST /chat with a question and optional memory=true to search across your account. Memory defaults to the current report. Analytics count research calls and model tokens when reported, excluding embeddings and separate follow-up prompts.

## Validation

With the database running and Python 3.13 or 3.14 installed

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m pytest -q
python -m evaluation.benchmark
python -m evaluation.compare
```

Tests exercise authentication, cross-account denial, cancellation, resumption, graph limits, citation rejection, missing sources and semantic follow-ups. They use a real database with stubbed search and model responses. The two evaluation commands use real external services.

In a live [50-title extraction check](evaluation/results.json), 49 introductions were available and 48 yielded exact sentences. This tests extraction from preselected Wikipedia pages. It does not measure end-to-end accuracy. [Comparison](evaluation/comparison.json) runs a direct model call, a single lookup and a full workflow on solar energy. The [initial run](evaluation/first-pass.json) rejected all drafted findings in both search modes, prompting a change to separate citation numbers from numerical claims. A single example cannot establish model superiority.

The reviewer uses the same underlying model and can reject sound findings or accept unsupported ones. Review checks evidence alignment, not independent truth. Original sources can disagree, contain errors or have incomplete abstracts. Verify claims before relying on them. There is no arbitrary website crawler, paid search service, hosted user database or guaranteed access to full papers.

## Development

The frontend uses Next.js, React and TypeScript. Run `cd frontend && npm ci && npm run build` to create the static export. GitHub Actions publishes frontend/out to Pages from main. The Docker build copies the same export into FastAPI. The Pages asset prefix is /nexus-research-agent, so update next.config.mjs and the worker URL if you rename the repository.

## Data sources

[Wikipedia](https://www.wikipedia.org/) excerpts link to the contributing articles and are subject to [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/). [Crossref](https://www.crossref.org/) provides DOI metadata. Abstract rights vary by publisher. Exported reports retain source links.
