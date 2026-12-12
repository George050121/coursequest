# Deploying CourseQuest

CourseQuest was deployed by a GitLab CI pipeline, the file [`.gitlab-ci.yml`](../.gitlab-ci.yml), which is kept here as a reference with placeholders. On a merge to `main`, it builds the images (`build_and_push`) and deploys them to one VM on Google Cloud (`deploy`). This page covers the one-time setup behind that deploy, the stop and start routine, and how to take it down when you are done. The original deployment was set up this way on Dec 4, 2026.

## How a deploy works

1. **`build_and_push`** (`.gitlab-ci.yml`, stage `build`) builds three images and pushes them to this project's GitLab container registry, tagged with the commit:
   - `web`: nginx with the React app, from `nginx/Dockerfile`;
   - `backend`;
   - `runner`.
2. **`deploy`** signs in to Google Cloud with GitLab's short-lived ID token, through Workload Identity Federation. No secret is stored in GitLab.
   - It copies `docker-compose.prod.yml` and the `missions/` folder to the VM over IAP.
   - It pulls the new images and starts them.
   - It waits for `/api/health`, which also checks the database.
   - `resource_group: production` makes a second merge wait for the first deploy.
3. **On the VM**, `/srv/app` holds:
   - `docker-compose.yml`, which is the prod file;
   - `missions/`;
   - `.env`, which exists only there.

   Port 80 is the only one open to the internet. The backend calls Gemini as the VM's attached service account, so there is no key file anywhere.

Both jobs run only on `main`, and only while `GCP_PROJECT` is set in `.gitlab-ci.yml`. If it is empty, a merge deploys nothing. In this repository it is empty, so the deploy stays off until you set it (step 6).

## One-time setup

Run these from a terminal where `gcloud auth login` works. Replace the placeholders:
- `<GCP_PROJECT_ID>` with the ID of your Google Cloud project;
- `<GITLAB_URL>` with the URL of your GitLab instance, with no trailing slash;
- `<GITLAB_PROJECT_PATH>` with the path of the GitLab project that deploys, as in its URL.

Each step is one of the COU-14 sub-issues.

You need to be an Owner of the project, or to have these roles:
- Editor;
- Compute Admin;
- Project IAM Admin;
- Service Account Admin;
- Workload Identity Pool Admin;
- IAP-secured Tunnel User (`roles/iap.tunnelResourceAccessor`). Editor does not include it, and without it step 4 fails with `4033: 'not authorized'`.

```sh
PROJECT_ID=<GCP_PROJECT_ID>
GITLAB_URL=<GITLAB_URL>
GITLAB_PROJECT=<GITLAB_PROJECT_PATH>
ZONE=us-central1-a
VM=coursequest-vm
gcloud config set project "$PROJECT_ID"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
```

### 1. APIs and the runtime service account (COU-16)

The VM runs as `coursequest-runtime`, which may call Vertex AI and nothing else.

```sh
gcloud services enable compute.googleapis.com aiplatform.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com iap.googleapis.com oslogin.googleapis.com
gcloud iam service-accounts create coursequest-runtime --display-name "CourseQuest VM"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None --format=none \
  --member "serviceAccount:coursequest-runtime@$PROJECT_ID.iam.gserviceaccount.com" \
  --role roles/aiplatform.user
```

### 2. Firewall (COU-16)

- HTTP from anywhere reaches VMs tagged `http-server`.
- SSH is allowed only from Google's IAP range, so port 22 is not open to the internet.
- A new project has `default-allow-ssh` and `default-allow-rdp`, which open ports 22 and 3389 to everyone. Delete them, or port 22 stays open whatever the new rule says.

```sh
gcloud compute firewall-rules create allow-http --network default --allow tcp:80 \
  --target-tags http-server --source-ranges 0.0.0.0/0
gcloud compute firewall-rules create allow-iap-ssh --network default --allow tcp:22 \
  --source-ranges 35.235.240.0/20
gcloud compute firewall-rules delete default-allow-ssh default-allow-rdp --quiet
```

If the project already has `default-allow-http`, skip the first rule.

### 3. The VM and its static IP (COU-16)

The VM is an e2-medium (2 vCPUs, 4 GB) running Ubuntu 24.04, with a 30 GB disk and no backups. It costs about $1 a day while running, with its disk and IP.

