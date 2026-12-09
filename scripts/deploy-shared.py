"""Publish the demo app to shared hosting over FTPS, then prove what the public site serves is byte-identical.

  FTP_USER=... FTP_PASS=... python scripts/deploy-shared.py [--dry-run]

Settings (environment): FTP_HOST (default istemol.uz), FTP_DIR (default domains/nazorat.istemol.uz/public_html),
SITE_URL (default https://nazorat.istemol.uz). Only the published app files are uploaded (whitelist below);
deploy/, supabase/, scripts/ and git data never leave this computer. Files on the server that we did not
upload are reported, not deleted. Exit code 1 if any published file differs from the local copy.
"""
import ftplib, hashlib, os, ssl, sys, urllib.request, pathlib, time

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOST = os.environ.get('FTP_HOST', 'istemol.uz')
DIR = os.environ.get('FTP_DIR', 'domains/nazorat.istemol.uz/public_html').strip('/')
SITE = os.environ.get('SITE_URL', 'https://nazorat.istemol.uz').rstrip('/')
DRY = '--dry-run' in sys.argv
TOP_FILES = ['index.html', 'presentation-guide.html', 'presentation-guide-uz.html', 'presentation-statement.csv']
TREES = ['css', 'js', 'assets']
SKIP = {'logo-source.jpg'}  # large source image, not used by the app

def files():
    out = [(f, ROOT / f) for f in TOP_FILES]
    for t in TREES:
        for p in sorted((ROOT / t).rglob('*')):
            if p.is_file() and p.name not in SKIP and not p.name.startswith('.'):
                out.append((p.relative_to(ROOT).as_posix(), p))
    out.append(('.htaccess', ROOT / 'deploy/shared-hosting/htaccess'))
    return out

def sha(b): return hashlib.sha256(b).hexdigest()

def main():
    items = files()
    print(f'{len(items)} files -> ftp://{HOST}/{DIR}  ({SITE})')
    if DRY:
        for rel, _ in items: print('  ', rel)
        return 0
    user, pw = os.environ['FTP_USER'], os.environ['FTP_PASS']
    ftp = ftplib.FTP_TLS(HOST, timeout=60, context=ssl.create_default_context())
    ftp.login(user, pw); ftp.prot_p(); ftp.cwd('/' + DIR)
    made = set()
    for rel, path in items:
        parts = rel.split('/')[:-1]
        for i in range(1, len(parts) + 1):
            d = '/'.join(parts[:i])
            if d not in made:
                try: ftp.mkd(d)
                except ftplib.error_perm: pass
                made.add(d)
        with open(path, 'rb') as fh: ftp.storbinary(f'STOR {rel}.part', fh)
        ftp.rename(f'{rel}.part', rel)  # readers never see a half-written file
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
    # verify over HTTPS what visitors actually receive
    bad = 0
    for rel, path in items:
        if rel == '.htaccess': continue
        url = f'{SITE}/{rel}?v={int(time.time())}'
        try:
            got = urllib.request.urlopen(urllib.request.Request(url, headers={'Cache-Control': 'no-cache'}), timeout=30).read()
        except Exception as e:
            print('  FAIL', rel, e); bad += 1; continue
        if sha(got) != sha(path.read_bytes()): print('  DIFFERS', rel); bad += 1
    print('verified over HTTPS:', len(items) - 1 - bad, 'identical,', bad, 'problems')
    return 1 if bad else 0

if __name__ == '__main__':
    sys.exit(main())
