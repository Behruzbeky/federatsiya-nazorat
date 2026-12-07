-- Federatsiya Nazorat — security hardening. Apply AFTER schema.sql.
-- Fixes found in the December 2026 security review:
--   1. audit hash did not cover basis/payload, could fork under concurrent writes and could be
--      recomputed by anyone with DB write access (plain SHA-256, no secret);
--   2. any logged-in user could call write_audit() without limit (forged noise, table flooding);
--   3. money columns had no range checks (negative amounts, pct > 100, paid > amount);
--   4. a bank confirmation could overpay, be dated in the future, reuse one bank reference for
--      several obligations, or be made by a region for money leaving that same region;
--   5. no per-user write throttling or query time limits (DoS through the API);
--   6. passport numbers and phones were readable by every role in scope.

-- ---------- 3. Value checks ----------
alter table tariffs            add constraint tariffs_pos      check (monthly > 0 and entry >= 0);
alter table charges            add constraint charges_pos      check (amount >= 0 and discount between 0 and amount);
alter table benefits           add constraint benefits_rate    check (discount between 0 and 1);
alter table payments           add constraint payments_pos     check (amount > 0);
alter table allocations        add constraint alloc_vals       check (amount >= 0 and pct between 0 and 100);
alter table obligations        add constraint oblig_vals       check (amount > 0 and pct between 0 and 100 and paid between 0 and amount and from_org is distinct from to_org);
alter table payment_orders     add constraint orders_pos       check (amount > 0);
alter table bank_confirmations add constraint conf_pos         check (amount > 0);
alter table group_expenses     add constraint expenses_pos     check (amount > 0);
-- one bank operation confirms one obligation only
alter table bank_confirmations add constraint conf_ref_unique  unique (transaction_ref);

-- ---------- 5. DoS limits ----------
-- A slow or huge query from the browser is cut off instead of holding the database.
alter role authenticated set statement_timeout = '8s';
alter role anon          set statement_timeout = '3s';
alter role authenticated set idle_in_transaction_session_timeout = '15s';

create table if not exists rate_limits (
  user_id uuid not null, bucket text not null, window_start timestamptz not null, hits int not null default 0,
  primary key (user_id, bucket, window_start)
);
alter table rate_limits enable row level security;            -- no policies: invisible to clients
revoke all on rate_limits from anon, authenticated;

-- Raises when the caller made more than p_max writes of this kind in the current minute.
create or replace function rate_limit(p_bucket text, p_max int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_win timestamptz := date_trunc('minute', now()); v_hits int;
begin
  if auth.uid() is null then return; end if;                  -- server jobs (service role) are not throttled
  insert into public.rate_limits as r (user_id, bucket, window_start, hits) values (auth.uid(), p_bucket, v_win, 1)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if v_hits > p_max then
    raise exception 'Too many requests (%): limit % per minute', p_bucket, p_max using errcode = 'P0429';
  end if;
end $$;
revoke all on function rate_limit(text, int) from public, anon, authenticated;

create or replace function throttle_writes() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.rate_limit(tg_table_name, tg_argv[0]::int); return new; end $$;
create trigger trg_rl_bank    before insert on bank_transactions  for each statement execute function throttle_writes('30');
create trigger trg_rl_orders  before insert on payment_orders     for each row execute function throttle_writes('60');
create trigger trg_rl_conf    before insert on bank_confirmations for each row execute function throttle_writes('60');
create trigger trg_rl_events  before insert on member_events      for each row execute function throttle_writes('120');
-- old counters are useless after a minute; run hourly (pg_cron): delete from rate_limits where window_start < now() - interval '1 hour';

-- ---------- 1 + 2. Audit chain ----------
-- HMAC key lives in Supabase Vault, not in the table: someone who can edit rows still cannot
-- rebuild a valid chain. Create it once:  select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'audit_hmac_key');
create or replace function audit_key() returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'audit_hmac_key' limit 1 $$;
revoke all on function audit_key() from public, anon, authenticated;

-- Canonical text of one entry: every column that matters, in fixed order, unambiguous separators.
create or replace function audit_canon(p_prev text, p_at timestamptz, p_user uuid, p_kind text, p_object text, p_basis text, p_payload jsonb)
returns text language sql immutable set search_path = '' as $$
  select concat_ws(chr(31), coalesce(p_prev, 'GENESIS'), to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
                   coalesce(p_user::text, '-'), p_kind, coalesce(p_object, '-'), coalesce(p_basis, '-'), coalesce(p_payload::text, '-')) $$;

