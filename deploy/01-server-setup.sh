#!/usr/bin/env bash
# Step 1. Harden a fresh Ubuntu 24.04 VPS and install Docker. Run ONCE as root:
#   bash 01-server-setup.sh <admin-user> "<your ssh public key, one line>"
# After it finishes, log in as <admin-user> with your key IN A SECOND TERMINAL before closing this one.
set -euo pipefail

ADMIN=${1:?usage: 01-server-setup.sh <admin-user> "<ssh-public-key>"}
KEY=${2:?usage: 01-server-setup.sh <admin-user> "<ssh-public-key>"}
[ "$(id -u)" -eq 0 ] || { echo "Run as root" >&2; exit 1; }
printf '%s\n' "$KEY" | ssh-keygen -lf /dev/stdin >/dev/null || { echo "That is not a valid SSH public key" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
timedatectl set-timezone Asia/Tashkent
apt-get update
apt-get -y upgrade
apt-get -y install ufw fail2ban unattended-upgrades git jq openssl ca-certificates curl rsync age

# --- admin user: SSH key only, password only for sudo ---
id "$ADMIN" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$ADMIN"
usermod -aG sudo "$ADMIN"
install -d -m 700 -o "$ADMIN" -g "$ADMIN" "/home/$ADMIN/.ssh"
printf '%s\n' "$KEY" > "/home/$ADMIN/.ssh/authorized_keys"
chown "$ADMIN:$ADMIN" "/home/$ADMIN/.ssh/authorized_keys"; chmod 600 "/home/$ADMIN/.ssh/authorized_keys"
echo "Set a sudo password for $ADMIN (long, store it in a password manager):"
passwd "$ADMIN"

cat > /etc/ssh/sshd_config.d/10-federatsiya.conf <<EOF
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
AllowUsers $ADMIN
X11Forwarding no
AllowAgentForwarding no
EOF
sshd -t
systemctl reload ssh

# --- firewall: only SSH and web. Docker-published ports bypass ufw, so the compose override
#     (docker-compose.federatsiya.yml) binds every internal port to 127.0.0.1. ---
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# --- brute-force protection for SSH ---
cat > /etc/fail2ban/jail.d/sshd.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

# --- automatic security updates (no automatic reboot; reboot in a quiet hour) ---
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

# --- kernel network hardening ---
cat > /etc/sysctl.d/90-federatsiya.conf <<'EOF'
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv6.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.icmp_echo_ignore_broadcasts = 1
vm.swappiness = 10
EOF
sysctl --system >/dev/null

# --- 2 GB swap: 4 GB RAM is tight for the full Supabase stack ---
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# --- Docker Engine from Docker's own repository, with log rotation so logs cannot fill the disk ---
install -d -m 755 /etc/docker
cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "local", "log-opts": { "max-size": "20m", "max-file": "5" }, "live-restore": true }
EOF
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get -y install docker-ce docker-ce-cli containerd.io docker-compose-plugin
usermod -aG docker "$ADMIN"

# --- working folders ---
install -d -m 750 -o "$ADMIN" -g "$ADMIN" /opt/fn /opt/fn/site /opt/fn/backups

echo
echo "Done. NOW: open a second terminal and check:  ssh $ADMIN@<server-ip>"
echo "Only when that works, close this root session. Next: 02-supabase.sh as $ADMIN."