```sh
gcloud compute instances create "$VM" --zone "$ZONE" --machine-type e2-medium \
  --image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud --boot-disk-size 30GB \
  --service-account "coursequest-runtime@$PROJECT_ID.iam.gserviceaccount.com" --scopes cloud-platform \
  --metadata enable-oslogin=TRUE --tags http-server
IP=$(gcloud compute instances describe "$VM" --zone "$ZONE" \
  --format='value(networkInterfaces[0].accessConfigs[0].natIP)')
gcloud compute addresses create coursequest-ip --region us-central1 --addresses "$IP"
echo "The app will be at http://$IP"
```

### 4. Docker and `/srv/app/.env` (COU-16)

```sh
gcloud compute ssh "$VM" --zone "$ZONE" --tunnel-through-iap \
  --command "sudo sh -s -- $PROJECT_ID" < deploy/setup-vm.sh
```

`deploy/setup-vm.sh` installs Docker and writes `.env` with new random secrets.
- It never prints them.
- It keeps an `.env` that already exists.
- To read the instructor invite code later: `sudo grep INSTRUCTOR_INVITE_CODE /srv/app/.env` on the VM.

### 5. Workload Identity Federation and the deploy account (COU-17)

GitLab's ID token is accepted only from the protected `main` branch of the GitLab project in `$GITLAB_PROJECT`. The deploy account may sign in to the VM as an admin through IAP.

`roles/iam.serviceAccountUser` on the runtime account is needed because the VM runs as that account. OS Login asks for it before it lets anyone in.

```sh
gcloud iam workload-identity-pools create gitlab --location global   # skip if the pool exists
gcloud iam workload-identity-pools providers create-oidc coursequest --location global \
  --workload-identity-pool gitlab \
  --issuer-uri "$GITLAB_URL" --allowed-audiences "$GITLAB_URL" \
  --attribute-mapping 'google.subject=assertion.project_id + ":" + assertion.ref,attribute.project_path=assertion.project_path' \
  --attribute-condition "assertion.project_path == '$GITLAB_PROJECT' && assertion.ref == 'main' && assertion.ref_protected == 'true'"
gcloud iam service-accounts create coursequest-deployer --display-name "CourseQuest deploy job"
DEPLOYER="coursequest-deployer@$PROJECT_ID.iam.gserviceaccount.com"
for ROLE in compute.osAdminLogin iap.tunnelResourceAccessor compute.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None --format=none \
    --member "serviceAccount:$DEPLOYER" --role "roles/$ROLE"
done
gcloud iam service-accounts add-iam-policy-binding \
  "coursequest-runtime@$PROJECT_ID.iam.gserviceaccount.com" --format=none \
  --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --format=none \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/gitlab/attribute.project_path/$GITLAB_PROJECT"
echo "GCP_PROJECT: $PROJECT_ID"
echo "WIF_PROVIDER: projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/gitlab/providers/coursequest"
echo "DEPLOY_SA: $DEPLOYER"
```

A new service account can take a minute before a grant on it works. If one fails with "does not exist", run it again.

The issuer has no trailing slash. It must match the `iss` claim in GitLab's tokens exactly, which is the instance's URL (see `<GITLAB_URL>/.well-known/openid-configuration`).

### 6. Turn the deploy on (COU-18)

In `.gitlab-ci.yml`, put the three printed values into `variables:` at the top: your project ID into the empty `GCP_PROJECT`, and the other two in place of their placeholders. Put your GitLab URL into `aud:` in the `deploy` job. None of them is a secret. Then open a merge request. When it merges, `build_and_push` and `deploy` run, and the `deploy` log ends with `{"ok":true}`.

### 7. URL and budget (COU-19)

- The app is at `http://<SERVER_IP>`, the address that step 3 printed.
- In the console, open Billing > Budgets & alerts and create a $50 budget with alerts at 50% and 90%. An alert only sends an email; it stops nothing. You need access to the billing account for this, so the person who owns it creates the budget.

## Stopping and starting

Stop the VM when nobody is using it. A stopped VM costs only its disk and its reserved IP, about $0.30 a day.

```sh
gcloud compute instances stop coursequest-vm --zone us-central1-a
gcloud compute instances start coursequest-vm --zone us-central1-a
```

The containers start again by themselves (`restart: unless-stopped`), and the static IP stays.

## Taking it down

When you are done, delete the VM and release the IP, so nothing keeps costing money:

```sh
gcloud compute instances delete coursequest-vm --zone us-central1-a
gcloud compute addresses delete coursequest-ip --region us-central1
```
