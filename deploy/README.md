# Server setup: Federatsiya Nazorat on a VPS (Ubuntu 24.04, 4 GB RAM)

What runs on the server, all in Docker:

```
internet ──443──▶ Caddy (HTTPS, security headers)
                    ├─ /            → the app (static files, /opt/fn/site)
                    └─ /rest/v1 /auth/v1 … → Supabase API gateway → PostgREST / Auth → PostgreSQL
SSH (key only) ── admin; Studio and Postgres only through an SSH tunnel, never public
```

> **Important.** Today the app is still the demo: it keeps data in the browser, not in Supabase.
> These steps prepare the server, database and security. Connecting the app's screens to the
> database (real login with 2FA, saving to the tables) is the next development step.

## 0. Before you start

| Need | Where |
|---|---|
| VPS 3 (4 GB / 2 cores / 80 GB), **Ubuntu 24.04** | provider panel |
| A domain, e.g. `nazorat.example.uz`, with an **A record → server IP** | domain registrar |
| An SSH key on your computer: `ssh-keygen -t ed25519` | your PC |
| A backup key on your computer: `age-keygen -o federatsiya-backup.key` ([age](https://github.com/FiloSottile/age)) | your PC, keep the `.key` file in a safe place |
| A second place for backups (another server / NAS reachable over SSH) | optional but strongly advised |

Ask the provider whether DDoS filtering is included. If it is not, put the domain behind Cloudflare
(free plan, "Proxied" DNS record) after step 2 works.

## 1. Harden the server (as root, once)

```bash
ssh root@SERVER_IP
curl -fsSLO https://raw.githubusercontent.com/<you>/<repo>/main/deploy/01-server-setup.sh
bash 01-server-setup.sh fnadmin "ssh-ed25519 AAAA... you@pc"
```

It turns off root and password login, enables the firewall (only 22, 80, 443), fail2ban,
automatic security updates, swap, and installs Docker.
**Before closing the root window**, open a new terminal and check `ssh fnadmin@SERVER_IP` works.

## 2. Install Supabase + the app (as `fnadmin`)

```bash
ssh fnadmin@SERVER_IP
git clone https://github.com/<you>/<repo>.git /opt/fn/app
bash /opt/fn/app/deploy/02-supabase.sh nazorat.example.uz https://github.com/<you>/<repo>.git
```

Uses Supabase's official self-hosting setup (it generates every password and key), then applies our
settings: sign-up off, 2FA (TOTP) on, 12-character passwords, 15-minute tokens, login rate limits,
max 1000 rows per API request, Postgres and the admin dashboard bound to localhost only.

**Copy `/opt/fn/supabase/.env` into your password manager now.** Without it backups cannot be restored.

Open `https://nazorat.example.uz`: the app must load with a valid certificate.

## 3. Create the database (as `fnadmin`)

```bash
bash /opt/fn/app/deploy/03-database.sh
```

Creates the tables from `supabase/schema.sql` and the protections from `supabase/hardening.sql`
in one transaction, the secret audit key (in Vault) and the nightly jobs. Save the audit key it
tells you how to print, off the server.

## 4. Backups (as `fnadmin`)

```bash
bash /opt/fn/app/deploy/05-backup.sh --install
nano /opt/fn/backup.env      # AGE_RECIPIENT = the age1... public key; REMOTE = user@backup-host:/path
bash /opt/fn/app/deploy/05-backup.sh   # first backup now; then every night at 02:30
```

### Restore (test this once on a spare VPS before real data goes in)

```bash
age -d -i federatsiya-backup.key fn-2027-01-10_0230.tar.age | tar -x -C restore/
# new server: steps 1 and 2, but before `run.sh start` put restore/supabase.env in /opt/fn/supabase/.env
docker exec -i supabase-db pg_restore -h localhost -U postgres -d postgres --clean --if-exists --no-owner < restore/db.dump
```

## 5. Staff accounts

Sign-up is off, so the administrator creates each user:

1. Studio: `ssh -L 3000:127.0.0.1:3000 fnadmin@SERVER_IP`, open `http://localhost:3000`
   → Authentication → Add user (e-mail + temporary password).
2. SQL editor in Studio: give the role and scope
   ```sql
   insert into profiles (user_id, full_name, role, scope_org)
   values ('<user id from step 1>', 'D. Rahimova', 'acc', 'R10-S1');
   ```
3. On first login the user sets up 2FA in an authenticator app.

When someone leaves: `update profiles set active = false where user_id = '...';` (access stops at once).

## Updating

```bash
bash /opt/fn/app/deploy/04-deploy-app.sh          # new version of the app
cd /opt/fn/supabase && sh update.sh && sh run.sh pull && sh run.sh recreate   # Supabase; back up first
```

## Check after install

```bash
sudo ss -tlnp | grep -E ':(5432|6543|3000|8000)\b'   # must show only 127.0.0.1
sudo ufw status                                      # 22, 80, 443 only
docker stats --no-stream                             # memory use, should stay under ~3.5 GB
```

From your own computer, `nc -zv SERVER_IP 5432` must **fail** (database not reachable from outside).
