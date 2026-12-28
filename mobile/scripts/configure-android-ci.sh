#!/usr/bin/env bash
set -euo pipefail
: "${PLAY_CLOUD_PROJECT:?Set the Google Cloud project explicitly}"
repo=panghuli-studio/googleFi-monitor
account=fi-play-publisher
pool=fi-release
provider=github
project_number=$(gcloud projects describe "$PLAY_CLOUD_PROJECT" --format='value(projectNumber)')
repo_id=$(gh api "repos/$repo" --jq .id)
owner_id=$(gh api "repos/$repo" --jq .owner.id)
gcloud services enable androidpublisher.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com --project "$PLAY_CLOUD_PROJECT"
email="$account@$PLAY_CLOUD_PROJECT.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$email" --project "$PLAY_CLOUD_PROJECT" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$account" --display-name='Fi Google Play release' --project "$PLAY_CLOUD_PROJECT"
fi
if ! gcloud iam workload-identity-pools describe "$pool" --location=global --project "$PLAY_CLOUD_PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" --location=global --display-name='Fi release CI' --project "$PLAY_CLOUD_PROJECT"
fi
condition="assertion.repository_id == '$repo_id' && assertion.repository_owner_id == '$owner_id' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == '$repo/.github/workflows/android-release.yml@refs/heads/main' && assertion.job_workflow_ref == assertion.workflow_ref && assertion.event_name == 'workflow_dispatch'"
args=("$provider" --location=global --workload-identity-pool="$pool" --project="$PLAY_CLOUD_PROJECT" --issuer-uri=https://token.actions.githubusercontent.com --attribute-mapping=google.subject=assertion.sub,attribute.repository_id=assertion.repository_id --attribute-condition="$condition")
if gcloud iam workload-identity-pools providers describe "$provider" --location=global --workload-identity-pool="$pool" --project "$PLAY_CLOUD_PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers update-oidc "${args[@]}"
else
  gcloud iam workload-identity-pools providers create-oidc "${args[@]}"
fi
gcloud iam service-accounts add-iam-policy-binding "$email" --project "$PLAY_CLOUD_PROJECT" --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/$project_number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$repo_id" >/dev/null
gh variable set PLAY_WIF_PROVIDER --repo "$repo" --body "projects/$project_number/locations/global/workloadIdentityPools/$pool/providers/$provider"
gh variable set PLAY_SERVICE_ACCOUNT --repo "$repo" --body "$email"
printf 'Configured keyless Google authentication. Grant app-scoped Play Console release permissions to %s.\n' "$email"