create or replace function write_audit(p_kind text, p_object text, p_basis text, p_payload jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_prev text; v_at timestamptz := clock_timestamp(); v_key text := public.audit_key();
begin
  if v_key is null then raise exception 'audit_hmac_key is missing in Vault'; end if;
  perform pg_advisory_xact_lock(hashtext('audit_log'));        -- one writer at a time: the chain never forks
  select hash into v_prev from public.audit_log order by id desc limit 1;
  insert into public.audit_log (at, user_id, kind, object_ref, basis, payload, ip, prev_hash, hash)
  values (v_at, auth.uid(), p_kind, p_object, p_basis, p_payload,
          nullif(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), '')::inet,
          v_prev,
          encode(extensions.hmac(public.audit_canon(v_prev, v_at, auth.uid(), p_kind, p_object, p_basis, p_payload), v_key, 'sha256'), 'hex'));
end $$;
-- The browser no longer writes audit entries itself: the triggers below do, so nothing can be skipped or forged.
revoke all on function write_audit(text, text, text, jsonb) from public, anon, authenticated;

create or replace function audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_audit(tg_table_name || '.' || lower(tg_op), coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id'), null,
    case tg_op when 'INSERT' then to_jsonb(new) when 'DELETE' then to_jsonb(old)
               else jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)) end);
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['members','member_events','benefits','charges','bank_transactions','payments','allocations',
                           'obligations','payment_orders','bank_confirmations','group_expenses','tariffs','allocation_rules','profiles'] loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_row()', t);
  end loop;
end $$;

-- Recomputes the chain; returns the first broken entry (none = intact). Auditor/admin only.
create or replace function verify_audit_chain() returns table (broken_id bigint, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_prev text; v_key text := public.audit_key();
begin
  if not (public.mfa_ok() and public.my_role() in ('auditor', 'admin')) then raise exception 'not allowed'; end if;
  for r in select * from public.audit_log order by id loop
    if r.prev_hash is distinct from v_prev then broken_id := r.id; reason := 'prev_hash mismatch (row removed or reordered)'; return next; return; end if;
    if r.hash <> encode(extensions.hmac(public.audit_canon(r.prev_hash, r.at, r.user_id, r.kind, r.object_ref, r.basis, r.payload), v_key, 'sha256'), 'hex') then
      broken_id := r.id; reason := 'hash mismatch (row edited)'; return next; return;
    end if;
    v_prev := r.hash;
  end loop;
end $$;
revoke all on function verify_audit_chain() from public, anon;
grant execute on function verify_audit_chain() to authenticated;
-- Off-site anchor: once a day copy the last hash somewhere the DB admin cannot edit (e-mail, signed file):
--   select id, hash, at from audit_log order by id desc limit 1;

-- ---------- 4. Bank confirmations ----------
drop policy if exists conf_insert on bank_confirmations;
create policy conf_insert on bank_confirmations for insert to authenticated with check (
  mfa_ok() and confirmed_on <= current_date and exists (
    select 1 from obligations o where o.id = obligation_id and o.status in ('ordered', 'unconfirmed', 'partial', 'overdue') and (
      (my_role() in ('fin', 'head') and is_republic())
      or (my_role() = 'region' and o.to_org = (select p.scope_org from profiles p where p.user_id = auth.uid())
                               and o.from_org <> (select p.scope_org from profiles p where p.user_id = auth.uid()))
    )));
-- 'chair' confirmed money leaving its own society before; it no longer can.

-- Applies the confirmation to the obligation under a row lock: two confirmations at once cannot overpay.
create or replace function apply_confirmation() returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.obligations;
begin
  select * into o from public.obligations where id = new.obligation_id for update;
  if new.amount > o.amount - o.paid then raise exception 'Confirmation exceeds the unpaid amount (%)', o.amount - o.paid; end if;
  update public.obligations set paid = paid + new.amount,
    status = case when paid + new.amount < amount then 'partial'::public.obligation_status
                  when new.confirmed_on > due_on then 'doneLate' else 'done' end
  where id = o.id;
  return new;
end $$;
create trigger trg_apply_conf after insert on bank_confirmations for each row execute function apply_confirmation();

-- explicit MFA on the remaining writes
drop policy if exists bank_insert on bank_transactions;
create policy bank_insert on bank_transactions for insert to authenticated with check (mfa_ok() and in_scope(society_id) and my_role() in ('acc', 'fin'));
drop policy if exists orders_insert on payment_orders;
create policy orders_insert on payment_orders for insert to authenticated with check (
  mfa_ok() and my_role() in ('acc', 'fin') and exists (select 1 from obligations o where o.id = obligation_id and o.status in ('pending', 'overdue')));

-- ---------- 6. Personal data ----------
-- Passport number and phone are hidden from the table API; only group heads (own group) and auditors get them.
-- (a column revoke is ignored while the table-wide grant exists, so drop it and grant the safe columns)
revoke select on members from authenticated;
grant select (id, full_name, joined_on, order_ref, society_id, group_id, status) on members to authenticated;
create or replace function member_contact(p_id text) returns table (doc_no text, phone text)
language sql stable security definer set search_path = '' as $$
  select m.doc_no, m.phone from public.members m
  where m.id = p_id and public.in_scope(m.society_id)
    and (public.my_role() = 'auditor' or (public.my_role() = 'group' and m.group_id = public.my_group())) $$;
revoke all on function member_contact(text) from public, anon;
grant execute on function member_contact(text) to authenticated;

-- ---------- Indexes the policies and reports hit on every request ----------
create index if not exists members_society_idx   on members (society_id, group_id);
create index if not exists bank_society_idx      on bank_transactions (society_id, booked_on);
create index if not exists oblig_from_idx        on obligations (from_org, period);
create index if not exists oblig_to_idx          on obligations (to_org, period);
create index if not exists orders_oblig_idx      on payment_orders (obligation_id);
create index if not exists conf_oblig_idx        on bank_confirmations (obligation_id);
create index if not exists alloc_txn_idx         on allocations (transaction_id);
create index if not exists orgs_parent_idx       on organizations (parent_id);
create index if not exists audit_at_idx          on audit_log (at);

-- ---------- 7. Second pass (Supabase security checklist + Postgres best practices) ----------
-- 7a. Offboarding. A profile cannot be deleted once it signed orders/confirmations (FKs), so it is switched off instead.
--     Every policy reads the profile, so access stops at once, even while the person's JWT is still valid.
alter table profiles add column if not exists active boolean not null default true;
create or replace function my_role() returns app_role language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.user_id = (select auth.uid()) and p.active $$;
create or replace function my_group() returns text language sql stable security definer set search_path = '' as $$
  select p.scope_group from public.profiles p where p.user_id = (select auth.uid()) and p.active $$;
create or replace function is_republic() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.active
                 and p.scope_org is null and p.role in ('head', 'fin', 'auditor', 'admin')) $$;

