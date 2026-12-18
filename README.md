# Neo Files Transfer

**Neo Files Transfer** is a fast, secure, zero-egress cloud file transfer, APK distribution, and storage management platform. Built with **React 19 + Vite** (Web), **Flutter** (Android), **Supabase** (Auth, PostgreSQL, Realtime, Edge Functions), and a **Cloudflare Worker** S3 proxy, it lets users connect their own **Backblaze B2** or **Cloudflare R2** storage buckets (**BYOS — Bring Your Own Storage**) with full control over sharing, versioning, analytics, and multi-device sessions.

---

## Key Features

### 1. Multi-Node Cloud Storage (Backblaze B2 & Cloudflare R2)
- **Bring Your Own Storage (BYOS):** Connect Backblaze B2 (10 GB free, no card required) or Cloudflare R2 (10 GB free, unlimited egress) directly from Settings.
- **Live Storage Quota Tracking:** Real-time used/total capacity bars on both Web and Android (e.g., `241.5 MB of 10 GB used`).
- **One-Click Bucket Migration:** Seamlessly migrate existing files and folders between B2 and R2 storage nodes without breaking share links.

### 2. File Management, Versioning & Recycle Bin
- **Drag-and-Drop & Folder Uploads:** Upload individual files or nested folder trees with real-time progress tracking and visual drop-zone feedback.
- **File Version History:** Upload new versions (`v1`, `v2`, ...) of any file, inspect version history, or restore/download older builds from [VersionPage.jsx](web/src/pages/VersionPage.jsx).
- **Recycle Bin (Soft Delete):** Deleted items move to Trash (`deleted_at`) before permanent purge, preventing accidental data loss.
- **Media Preview & Quick Search (`Ctrl+K`):** Instant in-app previews for images, videos, and audio, plus a keyboard-driven command palette.

### 3. Advanced Sharing & APK Distribution
- **Granular Share Links:** Generate public or restricted links (`/s/:hash`), custom slugs, one-time-use links, expiry dates, max download limits, and **PIN-protected** downloads.
- **APK Release Distribution:** Dedicated release metadata for `.apk` files — **Developer / App Name**, collapsible **Release Notes / Changelog** (toggleable per-file), **QR Code** sharing, and a live **APK Version JSON API** (`get-version` / `VersionApiPage`) for in-app auto-updaters.
- **Client-Side Multi-File ZIP:** Select multiple files and download them bundled as a `.zip` archive via `jszip`.

### 4. Download Analytics & 30-Day Auto-Cleanup
- **Per-File Analytics:** Track total downloads, **Mobile vs. Desktop traffic**, OS/browser breakdown, and recent download sessions.
- **Automatic 30-Day Rolling Retention:** Logs in `file_download_logs` older than 30 days are automatically purged via `cleanup_old_file_download_logs(30)` (triggered by `pg_cron`, Cloudflare Worker, and Analytics modal), re-syncing `shared_files.download_count` so expired stats reset cleanly to `0` and keep the database lean.

### 5. Security, Multi-Device Sessions & Administration
- **Multi-Device Session Control (`user_sessions`):** View all logged-in **Website** and **Android** devices in `Settings -> Security -> Logged-in Devices` and remotely log out any session (enforced via Supabase Realtime `DELETE` + 6-second polling + window focus checks).
- **Biometric & PIN App Lock (Android):** Protect the mobile app with fingerprint/face unlock or a custom PIN.
- **Admin Console:** Approve/reject registrations (with email OTP verification), pause/resume accounts, toggle platform-wide **Maintenance Mode** or **Downloads**, inspect activity logs, and broadcast FCM push notifications.
- **Real-Time Alerts & Webhooks:** In-app Notification Bell, Android **FCM Push Notifications**, and **Discord / Telegram** download webhooks.

### 6. Theme-Adaptive UI & Branding
- **Clean SaaS Design:** Supports **Dark** (default on Web, persisted in `localStorage`) and **Light** modes across Landing, Console, and Download pages, plus System/Dark/Light modes on Android.
- **Theme-Adaptive SVG Logo:** Custom **Kinetic File Wing** vector logo (`NeoLogo.jsx`, `favicon.svg`, `neo_logo.dart`, and Android Adaptive/Material You `ic_launcher_monochrome.xml`) that dynamically adapts to Light/Dark themes.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Web Frontend** | React 19, Vite 6, Tailwind CSS 3, Radix UI (Dialog, Tabs), TanStack Query, Lucide Icons, JSZip, QRCode.react |
| **Mobile Client (Android)** | Flutter (Dart SDK ^3.12), Provider, Supabase Flutter, Dio, Firebase Core & Messaging (FCM), Local Auth (Biometrics), Permission Handler |
| **Backend & Database** | Supabase (PostgreSQL, Row-Level Security, Google OAuth, Realtime `postgres_changes`, Deno Edge Functions) |
| **Edge Proxy & S3 Signing** | Cloudflare Workers (`cloudflare/worker.js`) for S3-compatible presigned URLs, CORS streaming, and background cleanup |
| **Object Storage** | Backblaze B2 & Cloudflare R2 (S3-compatible APIs) |

