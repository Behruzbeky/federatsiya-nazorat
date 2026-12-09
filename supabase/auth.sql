-- Sign-in support (applied after schema.sql and hardening.sql; idempotent, so re-running it is safe).
-- An account created by the administrator starts with a temporary password. Until the person replaces it,
-- mfa_ok() stays false, so every data policy refuses them: they can only change the password.
alter table profiles add column if not exists must_change_password boolean not null default true;
alter table profiles add column if not exists flagged_at timestamptz not null default now();  -- when the temporary password was issued
alter table profiles add column if not exists password_set_at timestamptz;                    -- last password change, set by the trigger below

-- Issuing a temporary password: the admin sets must_change_password = true; this records when.
create or replace function profile_flag_time() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.must_change_password and (tg_op = 'INSERT' or not old.must_change_password) then new.flagged_at := clock_timestamp(); end if;
  return new;
end $$;
drop trigger if exists profile_flag_time on profiles;
create trigger profile_flag_time before insert or update of must_change_password on profiles for each row execute function profile_flag_time();

-- Any password change in Supabase Auth (by the person or the admin) is timestamped here, inside the database,
-- so the browser cannot claim a change that did not happen.
create or replace function auth_password_time() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update public.profiles set password_set_at = clock_timestamp() where user_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists fn_password_time on auth.users;
create trigger fn_password_time after update of encrypted_password on auth.users for each row execute function auth_password_time();

-- Two-factor session AND the temporary password already replaced. Every data policy calls this.
create or replace function mfa_ok() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.active and not p.must_change_password) $$;

-- Called by the app after the person set a new password. Clears the flag only if the database saw a password
-- change after the temporary one was issued.
create or replace function password_changed() returns void language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'two-factor sign-in required'; end if;
  update public.profiles set must_change_password = false
   where user_id = (select auth.uid()) and must_change_password and password_set_at > flagged_at
  returning true into ok;
  if ok then perform public.write_audit('auth.password', (select auth.uid())::text, 'Parol almashtirildi');
  elsif exists (select 1 from public.profiles where user_id = (select auth.uid()) and must_change_password) then
    raise exception 'password not changed';
  end if;
end $$;
revoke all on function password_changed() from public, anon;
grant execute on function password_changed() to authenticated;

-- The browser cannot write the audit log; this records only the signed-in person's own sign-in and sign-out,
-- from a full (two-factor) session, at most once per 10 seconds per person and kind.
create or replace function audit_session(p_kind text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if p_kind not in ('login', 'logout') or me is null or not public.mfa_ok() then raise exception 'not allowed'; end if;
  if exists (select 1 from public.audit_log where user_id = me and kind = 'auth.' || p_kind and at > now() - interval '10 seconds') then return; end if;
  perform public.write_audit('auth.' || p_kind, me::text, null);
end $$;
revoke all on function audit_session(text) from public, anon;
grant execute on function audit_session(text) to authenticated;

-- Administrator tool (scripts/users.py, service_role only): mark a fresh temporary password, so the person must
-- replace it at the next sign-in. Called right after the Auth server stored that password.
create or replace function admin_issue_temp(p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set must_change_password = true, flagged_at = clock_timestamp() where user_id = p_user;
  if not found then raise exception 'no profile for %', p_user; end if;
  perform public.write_audit('admin.temp_password', p_user::text, 'Vaqtinchalik parol berildi');
end $$;
revoke all on function admin_issue_temp(uuid) from public, anon, authenticated;
grant execute on function admin_issue_temp(uuid) to service_role;
