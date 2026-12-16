# Deployment & Operations Guide — CareerPilot AI

## 1. Prerequisites

- **Node.js:** v22+ LTS
- **MongoDB:** v7.0+ (local service or Docker container)
- **Redis:** v7.0+ (required starting Phase 14 for BullMQ schedules)
- **Playwright Chromium:** Installed via `npx playwright install chromium` (Phase 8+)
- **Google Cloud OAuth Credentials & Gemini API Key**

---

## 2. Environment Variables (`backend/.env`)

```env
NODE_ENV=development
PORT=4000
FRONTEND_URL=http://localhost:5173

MONGO_URI=mongodb://localhost:27017/careerpilot
REDIS_URL=redis://localhost:6379

JWT_SECRET=replace-with-64-char-random-hex
ENCRYPTION_KEY=replace-with-32-byte-base64-or-64-hex-key

GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash

GOOGLE_CLIENT_ID=your-google-oauth-client-id
GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
GOOGLE_REDIRECT_URI=http://localhost:4000/api/v1/google/callback
```

---

## 3. Local Development Runbook (Phases 1+)

1. Install dependencies from workspace root: `npm install`
2. Start MongoDB (and Redis from Phase 14 onward)
3. Run development servers: `npm run dev` (starts `backend` on `:4000` and `frontend` on `:5173`)
4. Run automated checks:
   - Typecheck: `npm run typecheck`
   - Unit/Integration tests: `npm test`
   - Playwright E2E (Phase 10+): `npm run test:e2e`

---

## 4. Docker & Production Architecture (Phase 16)

`docker-compose.yml` orchestrates four services on an isolated bridge network:
- `mongo` (persistent volume `mongo_data`)
- `redis` (persistent volume `redis_data` with AOF enabled)
- `backend` (API + BullMQ workers + Playwright Chromium dependencies; mounts `./data/resumes` and `./data/browser-profiles`)
- `frontend` (Nginx serving compiled Vite static bundle + reverse-proxying `/api/v1` to `backend`)

### Backup Recommendations
- Run scheduled `mongodump` snapshots of the `careerpilot` database.
- Google Sheets acts as an additional human-readable export/mirror, though MongoDB remains the authoritative backup target.
- Never commit `.env`, `./data/resumes`, or `./data/browser-profiles` to version control.
