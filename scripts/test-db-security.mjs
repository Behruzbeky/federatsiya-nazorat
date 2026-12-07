// Security tests for supabase/schema.sql + supabase/hardening.sql on an in-memory Postgres (PGlite).
// Run:  npm i --no-save @electric-sql/pglite@0.6.2 && node scripts/test-db-security.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const dir = process.argv[2] || fileURLToPath(new URL('../supabase', import.meta.url));
const db = new PGlite({ extensions: { pgcrypto } });
const ok = (m) => console.log('PASS', m), bad = (m) => { console.log('FAIL', m); process.exitCode = 1; };
const expectErr = async (m, sql, re) => { try { await db.exec(sql); bad(m + ' (no error)'); } catch (e) { (re.test(e.message) ? ok : bad)(m + ' -> ' + e.message.split('\n')[0]); } finally { await db.exec('reset role').catch(()=>{}); } };
await db.exec(`
create schema extensions; create schema auth; create schema vault;
create role anon nologin; create role authenticated nologin;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create table vault.secrets(name text, secret text);
create view vault.decrypted_secrets as select name, secret as decrypted_secret from vault.secrets;
grant usage on schema public, auth, extensions to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
`);
await db.exec(fs.readFileSync(dir + '/schema.sql', 'utf8')); ok('schema.sql applies');
await db.exec(fs.readFileSync(dir + '/hardening.sql', 'utf8')); ok('hardening.sql applies');
const U = { fin:'00000000-0000-0000-0000-000000000001', reg:'00000000-0000-0000-0000-000000000002', acc:'00000000-0000-0000-0000-000000000003', aud:'00000000-0000-0000-0000-000000000004', fin2:'00000000-0000-0000-0000-000000000005' };
await db.exec(`
insert into vault.secrets values ('audit_hmac_key', 'test-key-123');
insert into organizations(id,type,parent_id,name_uz) values ('CENTER','center',null,'M'),('R10','region','CENTER','Toshkent'),('R11','region','CENTER','Buxoro'),('R10-S1','society','R10','J1'),('R11-S1','society','R11','B1');
insert into auth.users values ('${U.fin}'),('${U.reg}'),('${U.acc}'),('${U.aud}'),('${U.fin2}');
insert into profiles values ('${U.fin}','Fin','fin',null,null),('${U.reg}','Reg','region','R10',null),('${U.acc}','Acc','acc','R10-S1',null),('${U.aud}','Aud','auditor',null,null),('${U.fin2}','Fin2','fin',null,null);
insert into members values ('FN-1','Ali','AA1234567','2026-01-01','O-1','R10-S1',null,'active','+998901112233'),('FN-2','Vali','AB7654321','2026-01-01','O-2','R11-S1',null,'active',null);
insert into obligations(id,from_org,to_org,period,rule_id,pct,amount,due_on,status) values
 ('O-S','R10-S1','R10','2026-11-01','R-5.9',20,1000,'2026-12-05','ordered'),
 ('O-OUT','R10','CENTER','2026-11-01','R-5.9',10,500,'2026-12-05','ordered');
insert into payment_orders(id,obligation_id,issued_on,amount) values ('P1','O-S','2026-12-01',1000);
`);
const q = async (pre, sql) => { await db.exec(pre); try { return await db.query(sql); } finally { await db.exec('reset role'); } };
const as = (u) => `set role authenticated; select set_config('request.jwt.claim.sub','${u}',false), set_config('request.jwt.claims','{"aal":"aal2"}',false);`;
// value checks
await expectErr('negative obligation rejected', `insert into obligations(id,from_org,to_org,period,rule_id,pct,amount,due_on) values ('X','R10-S1','R10','2026-11-01','r',20,-5,'2026-12-05')`, /oblig_vals/);
await expectErr('pct > 100 rejected', `insert into obligations(id,from_org,to_org,period,rule_id,pct,amount,due_on) values ('X','R10-S1','R10','2026-11-01','r',120,5,'2026-12-05')`, /oblig_vals/);
// confirmations
await db.exec(as(U.reg) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-S','BANK-1','2026-12-03',400); reset role;`);
let o = (await db.query(`select paid,status from obligations where id='O-S'`)).rows[0];
(o.paid == 400 && o.status === 'partial' ? ok : bad)('region confirms incoming, obligation becomes partial 400: ' + JSON.stringify(o));
await expectErr('overpay rejected', as(U.reg) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-S','BANK-2','2026-12-03',700)`, /exceeds/);
await expectErr('same bank ref twice rejected', as(U.reg) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-S','BANK-1','2026-12-03',100)`, /conf_ref_unique/);
await expectErr('future date rejected', as(U.reg) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-S','BANK-3','2099-01-01',100)`, /row-level security/);
await expectErr('region cannot confirm its own outgoing', as(U.reg) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-OUT','BANK-4','2026-12-03',100)`, /row-level security/);
await expectErr('no MFA -> rejected', `set role authenticated; select set_config('request.jwt.claim.sub','${U.fin}',false), set_config('request.jwt.claims','{"aal":"aal1"}',false); insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-OUT','BANK-5','2026-12-03',100)`, /row-level security/);
await db.exec(as(U.fin) + `insert into bank_confirmations(obligation_id,transaction_ref,confirmed_on,amount) values ('O-S','BANK-6','2026-12-06',600); reset role;`);
o = (await db.query(`select paid,status from obligations where id='O-S'`)).rows[0];
(o.paid == 1000 && o.status === 'doneLate' ? ok : bad)('full payment after due date -> doneLate: ' + JSON.stringify(o));
// personal data
await expectErr('passport number hidden from table API', as(U.acc) + `select doc_no from members`, /permission denied/);
const vis = await q(as(U.acc), `select id, full_name from members`); (vis.rows.length===1?ok:bad)('safe member columns still readable');
// audit
await expectErr('browser cannot call write_audit', as(U.acc) + `select write_audit('x','y','z')`, /permission denied/);
await expectErr('audit is append-only', `update audit_log set kind='x'`, /append-only/);
const n = (await db.query(`select count(*)::int c from audit_log`)).rows[0].c;
(n >= 5 ? ok : bad)('triggers wrote ' + n + ' audit entries automatically');
let v = (await q(as(U.aud), `select * from verify_audit_chain()`)).rows;
(v.length === 0 ? ok : bad)('chain verifies intact');
await db.exec(`alter table audit_log disable trigger trg_audit_immutable; update audit_log set payload='{"amount":1}' where id=3; alter table audit_log enable trigger trg_audit_immutable;`);
v = (await q(as(U.aud), `select * from verify_audit_chain()`)).rows;
(v.length && v[0].broken_id == 3 ? ok : bad)('payload tamper detected at entry ' + JSON.stringify(v));
await expectErr('accountant cannot run verify', as(U.acc) + `select * from verify_audit_chain()`, /not allowed/);

// second pass
const cnt = async (u, sql) => (await q(as(u), sql)).rows.length;
(await cnt(U.reg, `select id from members`) === 1 ? ok : bad)('region sees only its own region members');
(await cnt(U.fin, `select id from members`) === 2 ? ok : bad)('republic role sees all members');
const plan = (await q(as(U.reg), `explain select id from members`)).rows.map(r => r['QUERY PLAN']).join('\n');
(/InitPlan/.test(plan) ? ok : bad)('scope is computed once per query (InitPlan), not per row');
await db.exec(`update profiles set active = false where user_id = '${U.reg}'`);
(await cnt(U.reg, `select id from members`) === 0 ? ok : bad)('switched-off employee loses access at once');
await db.exec(`update profiles set active = true where user_id = '${U.reg}'`);
await expectErr('anonymous visitor cannot call helper functions', `set role anon; select my_role()`, /permission denied/);
await expectErr('staff cannot run mark_overdue', as(U.acc) + `select mark_overdue()`, /permission denied/);
await db.exec(`insert into obligations(id,from_org,to_org,period,rule_id,pct,amount,due_on) values ('O-P','R10-S1','R10','2026-11-01','r',20,300,'2026-12-05'),('O-LATE','R10-S1','CENTER','2026-10-01','r',10,100,'2026-11-05')`);
await expectErr('order larger than the debt rejected', as(U.acc) + `insert into payment_orders(id,obligation_id,issued_on,amount) values ('P-BIG','O-P','2026-12-07',301)`, /exceeds/);
await db.exec(as(U.acc) + `insert into payment_orders(id,obligation_id,issued_on,amount) values ('P-OK','O-P','2026-12-07',300); reset role;`);
o = (await db.query(`select status from obligations where id='O-P'`)).rows[0];
(o.status === 'ordered' ? ok : bad)('issuing an order marks the obligation ordered: ' + o.status);
const m = (await db.query(`select mark_overdue() n`)).rows[0].n;
o = (await db.query(`select status from obligations where id='O-LATE'`)).rows[0];
(o.status === 'overdue' ? ok : bad)('nightly job marks unpaid past-due obligations overdue (' + m + ')');
const unindexed = (await db.query(`select c.conrelid::regclass || '.' || a.attname col from pg_constraint c join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.contype='f' and c.connamespace='public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid=c.conrelid and i.indkey[0]=c.conkey[1])`)).rows.map(r=>r.col);
(unindexed.length === 0 ? ok : bad)('every foreign key has an index' + (unindexed.length ? ': ' + unindexed.join(', ') : ''));
// rate limit
await db.exec(`insert into obligations(id,from_org,to_org,period,rule_id,pct,amount,due_on) select 'L'||g,'R10-S1','R10','2026-11-01','r',20,10,'2027-01-05' from generate_series(1,70) g`);
await expectErr('61st payment order in a minute throttled', as(U.acc) + `do $$ begin for i in 1..70 loop insert into payment_orders(id,obligation_id,issued_on,amount) values ('PO'||i,'L'||i,'2026-12-07',10); end loop; end $$`, /Too many requests/);
