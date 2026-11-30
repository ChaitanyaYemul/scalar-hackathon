create table public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  role text not null default 'FARMER' check (role in ('FARMER','COORDINATOR','ADMIN')),
  verified_at timestamptz,
  suspended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.user_profiles (
  user_id uuid primary key references public.users on delete cascade,
  name text not null check (length(name) between 1 and 100),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  phone_verified_at timestamptz,
  age smallint not null check (age between 18 and 120),
  language text not null check (language in ('mr','hi','en')),
  photo text not null check (octet_length(photo) between 30 and 900000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users on delete cascade,
  purpose text not null check (purpose in ('signup','reset')),
  digest text not null,
  attempts smallint not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  consumed_at timestamptz
);
create index otp_user_recent on public.otp_codes(user_id, created_at desc);
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '12 hours'),
  revoked_at timestamptz
);
create index sessions_user on public.sessions(user_id);
create table public.request_limits (
  bucket text primary key,
  since timestamptz not null default now(),
  count integer not null default 1
);
create table public.irrigation_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 100),
  coordinator_id uuid not null references public.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.irrigation_channels (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.irrigation_groups,
  name text not null check (length(name) between 1 and 100),
  unique(group_id, name),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.channel_members (
  channel_id uuid not null references public.irrigation_channels,
  user_id uuid not null references public.users,
  created_at timestamptz not null default now(),
  primary key(channel_id,user_id)
);
create index channel_members_user on public.channel_members(user_id);
create table public.water_schedules (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.irrigation_channels,
  farmer_id uuid not null references public.users,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED','TURN_STARTED','WATER_RELEASED','CANCELLED')),
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create extension if not exists btree_gist with schema extensions;
alter table public.water_schedules add constraint no_channel_overlap
  exclude using gist (channel_id with =, tstzrange(starts_at,ends_at,'[)') with &&)
  where (status <> 'CANCELLED');
create index water_schedules_farmer on public.water_schedules(farmer_id,starts_at);
create table public.water_handoffs (
  id uuid primary key default gen_random_uuid(),
  source_schedule_id uuid not null unique references public.water_schedules,
  recipient_schedule_id uuid not null unique references public.water_schedules,
  channel_id uuid not null references public.irrigation_channels,
  from_farmer uuid not null references public.users,
  to_farmer uuid not null references public.users,
  status text not null default 'HANDOVER_PENDING' check (status in ('HANDOVER_PENDING','RECEIVED_CONFIRMED','NOT_RECEIVED','DELAYED','BLOCKED','DISPUTED')),
  released_at timestamptz not null default now(),
  received_at timestamptz,
  check (source_schedule_id <> recipient_schedule_id and from_farmer <> to_farmer),
  check ((status = 'RECEIVED_CONFIRMED') = (received_at is not null)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index water_handoffs_farmers on public.water_handoffs(from_farmer,to_farmer,created_at desc);
create index water_handoffs_recipient on public.water_handoffs(to_farmer,created_at desc);
create table public.handoff_confirmations (
  id uuid primary key default gen_random_uuid(),
  handoff_id uuid not null references public.water_handoffs,
  actor_id uuid not null references public.users,
  report text not null check (report in ('release','received','not_received','flowing','stopped')),
  language text check (language in ('mr','hi','en')),
  call_id text,
  created_at timestamptz not null default now()
);
create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  handoff_id uuid not null unique references public.water_handoffs,
  status text not null default 'OPEN' check (status in ('OPEN','ESCALATED','RESOLVED')),
  escalation_at timestamptz not null,
  resolved_at timestamptz,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index incidents_due on public.incidents(escalation_at) where status = 'OPEN';
create table public.incident_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents,
  actor_id uuid references public.users,
  event text not null,
  created_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users,
  handoff_id uuid references public.water_handoffs,
  event text not null,
  call_state text not null default 'NOT_REQUESTED' check (call_state in ('NOT_REQUESTED','PENDING','SENDING','SENT')),
  call_claimed_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on public.notifications(user_id,created_at desc);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.users,
  entity_id uuid,
  event text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_entity on public.audit_logs(entity_id,created_at);
create table public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.users,
  target_id uuid not null references public.users,
  action text not null,
  created_at timestamptz not null default now()
);
create table public.voice_prompts (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.users,
  action text not null,
  target_id uuid not null,
  channel_id uuid,
  language text check (language in ('en','hi','mr')),
  call_id text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 minutes'),
  confirmed_at timestamptz,
  result jsonb
);
create index voice_prompts_call on public.voice_prompts(call_id, created_at desc) where call_id is not null;
create table public.voice_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users,
  phone text not null,
  notification_id uuid unique references public.notifications,
  provider_call_id text unique,
  created_at timestamptz not null default now()
);

create function public.touch_updated() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

do $$
declare name text;
begin
  foreach name in array array['users','user_profiles','otp_codes','sessions','request_limits','irrigation_groups','irrigation_channels','channel_members','water_schedules','water_handoffs','handoff_confirmations','incidents','incident_events','notifications','audit_logs','admin_actions','voice_prompts','voice_calls']
  loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on table public.%I from public, anon, authenticated',name);
    execute format('grant select,insert,update,delete on table public.%I to service_role',name);
  end loop;
  foreach name in array array['users','user_profiles','irrigation_groups','irrigation_channels','water_schedules','water_handoffs','incidents']
  loop
    execute format('create trigger touch_updated before update on public.%I for each row execute function public.touch_updated()',name);
  end loop;
end $$;

create function public.clear_phone_verification() returns trigger language plpgsql as $$
begin
  if new.phone is distinct from old.phone then new.phone_verified_at := null; end if;
  return new;
end $$;
create trigger profile_phone_changed before update of phone on public.user_profiles
  for each row execute function public.clear_phone_verification();

create function public.pb_verify_phone(p_actor uuid,p_user uuid,p_phone text) returns boolean language plpgsql as $$
begin
  if not exists(select 1 from public.users where id=p_actor and role='ADMIN' and verified_at is not null and suspended_at is null)
     or not exists(select 1 from public.users where id=p_user and verified_at is not null and suspended_at is null) then
    raise exception 'Phone verification denied';
  end if;
  update public.user_profiles set phone_verified_at=now() where user_id=p_user and phone=p_phone;
  if not found then return false; end if;
  insert into public.admin_actions(actor_id,target_id,action) values(p_actor,p_user,'PHONE_VERIFIED');
  insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,p_user,'PHONE_VERIFIED');
  return true;
end $$;

create function public.pb_rate(p_bucket text, p_limit int, p_seconds int) returns boolean language plpgsql as $$
declare hits integer;
begin
  insert into public.request_limits as r(bucket) values (p_bucket)
  on conflict (bucket) do update set
    count = case when now() >= r.since + make_interval(secs => p_seconds) then 1 else r.count + 1 end,
    since = case when now() >= r.since + make_interval(secs => p_seconds) then now() else r.since end
  returning count into hits;
  return hits <= p_limit;
end $$;

create function public.pb_signup(p_email text,p_hash text,p_name text,p_phone text,p_age int,p_language text,p_photo text)
returns uuid language plpgsql as $$
declare account uuid;
begin
  insert into public.users(email,password_hash) values(p_email,p_hash) returning id into account;
  insert into public.user_profiles(user_id,name,phone,age,language,photo) values(account,p_name,p_phone,p_age,p_language,p_photo);
  insert into public.audit_logs(actor_id,entity_id,event) values(account,account,'USER_CREATED');
  return account;
end $$;

create function public.pb_issue_otp(p_user uuid,p_purpose text,p_digest text) returns uuid language plpgsql as $$
declare code_id uuid;
begin
  perform 1 from public.users where id=p_user for update;
  if (select count(*) from public.otp_codes where user_id=p_user and created_at>now()-interval '1 hour') >= 5
     or exists(select 1 from public.otp_codes where user_id=p_user and created_at>now()-interval '60 seconds') then
    return null;
  end if;
  update public.otp_codes set consumed_at=now() where user_id=p_user and purpose=p_purpose and consumed_at is null;
  insert into public.otp_codes(user_id,purpose,digest) values(p_user,p_purpose,p_digest) returning id into code_id;
  return code_id;
end $$;

create function public.pb_use_otp(p_user uuid,p_purpose text,p_digest text,p_new_hash text default null) returns boolean language plpgsql as $$
declare code public.otp_codes;
begin
  select * into code from public.otp_codes where user_id=p_user and purpose=p_purpose and consumed_at is null
    order by created_at desc limit 1 for update;
  if not found or code.expires_at <= now() or code.attempts >= 5 then return false; end if;
  if code.digest <> p_digest then
    update public.otp_codes set attempts=attempts+1 where id=code.id;
    return false;
  end if;
  update public.otp_codes set consumed_at=now() where id=code.id;
  if p_purpose='signup' then
    update public.users set verified_at=coalesce(verified_at,now()) where id=p_user;
  elsif p_purpose='reset' and p_new_hash is not null then
    update public.users set password_hash=p_new_hash where id=p_user;
    update public.sessions set revoked_at=now() where user_id=p_user and revoked_at is null;
  else raise exception 'Invalid OTP operation'; end if;
  insert into public.audit_logs(actor_id,entity_id,event) values(p_user,p_user,case when p_purpose='signup' then 'EMAIL_VERIFIED' else 'PASSWORD_RESET' end);
  return true;
end $$;

create function public.pb_manage_user(p_actor uuid,p_user uuid,p_role text,p_suspend boolean) returns void language plpgsql as $$
declare target public.users;
begin
  perform pg_advisory_xact_lock(937461);
  if p_actor=p_user or not exists(select 1 from public.users where id=p_actor and role='ADMIN' and suspended_at is null and verified_at is not null) then
    raise exception 'Administrator action denied';
  end if;
  select * into strict target from public.users where id=p_user for update;
  if target.role='COORDINATOR' and (coalesce(p_role,target.role)<>'COORDINATOR' or p_suspend is true)
    and exists(select 1 from public.irrigation_groups where coordinator_id=p_user) then
    raise exception 'Reassign the coordinator’s groups first';
  end if;
  update public.users set role=coalesce(p_role,role),
    suspended_at=case when p_suspend then coalesce(suspended_at,now()) when p_suspend is false then null else suspended_at end
    where id=p_user;
  if p_suspend is true or (p_role is not null and p_role<>target.role) then
    update public.sessions set revoked_at=now() where user_id=p_user and revoked_at is null;
  end if;
  insert into public.admin_actions(actor_id,target_id,action)
    values(p_actor,p_user,case when p_role is not null then 'ROLE_CHANGED' when p_suspend then 'USER_SUSPENDED' else 'USER_REACTIVATED' end);
  insert into public.audit_logs(actor_id,entity_id,event,details)
    values(p_actor,p_user,'ADMIN_USER_CHANGED',jsonb_build_object('role',p_role,'suspended',p_suspend));
end $$;

create function public.check_schedule_membership() returns trigger language plpgsql as $$
begin
  perform 1 from public.irrigation_channels where id=new.channel_id for update;
  if not exists(select 1 from public.channel_members where channel_id=new.channel_id and user_id=new.farmer_id) then
    raise exception 'The farmer is not a member of this channel';
  end if;
  if tg_op='UPDATE' and (new.starts_at,new.ends_at,new.farmer_id,new.channel_id) is distinct from
    (old.starts_at,old.ends_at,old.farmer_id,old.channel_id) and
    (old.status <> 'SCHEDULED' or exists(select 1 from public.water_handoffs where recipient_schedule_id=old.id)) then
    raise exception 'This turn already has recorded activity';
  end if;
  if tg_op='UPDATE' and new.status='CANCELLED' and
     (old.status <> 'SCHEDULED' or exists(select 1 from public.water_handoffs where recipient_schedule_id=old.id)) then
    raise exception 'This turn already has recorded activity';
  end if;
  return new;
end $$;
create trigger schedule_membership before insert or update on public.water_schedules
  for each row execute function public.check_schedule_membership();

create function public.check_member_removal() returns trigger language plpgsql as $$
begin
  perform 1 from public.irrigation_channels where id=old.channel_id for update;
  if exists(select 1 from public.water_schedules where channel_id=old.channel_id and farmer_id=old.user_id
    and (status='TURN_STARTED' or (status='SCHEDULED' and ends_at>now()))) then
    raise exception 'Move or cancel the farmer’s upcoming turns first';
  end if;
  return old;
end $$;
create trigger member_removal before delete on public.channel_members
  for each row execute function public.check_member_removal();

create function public.pb_confirm(p_actor uuid,p_prompt uuid,p_escalation_seconds int)
returns jsonb language plpgsql as $$
declare
  prompt public.voice_prompts;
  turn public.water_schedules;
  successor public.water_schedules;
  handoff public.water_handoffs;
  incident public.incidents;
  saved_result jsonb;
  event_name text;
  channel uuid;
begin
  if not exists(select 1 from public.users where id=p_actor and role='FARMER' and verified_at is not null and suspended_at is null) then
    raise exception 'Farmer action denied';
  end if;
  select * into prompt from public.voice_prompts where id=p_prompt and actor_id=p_actor for update;
  if not found then raise exception 'Confirmation not found'; end if;
  if prompt.result is not null then return prompt.result; end if;
  if prompt.expires_at <= now() then raise exception 'Confirmation expired'; end if;
  if prompt.action in ('start','release') then
    select channel_id into channel from public.water_schedules where id=prompt.target_id;
    perform 1 from public.irrigation_channels where id=channel for update;
    select * into turn from public.water_schedules where id=prompt.target_id and farmer_id=p_actor for update;
    if not found then raise exception 'Turn not found'; end if;
    if prompt.action='start' then
      if turn.status <> 'SCHEDULED' or now()<turn.starts_at or now()>=turn.ends_at
         or exists(select 1 from public.water_schedules where channel_id=turn.channel_id and status='TURN_STARTED') then
        raise exception 'This turn cannot be started now';
      end if;
      update public.water_schedules set status='TURN_STARTED',started_at=now() where id=turn.id returning * into turn;
      saved_result := to_jsonb(turn);
      event_name := 'TURN_STARTED';
    else
      if turn.status <> 'TURN_STARTED' then raise exception 'Start your turn before reporting release'; end if;
      select * into successor from public.water_schedules where channel_id=turn.channel_id and starts_at>=turn.ends_at
        and status <> 'CANCELLED' order by starts_at limit 1 for update;
      if not found or successor.farmer_id=p_actor or successor.status <> 'SCHEDULED'
        or not exists(select 1 from public.users where id=successor.farmer_id and role='FARMER' and suspended_at is null and verified_at is not null) then
        raise exception 'No eligible next farmer is scheduled';
      end if;
      if prompt.channel_id is distinct from successor.id then raise exception 'The next turn changed. Repeat the voice command'; end if;
      update public.water_schedules set status='WATER_RELEASED' where id=turn.id;
      insert into public.water_handoffs(source_schedule_id,recipient_schedule_id,channel_id,from_farmer,to_farmer)
        values(turn.id,successor.id,turn.channel_id,p_actor,successor.farmer_id) returning * into handoff;
      insert into public.notifications(user_id,handoff_id,event,call_state)
        values(successor.farmer_id,handoff.id,'HANDOVER_PENDING','PENDING');
      insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,handoff.id,'HANDOVER_CREATED');
      event_name := 'WATER_RELEASED';
    end if;
  else
    select * into handoff from public.water_handoffs where id=prompt.target_id for update;
    if not found then raise exception 'Handover not found'; end if;
    if prompt.action in ('received','not_received') then
      if handoff.to_farmer<>p_actor or handoff.received_at is not null then raise exception 'Receipt action denied or already recorded'; end if;
      if prompt.action='received' then
        update public.water_handoffs set status='RECEIVED_CONFIRMED',received_at=now() where id=handoff.id returning * into handoff;
        update public.incidents set status='RESOLVED',resolved_at=now(),resolution='Recipient confirmed delivery'
          where handoff_id=handoff.id and status<>'RESOLVED' returning * into incident;
        if found then
          insert into public.incident_events(incident_id,actor_id,event) values(incident.id,p_actor,'RECIPIENT_CONFIRMED');
          insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,incident.id,'INCIDENT_RESOLVED');
        end if;
        insert into public.notifications(user_id,handoff_id,event) values(handoff.from_farmer,handoff.id,'HANDOVER_CONFIRMED');
        event_name := 'HANDOVER_CONFIRMED';
      else
        if handoff.status='HANDOVER_PENDING' then
          update public.water_handoffs set status='NOT_RECEIVED' where id=handoff.id returning * into handoff;
        end if;
        insert into public.incidents as current_incident(handoff_id,escalation_at)
          values(handoff.id,now()+make_interval(secs=>p_escalation_seconds))
          on conflict(handoff_id) do update set status='OPEN',resolved_at=null,resolution=null,escalation_at=excluded.escalation_at
          where current_incident.status='RESOLVED' returning * into incident;
        if found then
          insert into public.incident_events(incident_id,actor_id,event) values(incident.id,p_actor,'WATER_NOT_RECEIVED');
          insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,incident.id,'INCIDENT_OPENED');
          insert into public.notifications(user_id,handoff_id,event,call_state)
            values(handoff.from_farmer,handoff.id,'REQUEST_FLOW_REPORT','PENDING');
        end if;
        event_name := 'WATER_NOT_RECEIVED';
      end if;
    elsif prompt.action in ('flowing','stopped') then
      if handoff.from_farmer<>p_actor or handoff.status not in ('NOT_RECEIVED','DELAYED','BLOCKED','DISPUTED') then
        raise exception 'No unresolved release for this farmer';
      end if;
      select * into incident from public.incidents where handoff_id=handoff.id and status<>'RESOLVED';
      if not found then raise exception 'No open incident'; end if;
      insert into public.incident_events(incident_id,actor_id,event) values(incident.id,p_actor,upper(prompt.action));
      insert into public.notifications(user_id,handoff_id,event,call_state)
        values(handoff.to_farmer,handoff.id,'RECHECK_RECEIPT','PENDING');
      event_name := 'FLOW_REPORTED';
    else raise exception 'Action not supported'; end if;
  end if;
  if handoff.id is not null then
    insert into public.handoff_confirmations(handoff_id,actor_id,report,language,call_id)
      values(handoff.id,p_actor,prompt.action,prompt.language,prompt.call_id);
    saved_result := to_jsonb(handoff);
  end if;
  insert into public.audit_logs(actor_id,entity_id,event)
    values(p_actor,coalesce(handoff.id,turn.id),event_name);
  update public.voice_prompts set confirmed_at=now(),result=saved_result where id=p_prompt;
  return saved_result;
