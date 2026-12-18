# NOVEXA — AI-Powered Smart Problem Solver

> **Empowering smarter decisions through innovative technology and AI-driven solutions.**

NOVEXA is a full-stack AI problem-solving platform that helps students, developers, professionals, and teams break down complex challenges, diagnose root causes, compare solution tradeoffs, and execute structured action plans.

---

## Problem Statement

People facing technical bottlenecks, academic challenges, or operational decisions often get stuck in unstructured chat threads that provide vague advice without root-cause clarity, resource tradeoffs, or a persistent way to track and revisit solutions.

## Proposed Solution

NOVEXA combines real-time conversational AI with structured diagnostic workflows and private cloud persistence:
- **AI Problem-Solving Assistant**: Multi-turn streaming dialogue that clarifies missing constraints, explains complex subjects clearly, and formats actionable steps.
- **Seven-Stage Problem Analyzer**: Turns a title, category, priority, and description into a structured breakdown (Summary, Root Cause, Key Challenges, Candidate Solutions with Pros/Cons, Recommended Solution, Action Plan, Expected Outcome).
- **Smart Recommendations**: Generates immediate high-leverage actions and alternative solution paths with required resources, difficulty levels, and estimated effort.
- **Private Cloud History & Bookmarks**: Persists user profiles, problem records, analyses, conversations, and bookmarked solutions securely in Cloud Firestore.

---

## Features

- **Landing Page**: SaaS showcase with navigation, hero visual, capabilities overview, 3-step workflow, and use cases.
- **Firebase Authentication**: Supports Google Sign-In and Email/Password registration & login with client/server validation and protected workspace routes.
- **Personalized Dashboard**: Displays problem/solution metrics, recent problem history, saved bookmarks, and suggested starter workflows.
- **Streaming AI Assistant**: Real-time SSE responses via `@google/genai`, persistent conversation threads, copy/bookmark actions, and clear/delete controls.
- **Problem Analyzer**: Categorized (`Education`, `Technology`, `Programming`, `Productivity`, `Business`, `Personal Development`, `General Problems`) and prioritized (`Low`, `Medium`, `High`, `Critical`) structured JSON analysis.
- **Solution History & Saved Vault**: Searchable, filterable, date-sorted archive with confirmation-gated deletion.
- **Profile & Settings**: Display name updates, Dark Navy / Crisp Light theme switching persisted to Firestore, and session sign-out.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, React Markdown
- **Backend**: Node.js, Express.js, `express-rate-limit`
- **AI Integration**: Google Gemini API via `@google/genai` (`ai.interactions.create`)
- **Database & Auth**: Firebase Authentication, Cloud Firestore (with hardened `firestore.rules`)

---

## Architecture

```
NOVEXA/
├── backend/
│   ├── config/
│   │   ├── firebaseAdmin.ts       # Firebase ID token verification (verifyIdToken)
│   │   └── gemini.ts              # Server-side @google/genai client
│   ├── middleware/
│   │   ├── auth.ts                # Bearer ID token authentication guard
│   │   └── rateLimit.ts           # API & AI endpoint rate limiters
│   ├── routes/
│   │   ├── aiRoutes.ts            # POST /api/ai/chat, /analyze, /recommend
│   │   └── dataRoutes.ts          # User-scoped /api/problems, /history, /solutions
│   └── services/
│       ├── firestoreRestService.ts
│       └── geminiService.ts
├── src/
│   ├── assets/images/             # Generated visual assets
│   ├── components/                # Reusable UI (MarkdownRenderer, ConfirmDialog, ErrorBoundary)
│   ├── context/                   # AuthContext, ToastContext
│   ├── layouts/                   # Responsive DashboardLayout with sidebar
│   ├── pages/                     # Landing, Auth, Dashboard, Assistant, Analyzer, Recommendations, History, Saved, Profile
│   ├── services/                  # Firebase client SDK, Firestore CRUD, API client
│   └── types/                     # Shared TypeScript definitions
├── firebase-applet-config.json    # Provisioned Firebase web configuration
├── firebase-blueprint.json        # Entity & collection schema blueprint
├── firestore.rules                # Hardened Firestore security rules
├── server.ts                      # Express server + Vite dev/static middleware
└── .env.example                   # Environment variable template
```

### API Endpoints

- `GET /api/health` — Health check
- `POST /api/ai/chat` — Authenticated streaming/JSON AI assistant chat
- `POST /api/ai/analyze` — Authenticated 7-part structured problem analysis
- `POST /api/ai/recommend` — Authenticated decision recommendations & alternatives
- `GET /api/problems` & `POST /api/problems` — User problem records
- `GET /api/history` — Combined analyses and conversation history
- `GET /api/solutions`, `POST /api/solutions/save`, `DELETE /api/solutions/:id` — Bookmarked solutions

---

## Setup & Local Development

### 1. Prerequisites
- Node.js `>= 22`
- A Gemini API key (`GEMINI_API_KEY`)
- A Firebase project (configured in `firebase-applet-config.json`)

### 2. Install Dependencies
```bash
npm install
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` and populate your server secrets:
```env
GEMINI_API_KEY="your-gemini-api-key"
APP_URL="http://localhost:3000"
```
> **Security Note:** Never prefix `GEMINI_API_KEY` with `VITE_` or expose it in frontend bundles. All Gemini calls execute exclusively on the Express backend.

### 4. Firebase Setup
1. Provision Cloud Firestore and Firebase Authentication (already linked via `firebase-applet-config.json`).
2. Google Sign-In works immediately out of the box.
3. To enable **Email & Password** sign-up/login in Firebase Console:
   - Open your Firebase project -> **Authentication** -> **Sign-in method**.
   - Click **Add new provider** -> **Email/Password** -> Enable and save.
4. Deploy `firestore.rules` to enforce per-user document isolation.

### 5. Run Locally
```bash
npm run dev
```
The Express + Vite server runs on `http://localhost:3000`.

---

## Deployment

### Production Build & Start
```bash
npm run typecheck
npm run build
NODE_ENV=production npm start
```
> If your hosting environment runs an older Node version without native TypeScript execution (`node server.ts`), use `NODE_ENV=production npm run start:compiled` to run the compiled `dist-server/server.js` bundle produced by `npm run build`.

### Deploying Frontend & Backend
- **Single-service Node.js Host (Cloud Run / Render / Railway)**: Deploy the repository with `npm run build` and `NODE_ENV=production npm start` (or `npm run start:compiled`), setting `GEMINI_API_KEY` and `APP_URL` as server environment variables.
- **Vercel Frontend + Separate Node Backend**: Deploy `dist/` to Vercel with `VITE_API_BASE_URL` pointing to your Express backend URL, and set `ALLOWED_ORIGINS` on the backend to your Vercel domain.

---

## Future Enhancements

- Collaborative team workspaces for shared problem boards and peer comments.
- Export structured analyses and action plans to PDF and Markdown files.
- Scheduled progress check-ins and outcome tracking on active action plans.