-- 7b. RLS speed. in_scope(org) looked up the profile and the org tree for EVERY row. my_orgs() returns the caller's
--     organisations once; policies wrap it in (select ...) so Postgres runs it once per query (InitPlan), not per row.
create or replace function my_orgs() returns text[] language sql stable security definer set search_path = '' as $$
  select array_agg(o.id) from public.profiles p join public.organizations o on o.id = p.scope_org or o.parent_id = p.scope_org
  where p.user_id = (select auth.uid()) and p.active and p.scope_org is not null $$;
create or replace function in_scope(org text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.mfa_ok() and (public.is_republic() or org = any (public.my_orgs())) $$;

drop policy if exists profiles_self on profiles;
create policy profiles_self on profiles for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists org_read on organizations;
create policy org_read on organizations for select to authenticated using ((select mfa_ok()) and (select my_role()) is not null);
drop policy if exists rules_read on allocation_rules;
create policy rules_read on allocation_rules for select to authenticated using ((select mfa_ok()) and (select my_role()) is not null);
drop policy if exists tariffs_read on tariffs;
create policy tariffs_read on tariffs for select to authenticated using ((select mfa_ok()) and (select my_role()) is not null);
drop policy if exists holidays_read on holidays;
create policy holidays_read on holidays for select to authenticated using ((select mfa_ok()) and (select my_role()) is not null);
drop policy if exists groups_read on support_groups;
create policy groups_read on support_groups for select to authenticated using (
  (select mfa_ok()) and ((select is_republic()) or society_id = any ((select my_orgs())::text[])));
drop policy if exists members_read on members;
create policy members_read on members for select to authenticated using (
  (select mfa_ok()) and ((select is_republic()) or society_id = any ((select my_orgs())::text[]))
  and ((select my_role()) <> 'group' or group_id = (select my_group())));
drop policy if exists bank_read on bank_transactions;
create policy bank_read on bank_transactions for select to authenticated using (
  (select mfa_ok()) and (select my_role()) <> 'group' and ((select is_republic()) or society_id = any ((select my_orgs())::text[])));
drop policy if exists obligations_read on obligations;
create policy obligations_read on obligations for select to authenticated using (
  (select mfa_ok()) and ((select is_republic()) or from_org = any ((select my_orgs())::text[]) or to_org = any ((select my_orgs())::text[])));
drop policy if exists registers_read on register_submissions;
create policy registers_read on register_submissions for select to authenticated using (
  (select mfa_ok()) and ((select is_republic()) or org_id = any ((select my_orgs())::text[])));
drop policy if exists tasks_read on tasks;
create policy tasks_read on tasks for select to authenticated using (
  (select mfa_ok()) and ((select my_role()) = assignee_role or (select is_republic())));
drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select to authenticated using ((select mfa_ok()) and (select my_role()) in ('auditor', 'admin', 'fin'));
drop policy if exists bank_insert on bank_transactions;
create policy bank_insert on bank_transactions for insert to authenticated with check (
  (select mfa_ok()) and (select my_role()) in ('acc', 'fin') and ((select is_republic()) or society_id = any ((select my_orgs())::text[])));

-- 7c. Functions. Postgres lets PUBLIC (so also anon) execute every new function, and Supabase exposes them as RPC.
--     Take that away from all of them; give authenticated only what policies and the app actually call.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace loop
    execute format('revoke all on function %s from public, anon', f);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public;
grant execute on function my_role(), my_group(), mfa_ok(), is_republic(), my_orgs(), in_scope(text),
                          verify_audit_chain(), member_contact(text) to authenticated;

-- 7d. Obligation life cycle in the database, not in the browser.
create or replace function on_order() returns trigger language plpgsql security definer set search_path = '' as $$
declare o public.obligations;
begin
  select * into o from public.obligations where id = new.obligation_id for update;
  if new.amount > o.amount - o.paid then raise exception 'Order exceeds the unpaid amount (%)', o.amount - o.paid; end if;
  update public.obligations set status = 'ordered' where id = o.id and status in ('pending', 'overdue');
  return new;
end $$;
create trigger trg_on_order after insert on payment_orders for each row execute function on_order();

create or replace function mark_overdue() returns int language sql security definer set search_path = '' as $$
  with u as (update public.obligations set status = 'overdue'
             where status in ('pending', 'ordered', 'unconfirmed') and due_on < current_date and paid < amount returning 1)
  select count(*)::int from u $$;
revoke all on function mark_overdue() from public, anon, authenticated;
-- pg_cron (enable the extension in the dashboard), every night:
--   select cron.schedule('mark-overdue', '5 0 * * *', 'select public.mark_overdue()');
--   select cron.schedule('rate-limit-gc', '15 * * * *', $$delete from public.rate_limits where window_start < now() - interval '1 hour'$$);

-- 7e. Every foreign key used in joins and policies gets an index (Postgres does not create them itself).
create index if not exists events_member_idx    on member_events (member_id);
create index if not exists benefits_member_idx  on benefits (member_id);
create index if not exists payments_txn_idx     on payments (transaction_id);
create index if not exists payments_member_idx  on payments (member_id);
create index if not exists payments_charge_idx  on payments (charge_id);
create index if not exists expenses_group_idx   on group_expenses (group_id);
create index if not exists registers_org_idx    on register_submissions (org_id, period);
create index if not exists groups_society_idx   on support_groups (society_id);
create index if not exists members_group_idx    on members (group_id);
create index if not exists profiles_scope_idx   on profiles (scope_org);
create index if not exists profiles_group_idx   on profiles (scope_group);
create index if not exists alloc_rule_idx       on allocations (rule_id, rule_version);
create index if not exists charges_tariff_idx   on charges (tariff_id);
create index if not exists bank_import_idx      on bank_transactions (imported_by);
create index if not exists orders_author_idx    on payment_orders (created_by);
create index if not exists conf_author_idx      on bank_confirmations (confirmed_by);
create index if not exists events_author_idx    on member_events (created_by);
create index if not exists audit_user_idx       on audit_log (user_id);

-- ---------- Dashboard settings (cannot be done in SQL) ----------
-- Auth: sign-ups OFF; JWT expiry 15 min (offboarding also sets profiles.active = false); MFA (TOTP) required; Attack Protection -> CAPTCHA on sign-in; password min length 12 + leaked-password check;
--       rate limits: sign-in 10/5 min per IP, token refresh default, OTP 5/h.
-- API:  Max rows = 1000 (no unbounded selects); expose only the 'public' schema; never ship the service_role key to the browser.
-- Network: restrict direct DB connections to the server IPs (Network Restrictions); SSL enforcement ON.
-- Hosting: put the site behind Cloudflare (free plan) for L3/L4/L7 DDoS absorption and per-IP rate limiting;
--          add headers there: Strict-Transport-Security, X-Frame-Options DENY, X-Content-Type-Options nosniff.
-- Backups: Point-in-Time Recovery ON; test a restore once a quarter.
