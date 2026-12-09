#!/usr/bin/env python3
"""Accounts for Federatsiya Nazorat: create people with temporary passwords, reset, switch off, list.

Run on the server as the admin user (it reads the service_role key from /opt/fn/supabase/.env):
  python3 /opt/fn/app/scripts/users.py add people.csv        # new accounts; passwords go to a private file
  python3 /opt/fn/app/scripts/users.py reset ali@mail.uz      # new temporary password
  python3 /opt/fn/app/scripts/users.py reset ali@mail.uz --2fa  # ...and remove the phone app (lost phone)
  python3 /opt/fn/app/scripts/users.py off ali@mail.uz        # switch off at once (left the job)
  python3 /opt/fn/app/scripts/users.py on ali@mail.uz
  python3 /opt/fn/app/scripts/users.py list

people.csv (UTF-8, ';' or ',' separated, header row), see deploy/users-template.csv:
  full_name;email;role;scope
  role:  head | fin | auditor | admin  (whole republic, scope empty)
         region (scope R10) | chair, acc (scope R10-S1) | group (scope R10-S1-G1)

Every new or reset password is temporary: at the first sign-in the person sets up the phone app (2FA) and must
choose their own password; until then the database gives them no data. Hand passwords over in person or by
phone, never by e-mail or messenger, and delete the passwords file afterwards.
"""
import csv, http.client, json, os, re, secrets, socket, ssl, stat, sys, time, urllib.parse
from datetime import datetime

ENV = '/opt/fn/supabase/.env'
ROLES = {'head': 'republic', 'fin': 'republic', 'auditor': 'republic', 'admin': 'republic',
         'region': 'region', 'chair': 'society', 'acc': 'society', 'group': 'group'}
SCOPE_RE = {'republic': r'', 'region': r'R\d+', 'society': r'R\d+-S\d+', 'group': r'R\d+-S\d+-G\d+'}
EMAIL_RE = re.compile(r'^[^@\s;,]+@[^@\s;,]+\.[A-Za-z]{2,}$')
ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'  # no 0/O, 1/l/I: easy to dictate


def die(msg):
    print('error: ' + msg, file=sys.stderr)
    sys.exit(1)


def env_file():
    vals = {}
    try:
        with open(ENV, encoding='utf-8') as f:
            for line in f:
                m = re.match(r'^([A-Z_]+)=(.*)$', line.strip())
                if m:
                    vals[m.group(1)] = m.group(2).strip().strip('"\'')
    except OSError:
        pass
    return vals


E = env_file()
KEY = os.environ.get('FN_SERVICE_KEY') or E.get('SERVICE_ROLE_KEY') or ''
# Default: the server's own Caddy over 127.0.0.1 (Caddy lets /auth/v1/admin through only from the server itself).
API = os.environ.get('FN_API') or E.get('SITE_URL') or ''


class _Local(http.client.HTTPSConnection):
    """HTTPS to this machine's Caddy, with the real domain name for the certificate check."""
    def connect(self):
        self.sock = self._context.wrap_socket(socket.create_connection(('127.0.0.1', 443), self.timeout), server_hostname=self.host)


