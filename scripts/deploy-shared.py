"""Publish the app to shared hosting over FTPS, then prove what the public site serves is byte-identical.

  FTP_USER=... FTP_PASS=... python scripts/deploy-shared.py [--dry-run]
  FTP_USER=... FTP_PASS=... python scripts/deploy-shared.py --init   # once: MySQL database, secrets, first administrator

Sign-in runs on the host's PHP + MySQL: public_html/api/index.php only loads ~/fn-nazorat/app.php, which sits
outside the web root next to config.php (database password and keys; made by --init, never in git, never printed).
The published js/config.js switches the app to real sign-in (no role picker).

Settings (environment): FTP_HOST (default istemol.uz), FTP_DIR (default domains/nazorat.istemol.uz/public_html),
SITE_URL (default https://nazorat.istemol.uz). Only the published app files are uploaded (whitelist below);
scripts/ and git data never leave this computer. Files on the server that we did not
upload are reported, not deleted. Exit code 1 if any published file differs from the local copy.
"""
import base64, ftplib, hashlib, io, json, os, secrets, ssl, subprocess, sys, urllib.parse, urllib.request, pathlib, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOST = os.environ.get('FTP_HOST', 'istemol.uz')
DIR = os.environ.get('FTP_DIR', 'domains/nazorat.istemol.uz/public_html').strip('/')
SITE = os.environ.get('SITE_URL', 'https://nazorat.istemol.uz').rstrip('/')
DRY = '--dry-run' in sys.argv
TOP_FILES = ['index.html', 'presentation-guide.html', 'presentation-guide-uz.html', 'presentation-statement.csv']
TREES = ['css', 'js', 'assets']
SKIP = {'logo-source.jpg'}  # large source image, not used by the app
PRIVATE = 'fn-nazorat'      # in the account's home, outside every web root
PANEL = os.environ.get('PANEL_URL', 'https://web4.webspace.uz:2222')
CONFIG_JS = b"// Published by scripts/deploy-shared.py: real sign-in and data on this site's server.\nexport const AUTH = { server: true };\n"

def files():
    """(served path, bytes) for everything published under public_html."""
    out = [(f, (ROOT / f).read_bytes()) for f in TOP_FILES]
    for t in TREES:
        for p in sorted((ROOT / t).rglob('*')):
            if p.is_file() and p.name not in SKIP and not p.name.startswith('.'):
                rel = p.relative_to(ROOT).as_posix()
                out.append((rel, CONFIG_JS if rel == 'js/config.js' else p.read_bytes()))
    out.append(('api/index.php', (ROOT / 'server/php/index.php').read_bytes()))
    out.append(('.htaccess', (ROOT / 'server/htaccess').read_bytes()))
    return out

def sha(b): return hashlib.sha256(b).hexdigest()

def put(ftp, rel, data):
    ftp.storbinary(f'STOR {rel}.part', io.BytesIO(data))
    ftp.rename(f'{rel}.part', rel)  # readers never see a half-written file

def connect():
    ftp = ftplib.FTP_TLS(HOST, timeout=60, context=ssl.create_default_context())
    ftp.login(os.environ['FTP_USER'], os.environ['FTP_PASS']); ftp.prot_p()
    return ftp

def exists(ftp, path):
    try: ftp.size(path); return True
    except ftplib.error_perm: return False

def read_config(ftp):
    """The values in ~/fn-nazorat/config.php, or None if there is none yet."""
    buf = io.BytesIO()
    try: ftp.retrbinary(f'RETR /{PRIVATE}/config.php', buf.write)
    except ftplib.error_perm: return None
    import re
    return dict(re.findall(r"'(\w+)' => '([^']*)'", buf.getvalue().decode()))

def php_config(c):
    return ("<?php\n// Federatsiya Nazorat secrets (made by deploy-shared.py --init). Keep private; a copy belongs in the password manager.\nreturn " +
            '[' + ', '.join(f"'{k}' => '{v}'" for k, v in c.items()) + '];\n').encode()

