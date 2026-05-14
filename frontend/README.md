# TrafficOps Dashboard

Frontend + backend for the COMP4651 Group 3 traffic monitoring system. A real-time analytics dashboard that visualizes traffic camera observations, trends, predictions, and system health.

## Features

- **Overview** — Real-time traffic volume by region with adaptive status indicators, latency trends, and share distribution
- **Trends** — Time-series charts with adaptive granularity (5min / 15min / 30min / 1h) based on selected time range
- **Map** — Interactive Leaflet map showing active camera locations with color-coded traffic levels
- **Predictions** — Spark-powered traffic forecasts with confidence intervals and backtesting metrics
- **Raw Data** — Sortable, filterable observation table with CSV export, region/district filters, and image previews
- **System Health** — Real-time service status, pod monitoring, and pipeline latency tracking

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 19, Vite, React Router 7, Tailwind CSS 3 |
| Charts | Chart.js 4, react-chartjs-2 |
| Map | Leaflet, react-leaflet |
| Icons | lucide-react |
| Backend | FastAPI, Uvicorn, psycopg2 |
| Database | PostgreSQL (K8s) |
| Infrastructure | minikube, Kubernetes, OpenFaaS, MinIO |

## Project Structure

```
frontend/
├── backend/               # FastAPI backend
│   ├── main.py            # API endpoints
│   ├── requirements.txt   # Python deps
│   ├── venv/              # Virtual environment
│   ├── seed_fake_data.py  # Dev data generator
│   └── clear_fake_data.py # Cleanup script
├── dashboard/             # React SPA
│   ├── src/
│   │   ├── App.jsx        # Root layout + routing
│   │   ├── api.js         # API client helpers
│   │   ├── components/    # Page components
│   │   │   ├── Dashboard.jsx
│   │   │   ├── RegionChart.jsx
│   │   │   ├── TrafficMap.jsx
│   │   │   ├── Predictions.jsx
│   │   │   ├── RawData.jsx
│   │   │   ├── SystemHealth.jsx
│   │   │   ├── InfoTooltip.jsx
│   │   │   └── ErrorBoundary.jsx
│   │   └── lib/
│   │       └── utils.js   # Formatting, granularity helpers
│   └── package.json
├── ports.bat              # Centralized port configuration (edit to change ports)
├── generate-stack.bat     # Generates openfaas/stack.yaml.local from template
├── stack.template.yaml    # Template for OpenFaaS stack (uses port placeholders)
├── start-all.bat          # Interactive launch menu (recommended entry point)
├── start-dev.bat          # Start backend + frontend + port-forwards
├── start-poller.bat       # Start camera poller + OpenFaaS port-forward
└── stop-all.bat           # Stop all services
```

## Prerequisites

- Windows 10/11 with PowerShell
- Docker Desktop (running)
- minikube
- kubectl
- Node.js 20+ and npm
- Python 3.11+

> The backend expects a Kubernetes cluster with PostgreSQL deployed. See the project root [`deploy/`](../deploy/) directory for K8s manifests.

## Getting Started

### 1. Install dependencies

```bash
# Backend
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt

# Frontend
cd ../dashboard
npm install
```

### 2. Start via the launch menu (recommended)

From the `frontend/` directory:

```batch
start-all.bat
```

An interactive menu with these options:

| Option | Action |
|--------|--------|
| `[1] Dev Mode` | Start backend + frontend + port-forwards |
| `[2] Poller Mode` | Start camera poller + OpenFaaS port-forward |
| `[3] Full Stack` | Dev Mode + Poller Mode together |
| `[R] Fresh Start` | Full reset: stop all → optionally clear DB → re-import cameras → generate config → deploy MinIO / Spark / HPA → start Full Stack |
| `[4] Monitoring` | Deploy Prometheus + Grafana (first run); port-forward Grafana (`http://localhost:3001`) |
| `[5] Stop All` | Kill all terminals and background processes |
| `[6] Run Prediction` | Manually trigger a one-time Spark prediction job |
| `[7] Schedule` | Enable or disable the hourly prediction CronJob |
| `[S] System Status` | Show YOLO, HPA, DB, CronJob, and observation counts |
| `[Q] Quit` | Exit the menu |

### 3. Start the development environment (direct)

If you prefer not to use the menu, run individual scripts directly:

```batch
start-dev.bat
```

This launches four terminals:

| # | Service | Local Endpoint | Notes |
|---|---------|---------------|-------|
| 1 | Postgres port-forward | `localhost:15432` | K8s → local |
| 2 | MinIO port-forward | `localhost:31090` | Snapshots / images |
| 3 | FastAPI backend | `http://127.0.0.1:8000` | Auto-reload enabled |
| 4 | Vite dev server | `http://localhost:3000` | Hot module replacement |

