# Classroom AutoGrade

Production-ready Google Classroom & Gmail automation platform for teachers.

## Architecture

- **Frontend (`apps/web`)**: React, Vite, TypeScript, Tailwind CSS, shadcn/ui-styled components, Lucide icons, React Router, TanStack Query.
- **Backend (`apps/api`)**: Node.js, Express, TypeScript, official `googleapis` SDK, Zod validation, Helmet, rate limiting, CSRF protection, AES-256-GCM encrypted OAuth refresh tokens.
- **Shared (`packages/shared`)**: Shared TypeScript contracts, Zod schemas, and email template rendering utilities.
- **Database**: MongoDB Atlas (Mongoose) with 12 collections (`users`, `google_connections`, `courses`, `coursework`, `submissions`, `quiz_responses`, `email_logs`, `grading_logs`, `notification_events`, `automation_settings`, `system_logs`, `students`) and unique idempotency indexes.
- **Cloud Infrastructure (`infra/`)**: Cloud Run (`Dockerfile`, `cloudbuild.yaml`), Cloud Pub/Sub + DLQ, Cloud Scheduler, and Google Secret Manager (`infra/setup-gcp.sh`).

## Key Capabilities & Google API Compliance

1. **Separate Classroom & Gmail OAuth 2.0 Flows**:
   - Uses OAuth 2.0 Authorization Code Flow with `access_type=offline` and `prompt=consent`.
   - Supports connecting Google Classroom and Teacher Gmail under the same or different Google identities.
   - Refresh tokens are encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) and never exposed to frontend JavaScript.
2. **Assignment Automation & Compatibility Diagnostic**:
   - Paginates through 50+ assignments and student submissions.
   - Awards the assignment's configured `maxPoints` to submitted work (`TURNED_IN`), skips missing submissions (`NEW`/`CREATED`), and preserves manually entered teacher grades.
   - Inspects `associatedWithDeveloper` and Classroom API permissions: assignments created outside this developer project are explicitly flagged as `UNSUPPORTED / PERMISSION DENIED` without faking success.
3. **Quiz Automation**:
   - Reads actual final scores from Classroom quiz assignments (`assignedGrade`) or Google Forms API (`totalScore`), matching respondents by verified email.
4. **Teacher Gmail Delivery**:
   - Sends individual multipart HTML + plain-text emails through the teacher's authorized Gmail account via Gmail API.
   - Enforces strict idempotency (`idempotencyKey`) and retries failed sends with exponential backoff.
5. **Cloud Background Processing**:
   - Subscribes to Classroom `COURSE_WORK_CHANGES` via Cloud Pub/Sub (deduplicating by `messageId` and routing exhausted failures to a DLQ).
   - Cloud Scheduler renews ~7-day Classroom watch registrations and runs periodic reconciliation every 5 minutes.

## Local Development Setup

1. Copy `.env.example` to `.env` and fill in your `MONGODB_URI`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and 64-hex-char keys (`openssl rand -hex 32`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run tests:
   ```bash
   npm test
   ```
4. Start both API and Web dev servers:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:8080`

## Production Deployment (Google Cloud Run)

1. Store secrets (`MONGODB_URI`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `WORKER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBSUB_VERIFICATION_TOKEN`) in Google Secret Manager.
2. Build and deploy via Cloud Build:
   ```bash
   gcloud builds submit --config infra/cloudbuild.yaml
   ```
3. Provision Pub/Sub topics, DLQ, and Cloud Scheduler jobs:
   ```bash
   chmod +x infra/setup-gcp.sh
   ./infra/setup-gcp.sh <PROJECT_ID> us-central1 <CLOUD_RUN_URL> <WORKER_AUTH_SECRET> <PUBSUB_VERIFICATION_TOKEN>
   ```