def init():
    """Once: config.php with fresh secrets, the MySQL database, the site, the first administrator.
    Safe to run again after a failure: it continues from what is already there and stops once an administrator exists."""
    if DRY: print('--init changes the server; it has no dry run'); return 2
    ftp = connect()
    try: ftp.mkd('/' + PRIVATE)
    except ftplib.error_perm: pass
    ftp.sendcmd(f'SITE CHMOD 700 /{PRIVATE}')
    user = os.environ['FTP_USER']; short = 'nazorat'
    cfg = read_config(ftp)
    if cfg is None:  # secrets first, so a later failure can resume with the same database password
        cfg = {'db_host': 'localhost', 'db_name': f'{user}_{short}', 'db_user': f'{user}_{short}', 'db_pass': secrets.token_urlsafe(24),
               'totp_key': base64.b64encode(secrets.token_bytes(32)).decode(), 'audit_key': secrets.token_hex(32), 'setup_token': secrets.token_hex(32)}
        put(ftp, f'/{PRIVATE}/config.php', php_config(cfg)); ftp.sendcmd(f'SITE CHMOD 600 /{PRIVATE}/config.php')
    elif not cfg.get('setup_token'):
        print('already initialised: an administrator exists'); ftp.quit(); return 1
    ftp.quit()
    body = urllib.parse.urlencode({'action': 'create', 'name': short, 'user': short, 'passwd': cfg['db_pass'], 'passwd2': cfg['db_pass']}).encode()
    auth = base64.b64encode(f"{user}:{os.environ['FTP_PASS']}".encode()).decode()
    try:
        r = urllib.request.urlopen(urllib.request.Request(PANEL + '/CMD_API_DATABASES', data=body, headers={'Authorization': 'Basic ' + auth}), timeout=60).read()
    except urllib.error.HTTPError as e:  # the panel answers 500 when the database already exists (a resumed run)
        r = f'error=1&text=HTTP {e.code}'.encode()
    res = urllib.parse.parse_qs(r.decode('cp1251', 'replace'))
    print('database:', 'created' if res.get('error', ['1'])[0] == '0' else f"not created now ({(res.get('text') or ['?'])[0]}); continuing in case it already exists")
    if publish(): return 1
    email = os.environ.get('FN_ADMIN_EMAIL', 'admin@nazorat.istemol.uz'); name = os.environ.get('FN_ADMIN_NAME', 'Administrator')
    req = urllib.request.Request(SITE + '/api/setup', data=json.dumps({'full_name': name, 'email': email}).encode(),
                                 headers={'Content-Type': 'application/json', 'X-FN': '1', 'X-FN-Setup': cfg['setup_token']})
    try:
        out = json.loads(urllib.request.urlopen(req, timeout=60).read())
        print(f"\nFirst administrator: {out['email']}\nTemporary password:  {out['password']}\n(sign in at {SITE}, set up the phone app, choose your own password)\n")
    except urllib.error.HTTPError as e:
        print('setup answered', e.code, e.read()[:200])
        if e.code != 409: return 1
    # the setup token has done its job: remove it so /api/setup can never be used again
    cfg['setup_token'] = ''
    ftp = connect(); put(ftp, f'/{PRIVATE}/config.php', php_config(cfg)); ftp.sendcmd(f'SITE CHMOD 600 /{PRIVATE}/config.php'); ftp.quit()
    print('setup token removed')
    return 0

def publish():
    items = files()
    print(f'{len(items)} files -> ftp://{HOST}/{DIR}  ({SITE})  + ~/{PRIVATE}/app.php')
    if DRY:
        for rel, _ in items: print('  ', rel)
        return 0
    ftp = connect()
    put(ftp, f'/{PRIVATE}/app.php', (ROOT / 'server/php/app.php').read_bytes())  # the code outside the web root
    # the organisation list: the server refuses records of organisations that do not exist
    orgs = subprocess.run(['node', str(ROOT / 'scripts/orgs.mjs')], capture_output=True, check=True).stdout
    assert json.loads(orgs), 'empty organisation list'
    put(ftp, f'/{PRIVATE}/orgs.json', orgs)
    ftp.cwd('/' + DIR)
    made = set()
    for rel, data in items:
        parts = rel.split('/')[:-1]
        for i in range(1, len(parts) + 1):
            d = '/'.join(parts[:i])
            if d not in made:
                try: ftp.mkd(d)
                except ftplib.error_perm: pass
                made.add(d)
        put(ftp, rel, data)
    # anything on the server that is not ours is listed for a human to look at
    ours = {rel for rel, _ in items} | made | {'cgi-bin'}
    extra = []
    def walk(d):
        for name, facts in ftp.mlsd(d or '.'):
            if name in ('.', '..'): continue
            rel = f'{d}/{name}' if d else name
            if facts.get('type') == 'dir':
                if rel not in ours: extra.append(rel + '/')
                elif rel != 'cgi-bin': walk(rel)
            elif rel not in ours: extra.append(rel)
    walk('')
    ftp.quit()
    print('uploaded', len(items), 'files')
    if extra: print('NOT OURS on the server (left untouched):', ', '.join(extra))
    # verify over HTTPS what visitors actually receive (PHP runs instead of being served, so it is checked by calling it)
    bad = 0; served = [(r, d) for r, d in items if r not in ('.htaccess', 'api/index.php')]
    for rel, data in served:
        url = f'{SITE}/{rel}?v={int(time.time())}'
        try:
            got = urllib.request.urlopen(urllib.request.Request(url, headers={'Cache-Control': 'no-cache'}), timeout=30).read()
        except Exception as e:
            print('  FAIL', rel, e); bad += 1; continue
        if sha(got) != sha(data): print('  DIFFERS', rel); bad += 1
    # /api/health goes through PHP and the database: a broken config or database fails here, not on the first sign-in
    try:
        h = json.loads(urllib.request.urlopen(urllib.request.Request(SITE + '/api/health', headers={'Cache-Control': 'no-cache'}), timeout=30).read())
        api = 'ok' if h.get('ok') is True else f'unexpected {h}'
        try:
            urllib.request.urlopen(SITE + '/api/state', timeout=30); api = 'state readable without sign-in!'
        except urllib.error.HTTPError as e:
            if e.code != 401: api = f'/api/state HTTP {e.code}'
    except urllib.error.HTTPError as e: api = f'HTTP {e.code}'
    except Exception as e: api = str(e)
    if api != 'ok': bad += 1
    print('verified over HTTPS:', len(served) - bad + (api != 'ok'), 'identical,', bad, 'problems; API:', api)
    return 1 if bad else 0

def main():
    return init() if '--init' in sys.argv else publish()

if __name__ == '__main__':
    sys.exit(main())
