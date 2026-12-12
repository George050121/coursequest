#!/bin/sh
# One-time setup of the CourseQuest VM (COU-16, deploy/README.md step 4). Run it on the VM as root:
#
#   gcloud compute ssh coursequest-vm --zone us-central1-a --tunnel-through-iap \
#     --command 'sudo sh -s -- <GCP_PROJECT_ID>' < deploy/setup-vm.sh
#
# It installs Docker with the Compose plugin and writes /srv/app/.env with new random secrets.
# The secrets are never printed. An existing .env is kept, because MySQL applies its passwords
# only when its volume is first created. To read the instructor invite code later:
#   sudo grep INSTRUCTOR_INVITE_CODE /srv/app/.env
set -eu

PROJECT="${1:?usage: setup-vm.sh GCP_PROJECT}"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q docker.io docker-compose-v2 curl
fi
systemctl enable --now docker

install -d -m 0750 /srv/app

if [ -f /srv/app/.env ]; then
  echo "/srv/app/.env already exists; it was left as it is."
else
  secret() { python3 -c 'import secrets; print(secrets.token_urlsafe(32))'; }
  umask 077
  cat > /srv/app/.env <<EOF
MYSQL_DATABASE=coursequest
MYSQL_USER=coursequest
MYSQL_PASSWORD=$(secret)
MYSQL_ROOT_PASSWORD=$(secret)
SECRET_KEY=$(secret)
INSTRUCTOR_INVITE_CODE=$(secret | cut -c1-16)
COOKIE_SECURE=false
MODEL_PROVIDER=vertex
GOOGLE_CLOUD_PROJECT=$PROJECT
GOOGLE_CLOUD_LOCATION=global
CHAT_MODEL=gemini-3.5-flash
EOF
  echo "Wrote /srv/app/.env (mode 600) with new secrets. They are not printed."
fi

docker --version
docker compose version