end $$;

create function public.pb_resolve(p_actor uuid,p_incident uuid,p_resolution text) returns jsonb language plpgsql as $$
declare item public.incidents;
begin
  if not exists(
    select 1 from public.incidents i join public.water_handoffs h on h.id=i.handoff_id
      join public.irrigation_channels c on c.id=h.channel_id join public.irrigation_groups g on g.id=c.group_id
      join public.users u on u.id=p_actor
    where i.id=p_incident and u.suspended_at is null and u.verified_at is not null
      and (u.role='ADMIN' or (u.role='COORDINATOR' and g.coordinator_id=p_actor))
  ) then raise exception 'Incident access denied'; end if;
  update public.incidents set status='RESOLVED',resolved_at=now(),resolution=p_resolution
    where id=p_incident and status<>'RESOLVED' returning * into item;
  if not found then raise exception 'Incident is already resolved'; end if;
  insert into public.incident_events(incident_id,actor_id,event) values(item.id,p_actor,'COORDINATOR_RESOLVED');
  insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,item.id,'INCIDENT_RESOLVED');
  return to_jsonb(item);
end $$;

create function public.pb_escalate() returns integer language plpgsql as $$
declare item record; escalated integer := 0;
begin
  for item in
    select i.id, h.id as handoff_id, g.coordinator_id
    from public.incidents i join public.water_handoffs h on h.id=i.handoff_id
      join public.irrigation_channels c on c.id=h.channel_id join public.irrigation_groups g on g.id=c.group_id
    where i.status='OPEN' and i.escalation_at<=now()
    for update of h skip locked
  loop
    update public.incidents set status='ESCALATED' where id=item.id and status='OPEN';
    if found then
      update public.water_handoffs set status='DELAYED' where id=item.handoff_id and status='NOT_RECEIVED';
      insert into public.incident_events(incident_id,event) values(item.id,'COORDINATOR_ESCALATED');
      insert into public.notifications(user_id,handoff_id,event) values(item.coordinator_id,item.handoff_id,'INCIDENT_ESCALATED');
      insert into public.audit_logs(entity_id,event) values(item.id,'INCIDENT_ESCALATED');
      escalated := escalated + 1;
    end if;
  end loop;
  return escalated;
