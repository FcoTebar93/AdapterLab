# AdapterLab

Local-first platform for the lifecycle of parameter-efficient fine-tuning adapters (SFT + LoRA / QLoRA).

This repository is currently at **Phase 1**: projects, local compute-target heartbeat, hardware diagnostics, and Hugging Face model revision pinning. Training, datasets, adapters, evaluation and deployment are intentionally not implemented yet.

Architecture docs live in [`docs/`](docs/).

## Prerequisites

- Node.js **22+** (Node 24 works)
- [pnpm 9](https://pnpm.io/) (`corepack enable` or `npm install -g pnpm@9`)
- [uv](https://docs.astral.sh/uv/) for Python packaging
- Python **3.12+**
- Docker Desktop (PostgreSQL + Redis via Compose)

## Quick start

```bash
# 1) Environment
cp .env.example .env          # PowerShell: Copy-Item .env.example .env

# 2) Install
pnpm install
uv sync --all-packages

# 3) Infrastructure (Postgres 16 + Redis 7 on loopback)
pnpm infra:up

# 4) Apply Phase 1 migrations
pnpm db:migrate

# 5) Optional doctor
pnpm doctor

# 6) API + UI (separate terminals)
pnpm dev:api
pnpm dev:web
```

Open the UI at [http://127.0.0.1:5173](http://127.0.0.1:5173).  
API health: [http://127.0.0.1:8787/api/v1/system/health](http://127.0.0.1:8787/api/v1/system/health).  
Capabilities: [http://127.0.0.1:8787/api/v1/system/capabilities](http://127.0.0.1:8787/api/v1/system/capabilities).

Worker connectivity / hardware probe / local heartbeat (no model weights downloaded):

```bash
uv run --package adapterlab-worker python -m adapterlab_worker --health-check
uv run --package adapterlab-worker python -m adapterlab_worker --probe
uv run --package adapterlab-worker python -m adapterlab_worker --heartbeat
```

Inference runtime skeleton:

```bash
uv run --package adapterlab-runtime python -m adapterlab_runtime
```

## Repository layout

| Path | Role |
|---|---|
| `apps/web` | React + Vite UI (loopback) |
| `apps/api` | Fastify modular monolith |
| `services/ml-worker` | Python Redis Streams worker (health/probe/heartbeat in Phase 1) |
| `services/inference-runtime` | Python serving process (skeleton) |
| `packages/contracts` | Shared TypeBox schemas + fixtures |
| `packages/config` | Shared ESLint / TS / Prettier bases |
| `infra/compose.yaml` | PostgreSQL + Redis only |

## Scripts

| Command | Purpose |
|---|---|
| `pnpm lint` | ESLint across workspace packages |
| `pnpm typecheck` | TypeScript `--noEmit` |
| `pnpm test` | Vitest (TS) |
| `pnpm build` | Build packages/apps |
| `pnpm infra:up` / `pnpm infra:down` | Start/stop Compose services |
| `pnpm doctor` | Check Node/pnpm/uv/Docker/.env |
| `pnpm dev:up` | Doctor + start Compose |
| `pnpm db:migrate` | Apply Drizzle SQL migrations |
| `uv run pytest` | Python unit tests |
| `uv run ruff check .` | Python lint |

## Default ports (loopback)

| Service | Address |
|---|---|
| Web (Vite) | `127.0.0.1:5173` |
| API | `127.0.0.1:8787` |
| PostgreSQL | `127.0.0.1:15432` (container 5432) |
| Redis | `127.0.0.1:16379` (container 6379) |

Artifact root defaults to `~/.adapterlab/data` (`ADAPTERLAB_DATA_DIR`). Do not store datasets or model weights inside the git repository.

## Phase 1 acceptance

- Drizzle migrations create `projects`, `base_models`, `compute_targets` and `artifacts`.
- Project CRUD works in API + UI; a project can be selected locally.
- `GET /api/v1/system/capabilities` reflects the latest worker heartbeat and explains missing CUDA.
- Worker `--probe` / `--heartbeat` report hardware without loading models.
- `GET /models/search` and `POST /models/resolve` use Hugging Face metadata only and persist an immutable revision.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and Python tests pass.
- No training, dataset, adapter, evaluation or deployment features exist yet.

## Next phase

Phase 2 adds JSONL dataset import and immutable dataset versioning. See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md).