---

## System Architecture & Flowcharts

### 1. High-Level Architecture & Upload / Download Flow

```mermaid
flowchart TD
    classDef client fill:#312e81,stroke:#6366f1,stroke-width:2px,color:#fff
    classDef edge fill:#7c2d12,stroke:#f59e0b,stroke-width:2px,color:#fff
    classDef db fill:#064e3b,stroke:#10b981,stroke-width:2px,color:#fff
    classDef storage fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#fff

    subgraph Clients ["Client Applications"]
        W["Web App (React + Vite)"]:::client
        M["Android App (Flutter)"]:::client
        G["Guest Browser (/s/:hash)"]:::client
    end

    subgraph Edge ["Cloudflare Edge"]
        CF["Cloudflare Worker (S3 Signer & Proxy)"]:::edge
    end

    subgraph Supabase ["Supabase Platform"]
        AUTH["Supabase Auth (Google OAuth + JWT)"]:::db
        PG["PostgreSQL + RLS + Realtime"]:::db
        FN["Deno Edge Functions (13 functions)"]:::db
    end

    subgraph Buckets ["BYOS Object Storage"]
        B2["Backblaze B2 Bucket"]:::storage
        R2["Cloudflare R2 Bucket"]:::storage
    end

    W & M -->|"Sign In (OAuth / PKCE)"| AUTH
    W & M -->|"Metadata, Folders, Shares, Sessions"| PG
    W & M -->|"Request Presigned Upload/Download URL"| CF
    CF -->|"Read Bucket Node Credentials"| PG
    CF -->|"Return Signed S3 URL"| W & M
    W & M -->|"Direct Multipart / PutObject Upload"| B2 & R2

    G -->|"Open Share Link / Verify PIN"| PG
    G -->|"Stream File Download"| CF
    CF -->|"Signed GetObject Stream"| B2 & R2
    CF -->|"Log Download + Trigger 30d Cleanup"| PG
    CF -->|"Trigger Push Alert"| FN
```

### 2. Multi-Device Session Sync & Remote Logout Flow

```mermaid
sequenceDiagram
    participant D1 as Device A (Settings -> Security)
    participant DB as Supabase (user_sessions + Realtime)
    participant D2 as Device B (Web Tab / Android App)

    D2->>DB: Upsert session row (session_key, device_name, platform)
    D1->>DB: Load Active Devices list for user_id
    D1->>DB: Click "Log Out" on Device B -> DELETE row by session_key

    par Realtime Push
        DB-->>D2: Realtime DELETE event (unfiltered channel)
    and Polling & Focus Fallback
        D2->>DB: Every 6s & on tab focus: verifySessionStillActive()
    end

    DB-->>D2: Session row missing
    D2->>D2: Clear local auth session & redirect to Login Screen
```

### 3. Share Link, Analytics & 30-Day Rolling Cleanup

```mermaid
flowchart LR
    A["Guest clicks Download on /s/:hash"] --> B{"Maintenance or Account Paused?"}
    B -- Yes --> C["Show Unavailable Notice"]
    B -- No --> D{"PIN / Expiry / Max Downloads OK?"}
    D -- No --> E["Block & Prompt PIN / Expired"]
    D -- Yes --> F["Stream File via Cloudflare Worker"]
    F --> G["Increment download_count & Insert file_download_logs"]
    G --> H["Broadcast Notification (In-App + FCM + Discord/Telegram)"]
    G --> I["Run cleanup_old_file_download_logs(30)"]
    I --> J["Delete logs > 30 days & Resync count (resets to 0 if expired)"]
```

---

## How the Platform Works (Detailed)

1. **Authentication & Onboarding:**
   - Users sign in with **Google OAuth** (Web SPA or Flutter PKCE flow).
   - New registrations go through admin approval / OTP verification (`mail-service`), while approved users get immediate access.
   - On Android, a branded **Startup Splash Screen** (`StartupSplashScreen`) verifies the active session and role (User vs. Admin) and checks required permissions (`Files & Media`, `Notifications`) once — skipping prompts if already granted.

2. **Direct-to-Bucket S3 Transfers (Zero Server Bottleneck):**
   - Instead of proxying raw file bytes through Node/Deno servers, clients request a short-lived **S3 presigned URL** from `cloudflare/worker.js` (or fallback Edge Functions like `upload-file` / `download-file`).
   - Uploads and downloads stream directly between the client and the user's **Backblaze B2** or **Cloudflare R2** bucket.

