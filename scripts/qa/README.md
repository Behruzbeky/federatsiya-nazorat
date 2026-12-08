# QA checks (run before the council and after every change)

```bash
python scripts/serve.py 8765          # in one terminal
npm i --no-save playwright && npx playwright install chromium   # once
node scripts/qa/qa.cjs                # 9 roles x all pages x uz/ru/en, laptop size
node scripts/qa/qa.cjs --mobile       # the same at phone size
node scripts/qa/e2e.cjs               # money flow end to end (statement -> split -> orders -> confirmations -> month close), played on 04.01.2027 (E2E_TODAY)
node scripts/test-db-security.mjs     # database protections (needs @electric-sql/pglite@0.6.2)
```

Each script exits with an error code when something fails. `APP_URL` points them at another address,
`PLAYWRIGHT` at another Playwright install. The e2e run changes the demo data: press **Reset demo data**
(login screen or Settings) afterwards.
