#!/bin/bash
# DigitalOcean "User data" for a fresh Ubuntu 24.04 droplet. Progress log: /var/log/importer-setup.log
exec > /var/log/importer-setup.log 2>&1
set -eux
export HOME=/root
# 2 GB swap so a 1 GB droplet can build the images
if [ ! -f /swapfile ]; then fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab; fi
export DEBIAN_FRONTEND=noninteractive
apt-get update && apt-get install -y git ufw
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
# read-only GitHub deploy key, created on the server (the private key never leaves it)
mkdir -p /root/.ssh && chmod 700 /root/.ssh
[ -f /root/.ssh/importer_deploy ] || ssh-keygen -t ed25519 -N "" -C "importer-droplet" -f /root/.ssh/importer_deploy
printf 'Host github.com\n  IdentityFile /root/.ssh/importer_deploy\n  StrictHostKeyChecking accept-new\n' > /root/.ssh/config
echo "WAITING FOR DEPLOY KEY: $(cat /root/.ssh/importer_deploy.pub)"
for i in $(seq 1 1440); do git ls-remote git@github.com:mattyarmouth/estate-data-importer.git >/dev/null 2>&1 && break; sleep 5; done
[ -d /opt/importer ] || git clone git@github.com:mattyarmouth/estate-data-importer.git /opt/importer
bash /opt/importer/deploy/install.sh
echo "SETUP COMPLETE"