def req(method, path, body=None, prefer=None):
    u = urllib.parse.urlsplit(API)
    local = not os.environ.get('FN_API')
    conn = (_Local(u.hostname, timeout=30, context=ssl.create_default_context()) if local
            else (http.client.HTTPSConnection if u.scheme == 'https' else http.client.HTTPConnection)(u.netloc, timeout=30))
    headers = {'apikey': KEY, 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json'}
    if prefer:
        headers['Prefer'] = prefer
    conn.request(method, path, body=json.dumps(body) if body is not None else None, headers=headers)
    r = conn.getresponse()
    text = r.read().decode('utf-8', 'replace')
    conn.close()
    data = json.loads(text) if text.strip() else None
    if r.status >= 300:
        msg = (data.get('msg') or data.get('message') or data.get('error_code') or text[:200]) if isinstance(data, dict) else text[:200]
        raise RuntimeError(f'{method} {path.split("?")[0]} -> {r.status} {msg}')
    return data


def temp_password():
    while True:
        raw = ''.join(secrets.choice(ALPHABET) for _ in range(16))
        if any(c.isupper() for c in raw) and any(c.islower() for c in raw) and any(c.isdigit() for c in raw):
            return '-'.join(raw[i:i + 4] for i in range(0, 16, 4))


def users_by_email():
    out, page = {}, 1
    while True:
        d = req('GET', f'/auth/v1/admin/users?page={page}&per_page=500')
        batch = d.get('users', []) if isinstance(d, dict) else d
        for u in batch:
            out[(u.get('email') or '').lower()] = u
        if len(batch) < 500:
            return out
        page += 1


def find(email):
    u = users_by_email().get(email.strip().lower())
    if not u:
        die(f'no account with e-mail {email}')
    return u


def scope_cols(role, scope):
    kind = ROLES[role]
    if not re.fullmatch(SCOPE_RE[kind], scope):
        raise ValueError(f'role {role} needs scope like {"(empty)" if kind == "republic" else SCOPE_RE[kind].replace(chr(92) + "d+", "10")}, got "{scope}"')
    if kind == 'group':
        return {'scope_org': None, 'scope_group': scope}
    return {'scope_org': scope or None, 'scope_group': None}


def private_file(prefix):
    d = os.environ.get('FN_OUT') or os.path.expanduser('~/fn-passwords')
    os.makedirs(d, mode=0o700, exist_ok=True)
    os.chmod(d, 0o700)
    path = os.path.join(d, f'{prefix}-{datetime.now():%Y%m%d-%H%M%S}.csv')
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, stat.S_IRUSR | stat.S_IWUSR)
    return path, os.fdopen(fd, 'w', encoding='utf-8-sig', newline='')


def read_people(path):
    with open(path, encoding='utf-8-sig', newline='') as f:
        text = f.read()
    dialect = ';' if text.split('\n', 1)[0].count(';') >= text.split('\n', 1)[0].count(',') else ','
    rows = list(csv.DictReader(text.splitlines(), delimiter=dialect))
    need = {'full_name', 'email', 'role', 'scope'}
    if not rows or not need <= set(k.strip() for k in rows[0].keys()):
        die(f'{path}: header must be full_name;email;role;scope')
    people, problems, seen = [], [], set()
    for n, r in enumerate(rows, start=2):
        r = {k.strip(): (v or '').strip() for k, v in r.items() if k}
        if not any(r.values()) or r['full_name'].startswith('#'):
            continue
        email, role = r['email'].lower(), r['role'].lower()
        if not r['full_name']:
            problems.append(f'line {n}: full_name is empty')
        if not EMAIL_RE.match(email):
            problems.append(f'line {n}: e-mail "{r["email"]}" is not valid')
        elif email in seen:
            problems.append(f'line {n}: e-mail {email} appears twice')
        seen.add(email)
        if role not in ROLES:
            problems.append(f'line {n}: role "{r["role"]}" is not one of {", ".join(ROLES)}')
            continue
        try:
            cols = scope_cols(role, r['scope'].upper())
        except ValueError as e:
            problems.append(f'line {n}: {e}')
            continue
        people.append({'full_name': r['full_name'], 'email': email, 'role': role, **cols})
    if problems:
        die('nothing created, fix the file first:\n  ' + '\n  '.join(problems))
    return people


