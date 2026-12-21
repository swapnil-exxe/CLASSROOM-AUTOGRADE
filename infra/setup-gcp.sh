#!/usr/bin/env bash
set -euo pipefail

# Provision Google Cloud Pub/Sub, Dead-Letter Topic, and Cloud Scheduler jobs
# Usage: ./infra/setup-gcp.sh <PROJECT_ID> <REGION> <CLOUD_RUN_SERVICE_URL> <WORKER_AUTH_SECRET> <PUBSUB_VERIFICATION_TOKEN>

PROJECT_ID="${1:?Missing PROJECT_ID}"
REGION="${2:-us-central1}"
SERVICE_URL="${3:?Missing CLOUD_RUN_SERVICE_URL}"
WORKER_AUTH_SECRET="${4:?Missing WORKER_AUTH_SECRET}"
PUBSUB_TOKEN="${5:?Missing PUBSUB_VERIFICATION_TOKEN}"

gcloud config set project "$PROJECT_ID"

# 1. Enable required Google Cloud & Workspace APIs
gcloud services enable \
  run.googleapis.com \
  pubsub.googleapis.com \
  cloudscheduler.googleapis.com \
  secretmanager.googleapis.com \
  classroom.googleapis.com \
  gmail.googleapis.com \
  forms.googleapis.com \
  logging.googleapis.com

# 2. Create Pub/Sub Topics (main + dead-letter)
gcloud pubsub topics create classroom-notifications || true
gcloud pubsub topics create classroom-notifications-dlq || true

# Grant Google Classroom service account publish permission
gcloud pubsub topics add-iam-policy-binding classroom-notifications \
  --member="serviceAccount:classroom-notifications@system.gserviceaccount.com" \
  --role="roles/pubsub.publisher"

# 3. Create Push Subscription with Retry & Dead-Letter Policy
gcloud pubsub subscriptions create classroom-notifications-sub \
  --topic=classroom-notifications \
  --push-endpoint="${SERVICE_URL}/api/webhooks/pubsub/classroom?token=${PUBSUB_TOKEN}" \
  --ack-deadline=60 \
  --dead-letter-topic=classroom-notifications-dlq \
  --max-delivery-attempts=5 \
  --min-retry-delay=10s \
  --max-retry-delay=300s || true

# 4. Create Cloud Scheduler job for 5-minute reconciliation
gcloud scheduler jobs create http classroom-autograde-reconcile \
  --location="$REGION" \
  --schedule="*/5 * * * *" \
  --uri="${SERVICE_URL}/api/workers/reconcile" \
  --http-method=POST \
  --headers="x-worker-secret=${WORKER_AUTH_SECRET}" \
  --attempt-deadline=300s || true

# 5. Create Cloud Scheduler job to renew Classroom Pub/Sub registrations every 3 days (expires ~7 days)
gcloud scheduler jobs create http classroom-autograde-renew-pubsub \
  --location="$REGION" \
  --schedule="0 3 */3 * *" \
  --uri="${SERVICE_URL}/api/workers/renew-registrations" \
  --http-method=POST \
  --headers="x-worker-secret=${WORKER_AUTH_SECRET}" || true

echo "GCP infrastructure provisioned successfully."
