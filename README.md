# AdapterLab

Plataforma **local** para el ciclo completo de adaptadores de fine-tuning eficiente en parámetros: desde el dataset hasta el chat local.

Con AdapterLab puedes importar JSONL conversacional, fijar un modelo de Hugging Face, entrenar con **SFT + LoRA / QLoRA**, registrar el adaptador con su linaje, evaluarlo frente al modelo base y desplegar un endpoint de inferencia en tu máquina — sin cuentas, multi-tenant ni nube obligatoria.

---

## ¿Para quién es?

- Quien quiera **experimentar con LoRA/QLoRA** sin montar un stack ML a mano.
- Laboratorios o equipos que necesitan un flujo **reproducible** (revisiones fijadas, datasets inmutables, checksums).
- Usuarios con GPU local (o un agente remoto) que prefieren **UI + API en loopback** (`127.0.0.1`).

---

## Qué puedes hacer

| Paso | Capacidad |
|---|---|
| Proyectos | Organizar trabajo por proyecto |
| Modelos | Buscar en Hugging Face y fijar una revisión concreta |
| Datasets | Subir JSONL, validar y versionar de forma inmutable |
| Entrenamiento | SFT con LoRA o QLoRA (presets o parámetros custom) |
| Jobs | Seguir estado, logs, métricas y cancelación |
| Adaptadores | Registrar versiones con linaje y exportar ZIP/carpeta |
| Evaluaciones | Comparar base vs adaptador sobre el mismo dataset |
| Deployments | Endpoint local de chat (OpenAI-compatible) + playground |
| Remoto | Enviar el mismo job a un agente GPU externo |
| Operación | `doctor`, backup/restore, limpieza de staging |

---

## Arquitectura (visión general)

AdapterLab es un **monolito modular** (API Node) más procesos Python dedicados a ML e inferencia. PostgreSQL es la fuente de verdad; Redis Streams solo transporta notificaciones de trabajo.

```text
┌─────────────┐     REST + SSE      ┌──────────────────┐
│  Web (React)│ ◄──────────────────► │  API (Fastify)   │
└─────────────┘                     │  monolito modular│
                                    └────────┬─────────┘
                         ┌───────────────────┼───────────────────┐
                         ▼                   ▼                   ▼
                  PostgreSQL            Redis Streams      Disco local
                  (metadatos/jobs)      (cola de jobs)   (~/.adapterlab)
                                             │
                                             ▼
                                    ┌────────────────┐
                                    │  ML Worker     │──► GPU / CUDA
                                    │  (Python)      │──► Hugging Face
                                    └────────────────┘
                                             │
                    Deployment supervisor ───► Inference runtime (Python)
```

| Componente | Rol |
|---|---|
| **Web** | UI local (Vite). Solo habla con la API. |
| **API** | Validación de dominio, jobs, artefactos, deployments. No carga pesos de modelos. |
| **PostgreSQL** | Metadatos, estado de jobs, linaje. |
| **Redis Streams** | Despertar al worker (`adapterlab:jobs`). |
| **ML Worker** | Entrena, evalúa, exporta; reclama jobs de forma idempotente. |
| **Inference runtime** | Proceso por deployment: base + adaptador en `127.0.0.1`. |
| **Remote agent** (opcional) | Mismo contrato de job en un host GPU externo. |