end $$;

create function public.pb_classify_incident(p_actor uuid,p_incident uuid,p_status text,p_evidence text)
returns boolean language plpgsql as $$
declare item record;
begin
  if p_status not in ('BLOCKED','DISPUTED') or length(trim(p_evidence)) not between 4 and 400 then
    raise exception 'Supply a valid classification and evidence';
  end if;
  select i.id,h.id as handoff_id into item
    from public.incidents i join public.water_handoffs h on h.id=i.handoff_id
      join public.irrigation_channels c on c.id=h.channel_id join public.irrigation_groups g on g.id=c.group_id
      join public.users u on u.id=p_actor
    where i.id=p_incident and i.status<>'RESOLVED' and h.received_at is null
      and u.verified_at is not null and u.suspended_at is null
      and (u.role='ADMIN' or (u.role='COORDINATOR' and g.coordinator_id=p_actor))
    for update of h;
  if not found then raise exception 'Incident is closed or unavailable'; end if;
  perform 1 from public.incidents where id=item.id and status<>'RESOLVED' for update;
  if not found then raise exception 'Incident is closed'; end if;
  update public.water_handoffs set status=p_status where id=item.handoff_id;
  insert into public.incident_events(incident_id,actor_id,event) values(item.id,p_actor,p_status || ': ' || trim(p_evidence));
  insert into public.audit_logs(actor_id,entity_id,event) values(p_actor,item.id,'INCIDENT_CLASSIFIED');
  return true;
end $$;

do $$
declare operation record;
begin
  for operation in select oid::regprocedure as signature from pg_proc
    where pronamespace='public'::regnamespace and proname like 'pb\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated',operation.signature);
    execute format('grant execute on function %s to service_role',operation.signature);
  end loop;
end $$;