3. **Versioning & APK Distribution:**
   - `upload-version` links new builds to an existing file record while preserving historical versions.
   - Developers can attach a **Developer/App Name** and **Release Notes**, share via **QR Code**, or expose a public JSON endpoint (`get-version`) so Android apps can check for updates automatically.

4. **Database Hygiene (30-Day Rolling Analytics):**
   - Every download records device type, browser, OS, and timestamp in `file_download_logs`.
   - `039_auto_cleanup_download_logs.sql` ensures logs older than **30 days** are automatically purged and `shared_files.download_count` is re-synced so stale counts reset to `0` without manual database maintenance.

---

## Project Structure

```text
├── cloudflare/
│   └── worker.js                  # Cloudflare Worker (S3 signing, streaming, migration, 30d cleanup)
├── supabase/
│   ├── config.toml                # Supabase CLI configuration
│   ├── functions/                 # 13 Deno Edge Functions
│   │   ├── broadcast-notification/
│   │   ├── create-folder/
│   │   ├── delete-file/
│   │   ├── download-file/
│   │   ├── generate-share-link/
│   │   ├── get-version/
│   │   ├── mail-service/
│   │   ├── migrate-folder/
│   │   ├── ping/
│   │   ├── rename-file/
│   │   ├── upload-file/
│   │   ├── upload-version/
│   │   └── validate-folder/
│   └── migrations/                # SQL schema & RLS migrations (001 through 039)
├── web/                           # React 19 + Vite + Tailwind Web Client
│   ├── public/                    # favicon.svg, app-icon.png (512x512), favicon.png
│   └── src/
│       ├── components/            # NeoLogo, FileAnalyticsModal, MediaPreviewModal, VersionApiModal, etc.
│       ├── contexts/              # AuthContext, ThemeContext
│       ├── layouts/               # DashboardLayout
│       └── pages/                 # Landing, Dashboard, Files, SharedFiles, Version, Settings, Admin, Download
├── mobile/                        # Flutter Android Client
│   ├── android/                   # Adaptive & Material You monochrome vector icons, Manifest
│   ├── assets/icon/               # 512x512 app_icon.png
│   └── lib/
│       ├── screens/               # Login, Dashboard, Files, Settings, Admin, About, Maintenance, Pending
│       ├── services/              # AuthService, FileService, ApiService, TransferService, FcmService, ThemeService
│       └── widgets/               # NeoLogo, StartupSplashScreen, AppLockScreen, LogoutDialog
└── README.md
```

---

## Getting Started

### Prerequisites
- **Node.js** v18+
- **Flutter SDK** v3.12+ & **JDK 21** (recommended for Android Gradle builds)
- **Supabase CLI**
- **Cloudflare Wrangler** (for deploying `cloudflare/worker.js`)

### 1. Supabase Setup
```bash
supabase link --project-ref your_project_ref
supabase db push
```

Set Edge Function secrets:
```bash
supabase secrets set SMTP_USER="your-email@gmail.com" SMTP_PASS="your-app-password"
supabase secrets set GOOGLE_CLIENT_ID="your-google-client-id" GOOGLE_CLIENT_SECRET="your-google-client-secret"
```

Deploy Edge Functions:
```bash
supabase functions deploy
```

### 2. Cloudflare Worker Setup
Deploy `cloudflare/worker.js` with your Supabase URL and service role key configured as Worker secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).

### 3. Web Client Setup (`web/`)
Create `web/.env`:
```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
VITE_APP_URL=https://neofilestransfer.site
VITE_PROXY_URL=https://api.neofilestransfer.site
```

Run locally or build for production:
```bash
cd web
npm install
npm run dev
# Production build:
npm run build
```

### 4. Android App Setup (`mobile/`)
Configure `mobile/lib/config.dart` with your Supabase & Worker endpoints, then run or build split release APKs:
```bash
cd mobile
flutter pub get
flutter run

# Build split release APKs (armeabi-v7a, arm64-v8a, x86_64):
flutter build apk --release --split-per-abi
```

---

## Security Practices
- **Row-Level Security (RLS):** Every table in PostgreSQL enforces strict `auth.uid()` and admin-role policies.
- **No Exposed Storage Keys:** Backblaze B2 / Cloudflare R2 credentials remain server-side; clients only receive scoped, short-lived presigned URLs.
- **Session Revocation:** Compromised or forgotten browsers/phones can be logged out remotely in seconds from Security Settings.
- **Access Controls:** Share links support PIN verification, expiry timestamps, download caps, and one-time self-destruct mode.

---

## License
This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — Copyright © 2026 Rupam Bairagya. See [LICENSE](LICENSE) for details. Anyone who modifies or hosts this software over a network must disclose the complete source code under AGPL-3.0.