> `start-dev.bat` also auto-imports camera metadata from XML if the database is empty.

### Manual start (without batch files)

If you want full control, open separate terminals and run each service manually:

> **Note for teammates with self-managed infrastructure:**
> If you run Postgres and MinIO outside Kubernetes (e.g., via Docker or bare-metal), you **do not need** the port-forwards (Terminals 1 & 2). Instead, set environment variables when starting the backend:
> ```batch
> set DB_HOST=localhost
> set DB_PORT=5432
> set MINIO_ENDPOINT=localhost:9000
> ```
> Then skip to Terminal 3.

**Terminal 1 — Postgres port-forward**
```bash
kubectl port-forward svc/traffic-postgres 15432:5432
```

**Terminal 2 — MinIO port-forward**
```bash
kubectl port-forward svc/traffic-minio 31090:9000 31091:9001
```

**Terminal 3 — FastAPI backend**
```bash
cd frontend/backend
venv\Scripts\activate
uvicorn main:app --reload --port 8000
```

**Terminal 4 — React frontend**
```bash
cd frontend/dashboard
npm run dev
```

**Terminal 5 — Camera poller (optional)**
```bash
cd frontend/backend
venv\Scripts\activate
python ..\..\ingestion\camera_poller.py --camera-config ..\..\ingestion\cameras.generated.json --function-url http://127.0.0.1:8081/function/image-pipeline --interval-sec 30
```

> The poller requires the OpenFaaS gateway to be reachable. If it is not, start a port-forward first:
> ```bash
> kubectl port-forward -n openfaas svc/gateway 8081:8080
> ```

### 4. Start ingesting real data (optional)

```batch
start-poller.bat
```

Polls live traffic camera images through the OpenFaaS image pipeline and stores observations in PostgreSQL. Defaults to ~15 cameras; edit `ingestion/generate_camera_config.py` to change the sample size.

### 5. Stop everything

```batch
stop-all.bat
```

Closes all dev terminals and the poller. Prompts to stop minikube as well.

## Available Scripts

| Script                        | Purpose                                           |
| -------------------------------| ---------------------------------------------------|
| `start-all.bat`               | Interactive launch menu (recommended entry point) |
| `start-dev.bat`               | Launch backend, frontend, and port-forwards       |
| `start-dev.bat --skip-checks` | Skip pre-flight checks (faster restart)           |
| `start-poller.bat`            | Launch the camera poller for live data ingestion  |
| `stop-all.bat`                | Stop all services                                 |
| `stop-all.bat --no-pause`     | Stop without waiting for keypress                 |

## API Endpoints (Backend)

| Endpoint | Description |
|----------|-------------|
| `GET /api/cameras` | Camera list with optional `region`, `district`, `active_only` filters |
| `GET /api/trends` | Aggregated traffic trends with configurable `granularity` |
| `GET /api/latency-trend` | Pipeline latency over time |
| `GET /api/raw-data` | Paginated observations with region/district filters |
| `GET /api/raw-data/export` | CSV export |
| `GET /api/predictions` | Spark-generated traffic predictions |
| `GET /api/health` | System health status |
| `GET /api/k8s-resources` | Kubernetes pod/resource status |

All endpoints implement graceful degradation — missing tables or columns return empty arrays rather than crashing.

## Key Frontend Behaviors

- **Adaptive chart granularity** — Automatically switches bucket size (5min → 15min → 30min → 1h) based on the selected time range.
- **Active-only map** — The map only displays cameras that have live observations to avoid visual clutter from inactive markers.
- **Info tooltips** — Portal-based tooltips (`z-index: 9999`) on metrics and headers to explain calculations without clipping.
- **Dark mode** — Tailwind dark mode styling throughout; colors are CSS custom properties for consistency.

## Troubleshooting

| Symptom | Likely Cause | Fix |
|---------|-------------|-----|
| Dashboard is empty | No observations in DB | Run `start-poller.bat` or `backend/seed_fake_data.py` |
| Map shows few markers | Only ~15 cameras polled by default | Wait for poller, or expand camera config sample size |
| Snapshots not loading | MinIO port-forward not active | Ensure Dev Mode is running (MinIO starts with it) |
| Predictions page empty | Spark CronJob needs ≥20 rows | Wait 5–10 min, or trigger manually via K8s |
| Backend changes not picked up | Uvicorn auto-reload missed | Restart `[3] Backend (FastAPI)` terminal |

## License

Course project for COMP4651, HKUST. For academic use only.
