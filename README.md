# RAN Pulse — Network Monitoring & Agentic AI RCA

Full-stack RAN Network & Event Monitoring platform featuring Multi-Model Agentic AI Root Cause Analysis (HITL + SoD), Offline GIS & Serving Cell Management, SLIMS Site Location Master (`v_slims_pws_radio`), Data Ops & Schema Drift Governance, Role-Based Access Control (RBAC), and Admin Mode (Live / Test Mode + Role Impersonation).

## Key Features

- **Network & Traffic Monitor**: Nationwide 4-level Thai geographic drill-down (Overview → Region → Province → District), Ratio-of-Sums 3G/4G/5G KPIs, Before/After traffic comparison.
- **Area, Event & Cell RCA**: Multi-Model Gemini Agentic AI RCA pipeline (Rule Pre-Filter → Fast Triage → Tool Calling + Vendor SOP RAG → Deep Synthesis → Vendor MML Safety Guardrail) with HITL Approval & Segregation of Duties (SoD).
- **Serving Cell Management**: 10 OpenStreetMap mass transit categories, offline SVG satellite map with Polygon draw/GeoJSON/WKT import, and Event Excel Template (`ROP_Activity_Add`) additive merge.
- **Site Location (`v_slims_pws_radio`)**: Full 28-column SLIMS site location management with Drag & Drop / Add File upload (`.xlsx`, `.csv`, `.tsv`), horizontal & transposed Excel support, dry-run Insert/Update preview, and `updatedBy` / `updatedAt` lineage.
- **Authentication, User Management & Admin Mode**: Session-token login (`Username + Password` for Production accounts; passwordless login for Test accounts), User CRUD, live editable Role-Permission Matrix, and Admin Mode (`LIVE` vs `TEST` + Switch User across all 7 roles).

## Default Accounts

| Type | Username | Password | Role |
| :--- | :--- | :--- | :--- |
| Production | `admin` | `admin123` | `ADMINISTRATOR` |
| Production | `somchai` | `rf1234` | `RF_ENGINEER` |
| Production | `pranee` | `app1234` | `APPROVER` |
| Production | `nattapon` | `de1234` | `DATA_ENGINEER` |
| Production | `wichai` | `mgmt1234` | `MANAGEMENT` |
| Production | `kanya` | `noc1234` | `NOC` |
| Production | `anucha` | `om1234` | `OM` |
| Test (QA) | `test_admin`, `test_rf`, `test_app`, `test_de`, `test_mgmt`, `test_noc`, `test_om`, `test_disabled` | *(Not required)* | All 7 Roles + Disabled |

---

## Local Development

**Prerequisites:** Node.js `>=20.19.0` (recommended Node.js 22 LTS)

```bash
npm install
cp .env.example .env
# Set GEMINI_API_KEY in .env (or .env.local) if testing Live Agentic AI RCA
npm run dev
```

- **Windows 1-Click Restart & Start**: Double-click `start-server.bat` to cleanly stop any existing server on port `3000`, start a fresh server, and open `http://localhost:3000/`.
- **Typecheck & Production Build**:
  ```bash
  npm run lint
  npm run build
  npm run start:prod
  ```

---

## Push to GitHub

```bash
git init
git branch -M main
git add .
git commit -m "Initial commit: RAN Pulse full-stack platform"
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

GitHub Actions CI (`.github/workflows/ci.yml`) automatically runs `npm ci`, `npm run lint`, and `npm run build` on every push and pull request.

---

## Deploy on Railway (Recommended for Full-Stack)

`railway.json` and `Dockerfile` are pre-configured (`healthcheckPath: /api/v1/health`).

1. Connect your GitHub repository in [Railway](https://railway.com) → **New Project → Deploy from GitHub Repo**.
2. Railway automatically detects `railway.json`:
   - **Build Command**: `npm run build`
   - **Start Command**: `npm run start:prod`
   - **Healthcheck**: `/api/v1/health`
3. Add Environment Variables in Railway **Variables**:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=<your-gemini-api-key>` *(required for live AI RCA)*
   - `CORS_ORIGIN=https://<your-vercel-domain>.vercel.app` *(only if using Vercel Frontend)*
4. Generate a Public Domain under **Settings → Networking**.

---

## Deploy on Vercel

### Option A: Hybrid (Recommended — Vercel Frontend + Railway Backend)
1. Deploy Backend on Railway first and copy its domain (`https://<service>.up.railway.app`).
2. Import your GitHub repository in [Vercel](https://vercel.com) (auto-detects Vite via `vercel.json`).
3. Set Environment Variable in Vercel:
   - `VITE_API_BASE_URL=https://<service>.up.railway.app/api/v1`
4. Set `CORS_ORIGIN=https://<your-project>.vercel.app` in Railway.

### Option B: Vercel Full-Stack (Frontend + Serverless API)
1. Import your GitHub repository in Vercel **without** setting `VITE_API_BASE_URL`.
2. Add `GEMINI_API_KEY` in Vercel Environment Variables.
3. `vercel.json` routes `/api/*` to `api/index.ts` (Express Serverless Function).
   > **Note**: Because the prototype uses in-memory storage, serverless cold starts do not persist edits across instances. For persistent cloud storage, deploy the backend on Railway with PostgreSQL (`docs/postgresql_schema.sql`).