def cmd_add(path):
    people = read_people(path)
    existing = users_by_email()
    out_path, out = private_file('new-accounts')
    w = csv.writer(out, delimiter=';')
    w.writerow(['ФИО / F.I.Sh.', 'e-mail', 'role', 'scope', 'temporary password'])
    made = skipped = failed = 0
    for p in people:
        if p['email'] in existing:
            print(f'skip   {p["email"]}: account already exists (use reset)')
            skipped += 1
            continue
        pw = temp_password()
        try:
            u = req('POST', '/auth/v1/admin/users', {'email': p['email'], 'password': pw, 'email_confirm': True})
        except RuntimeError as e:
            print(f'FAILED {p["email"]}: {e}')
            failed += 1
            continue
        uid = u['id']
        try:
            req('POST', '/rest/v1/profiles', {'user_id': uid, 'full_name': p['full_name'], 'role': p['role'], 'scope_org': p['scope_org'],
                                              'scope_group': p['scope_group'], 'active': True, 'must_change_password': True}, prefer='return=minimal')
        except RuntimeError as e:
            req('DELETE', f'/auth/v1/admin/users/{uid}')  # no half-made accounts: without a profile it is useless
            print(f'FAILED {p["email"]}: {e} (account removed)')
            failed += 1
            continue
        w.writerow([p['full_name'], p['email'], p['role'], p['scope_group'] or p['scope_org'] or 'republic', pw])
        made += 1
        print(f'made   {p["email"]} ({p["role"]} {p["scope_group"] or p["scope_org"] or "republic"})')
    out.close()
    if not made:
        os.remove(out_path)
    print(f'\n{made} created, {skipped} skipped, {failed} failed.')
    if made:
        print(f'Temporary passwords: {out_path} (readable only by you). Hand them over in person or by phone, then delete the file.')
    sys.exit(1 if failed else 0)


def cmd_reset(email, mfa):
    u = find(email)
    pw = temp_password()
    req('PUT', f'/auth/v1/admin/users/{u["id"]}', {'password': pw})
    removed = 0
    if mfa:
        for f in (req('GET', f'/auth/v1/admin/users/{u["id"]}/factors') or []):
            req('DELETE', f'/auth/v1/admin/users/{u["id"]}/factors/{f["id"]}')
            removed += 1
    req('POST', '/rest/v1/rpc/admin_issue_temp', {'p_user': u['id']})
    print(f'{u["email"]}: new temporary password  {pw}')
    print('The person must replace it at the next sign-in.' + (f' Phone app removed ({removed}): they set it up again.' if mfa else ''))


def cmd_active(email, on):
    u = find(email)
    req('PATCH', f'/rest/v1/profiles?user_id=eq.{u["id"]}', {'active': on}, prefer='return=minimal')
    # a ban also stops sign-in and token refresh at once; profiles.active cuts off data even for a token already issued
    req('PUT', f'/auth/v1/admin/users/{u["id"]}', {'ban_duration': 'none' if on else '876000h'})
    print(f'{u["email"]}: ' + ('switched on' if on else 'switched off: cannot sign in, sees no data'))


def cmd_list():
    users = users_by_email()
    profiles = {p['user_id']: p for p in (req('GET', '/rest/v1/profiles?select=user_id,full_name,role,scope_org,scope_group,active,must_change_password') or [])}
    print(f'{"e-mail":34} {"name":24} {"role":8} {"scope":12} {"2FA":4} state')
    for email, u in sorted(users.items()):
        p = profiles.get(u['id'], {})
        two = 'yes' if any(f.get('status') == 'verified' for f in (u.get('factors') or [])) else 'no'
        state = ('OFF' if not p.get('active', True) else 'temp password' if p.get('must_change_password') else 'ok') if p else 'NO PROFILE'
        print(f'{email:34} {p.get("full_name", "-")[:24]:24} {p.get("role", "-"):8} {(p.get("scope_group") or p.get("scope_org") or "republic"):12} {two:4} {state}')


def main(argv):
    if not KEY or not API:
        die(f'service key or site address not found: run on the server (reads {ENV}) or set FN_SERVICE_KEY and FN_API')
    if len(argv) >= 2 and argv[0] == 'add':
        return cmd_add(argv[1])
    if len(argv) >= 2 and argv[0] == 'reset':
        return cmd_reset(argv[1], '--2fa' in argv[2:])
    if len(argv) == 2 and argv[0] in ('off', 'on'):
        return cmd_active(argv[1], argv[0] == 'on')
    if argv == ['list']:
        return cmd_list()
    print(__doc__)
    sys.exit(2)


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except RuntimeError as e:
        die(str(e))