Detalle técnico: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · modelo de datos: [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

---

## Lenguajes y stack

| Capa | Lenguaje / runtime | Tecnologías principales |
|---|---|---|
| Frontend | **TypeScript** | React, Vite, React Router |
| API | **TypeScript** (Node.js 22+) | Fastify, Drizzle ORM |
| Contratos compartidos | TypeScript + JSON fixtures | Validación TypeBox / esquemas versionados |
| Worker ML | **Python** 3.12+ | Transformers, PEFT, TRL, Accelerate, bitsandbytes |
| Inferencia | **Python** | Transformers + PEFT (chat completions local) |
| Agente remoto | **Python** | Mismo `TrainingJobSpec` que el worker local |
| Persistencia | — | PostgreSQL, Redis |
| Empaquetado | — | pnpm workspaces, uv, Docker Compose (Postgres + Redis) |

**Monorepo (resumen):**

```text
apps/web/                 # UI React
apps/api/                 # API Fastify
services/ml-worker/       # Worker de entrenamiento / evaluación
services/inference-runtime/
services/remote-agent/
packages/contracts/       # Esquemas y fixtures compartidos
infra/compose.yaml        # PostgreSQL + Redis
docs/                     # Arquitectura, guías, ADRs
```

---

## Requisitos

- **Node.js** 22+ (Node 24 compatible)
- **pnpm** 9 (`corepack enable` o `npm install -g pnpm@9`)
- **Python** 3.12+ y [**uv**](https://docs.astral.sh/uv/)
- **Docker Desktop** (o Docker Engine) para PostgreSQL + Redis
- Opcional: **NVIDIA CUDA** + bitsandbytes para QLoRA / GPU

| Plataforma | UI / datasets | LoRA (CPU) | QLoRA | Inferencia local |
|---|---|---|---|---|
| Windows 10/11 + Docker | Sí | Sí (lento) | Sí con CUDA | Sí |
| macOS 13+ | Sí | Sí (CPU) | No (bnb) | Sí (CPU) |
| Linux x86_64 | Sí | Sí | Sí con CUDA | Sí |

Más detalle: [`docs/OS_SUPPORT.md`](docs/OS_SUPPORT.md).

---

## Instalación rápida

```bash
# 1. Entorno
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
pnpm install
uv sync --all-packages

# 2. Infra y migraciones
pnpm infra:up
pnpm db:migrate
pnpm doctor

# 3. Procesos (tres terminales)
pnpm dev:api
pnpm dev:web
uv run --package adapterlab-worker python -m adapterlab_worker --run
```

| Servicio | URL |
|---|---|
| UI | [http://127.0.0.1:5173](http://127.0.0.1:5173) |
| Health API | [http://127.0.0.1:8787/api/v1/system/health](http://127.0.0.1:8787/api/v1/system/health) |

Sin GPU puedes gestionar proyectos y datasets; el entrenamiento serio y QLoRA necesitan CUDA (o un agente remoto).

---

## Guía de usuario

La UI trabaja siempre en el contexto de un **proyecto** (selector arriba a la izquierda). El recorrido es:

**Proyectos → Modelos → Datos → Entrenamiento → Adaptadores → Evaluaciones → Despliegues**

Comprueba hardware y el worker en **Diagnóstico** antes de un entrenamiento serio.

Guía paso a paso con capturas de pantalla (ES): **[`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)**  
Agente GPU remoto: [`docs/REMOTE_AGENT.md`](docs/REMOTE_AGENT.md)

```bash
pnpm backup
pnpm restore -- --from ~/.adapterlab/backups/adapterlab-<stamp> --yes
```

Artefactos y datos viven fuera del repo (`~/.adapterlab/`, configurable con `ADAPTERLAB_DATA_DIR`).

---

## Comandos útiles

| Comando | Qué hace |
|---|---|
| `pnpm doctor` | Valida toolchain, Compose, disco y defaults de loopback |
| `pnpm infra:up` / `infra:down` | Arranca / para Postgres + Redis |
| `pnpm db:migrate` | Aplica migraciones Drizzle |
| `pnpm dev:api` / `dev:web` | API y UI en desarrollo |
| `pnpm backup` / `pnpm restore` | Copia / restaura Postgres + artefactos |
| `pnpm test` / `pnpm test:py` | Tests TypeScript / Python |
| `pnpm lint` / `pnpm lint:py` | Lint TS / Ruff |

---

## Limitaciones de v1

- **Unsloth** y **vLLM** no están habilitados (solo documentados como evolución).
- QLoRA / rutas CUDA: Linux o Windows + NVIDIA; macOS orientado a CPU/LoRA.
- Un usuario local; sin cuentas ni colaboración.
- Sin DPO, RLHF, fine-tuning completo ni multimodal.
- Bind público de API/inferencia rechazado por defecto.

Notas de versión: [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md).

---

## Documentación

| Documento | Contenido |
|---|---|
| [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) | Guía de usuario con capturas (ES) |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Arquitectura detallada |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Entidades y persistencia |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Seguridad local-first |
| [`docs/OS_SUPPORT.md`](docs/OS_SUPPORT.md) | Matriz de SO |
| [`docs/REMOTE_AGENT.md`](docs/REMOTE_AGENT.md) | Agente GPU remoto |
| [`docs/E2E_CHECKLIST.md`](docs/E2E_CHECKLIST.md) | Checklist de aceptación |
| [`docs/adr/`](docs/adr/) | Decisiones por fase |

Índice del blueprint: [`docs/README.md`](docs/README.md).
