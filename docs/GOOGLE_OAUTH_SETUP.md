# Google OAuth 2.0 Setup & Token Security — CareerPilot AI

## 1. Least-Privilege OAuth Scopes

CareerPilot AI requests only the minimum scopes needed for Google Sheets creation/sync and Gmail draft creation:

```json
[
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.compose"
]
```

### Why These Exact Scopes?
- `spreadsheets`: Read, write, format, and manage tabs/charts inside spreadsheets the user connects or creates.
- `drive.file`: Non-sensitive scope granting access **only** to spreadsheets created by CareerPilot AI or explicitly opened/selected by the user—never exposing the rest of Google Drive.
- `gmail.compose`: Create, update, and manage **Gmail Drafts** without granting inbox-wide read permissions (`gmail.readonly` or restricted `mail.google.com`).

> **Note on Google Cloud Testing Mode:** For personal single-user use, configure the OAuth Consent Screen as **External (Testing)** and add your own Gmail address under **Test Users**. Note that Google Testing-mode refresh tokens expire after **7 days** unless the app is published or set to Internal (Google Workspace). CareerPilot AI detects expired/revoked refresh tokens cleanly (`invalid_grant`), marks the Google integration `Expired`, pauses sync/Gmail actions, and prompts one-click reconnection.

---

## 2. Google Cloud Console Setup Steps

1. Create a project in Google Cloud Console (e.g., `careerpilot-ai-personal`).
2. Enable **Google Sheets API**, **Google Drive API**, and **Gmail API**.
3. Configure **OAuth Consent Screen** (App name: `CareerPilot AI`, User support email: yours, Scopes: the 3 scopes above, Test users: your Gmail).
4. Create **OAuth 2.0 Client ID** (`Web application`):
   - Authorized JavaScript origin: `http://localhost:5173`
   - Authorized redirect URI: `http://localhost:4000/api/v1/google/callback`
5. Copy `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` into `backend/.env`.

---

## 3. OAuth Flow & Backend Token Storage

1. Frontend calls `GET /api/v1/google/auth-url`. Backend generates a cryptographically random `state` token (stored in short-lived HTTP-only cookie/session) and returns the Google consent URL with `access_type=offline` and `prompt=consent`.
2. Google redirects to `/api/v1/google/callback?code=...&state=...`.
3. Backend verifies `state`, exchanges `code` via `googleapis` OAuth2 client, encrypts `access_token` + `refresh_token` using **AES-256-GCM** (`ENCRYPTION_KEY` env secret), and stores only ciphertext + `iv` + `authTag` in the `integrations` collection.
4. Tokens are **never** returned to the frontend, logged to stdout/files, written to Google Sheets `Agent Activity Logs`, or sent to Gemini.
5. Clicking **Disconnect Integration** calls Google's token revocation endpoint (`oauth2Client.revokeToken(...)`), deletes encrypted tokens from `integrations`, and logs an audit entry.
