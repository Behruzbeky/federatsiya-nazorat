# QA checks (run before the council and after every change)

```bash
python scripts/serve.py 8765          # in one terminal
npm i --no-save playwright && npx playwright install chromium   # once
node scripts/qa/qa.cjs                # 9 roles x all pages x uz/ru/en, laptop size
node scripts/qa/qa.cjs --mobile       # the same at phone size
node scripts/qa/e2e.cjs               # money flow end to end (statement -> split -> orders -> confirmations -> month close), played on 04.01.2027 (E2E_TODAY)
```

Server (PHP + MySQL, as on the hosting), on a throw-away local database:

```bash
# PHP 8.2 with pdo_mysql + sodium, MariaDB/MySQL on 127.0.0.1:3307 with an empty database fn_test for user fn/fnpass
PHP=/path/to/php MYSQL=/path/to/mariadb node scripts/qa/php-auth.cjs
```

php-auth.cjs drops and recreates its tables on every run: sign-in, 2FA, passwords, sessions, user administration, access requests and their approval, expiry of temporary passwords,
per-organisation reads and writes of records, separation of duties, closed months, all-or-nothing batches, history,
the audit chain and the switch to real work. Never point it at a database with real data.

Each script exits with an error code when something fails. `APP_URL` points them at another address,
`PLAYWRIGHT` at another Playwright install. The e2e run changes the demo data: press **Reset demo data**
(login screen or Settings) afterwards.
