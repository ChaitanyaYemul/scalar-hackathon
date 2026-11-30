begin;
do $$
declare
  farmer_a uuid := gen_random_uuid();
  farmer_b uuid := gen_random_uuid();
  coordinator uuid := gen_random_uuid();
  group_id uuid;
  channel_id uuid;
  first_turn uuid;
  second_turn uuid;
  prompt_id uuid;
  pending_id uuid;
  dispute_id uuid;
  record jsonb;
begin
  insert into public.users(id,email,password_hash,role,verified_at) values
    (farmer_a,'a@workflow.invalid','fixture','FARMER',now()),
    (farmer_b,'b@workflow.invalid','fixture','FARMER',now()),
    (coordinator,'coordinator@workflow.invalid','fixture','COORDINATOR',now());
  insert into public.irrigation_groups(name,coordinator_id) values('Test group',coordinator) returning id into group_id;
  insert into public.irrigation_channels(group_id,name) values(group_id,'Test channel') returning id into channel_id;
  insert into public.channel_members(channel_id,user_id) values(channel_id,farmer_a),(channel_id,farmer_b);
  insert into public.water_schedules(channel_id,farmer_id,starts_at,ends_at)
    values(channel_id,farmer_a,now()-interval '15 minutes',now()+interval '15 minutes') returning id into first_turn;
  insert into public.water_schedules(channel_id,farmer_id,starts_at,ends_at)
    values(channel_id,farmer_b,now()+interval '15 minutes',now()+interval '30 minutes') returning id into second_turn;
  begin
    insert into public.water_schedules(channel_id,farmer_id,starts_at,ends_at)
      values(channel_id,farmer_b,now(),now()+interval '10 minutes');
    raise exception 'overlap unexpectedly accepted';
  exception when exclusion_violation then null;
  end;
  insert into public.voice_prompts(actor_id, action, target_id) values(farmer_a,'start',first_turn) returning id into prompt_id;
  record := public.pb_confirm(farmer_a,prompt_id,60);
  assert record->>'status' = 'TURN_STARTED', 'turn must start after confirmation';
  insert into public.voice_prompts(actor_id,action,target_id,channel_id)
    values(farmer_a,'release',first_turn,second_turn) returning id into prompt_id;
  record := public.pb_confirm(farmer_a,prompt_id,60);
  pending_id := (record->>'id')::uuid;
  assert record->>'status' = 'HANDOVER_PENDING' and record->>'received_at' is null, 'release does not set receipt';
  assert public.pb_confirm(farmer_a,prompt_id,60)=record, 'replay must return original result';
  assert (select count(*) from public.water_handoffs where id=pending_id)=1, 'duplicate handoff';
  insert into public.voice_prompts(actor_id,action,target_id)
    values(farmer_a,'received',pending_id) returning id into prompt_id;
  begin
    perform public.pb_confirm(farmer_a,prompt_id,60);
    raise exception 'unexpected success' using errcode='22000';
  exception when raise_exception then null;
  end;
  insert into public.voice_prompts(actor_id,action,target_id,expires_at)
    values(farmer_b,'received',pending_id,now()-interval '1 minute') returning id into prompt_id;
  begin
    perform public.pb_confirm(farmer_b,prompt_id,60);
    raise exception 'stale prompt accepted' using errcode='22000';
  exception when raise_exception then null;
  end;
  insert into public.voice_prompts(actor_id,action,target_id) values(farmer_b,'not_received',pending_id) returning id into prompt_id;
  record := public.pb_confirm(farmer_b,prompt_id,60);
  assert record->>'status' = 'NOT_RECEIVED' and record->>'received_at' is null, 'negative receipt must not become a success';
  select id into dispute_id from public.incidents where handoff_id=pending_id;
  assert dispute_id is not null, 'failed delivery must create an incident';
  update public.incidents set escalation_at=now()-interval '1 minute' where id=dispute_id;
  perform public.pb_escalate();
  assert (select status from public.incidents where id=dispute_id)='ESCALATED', 'failed escalation';
  assert exists(select 1 from public.notifications where user_id=coordinator and handoff_id=pending_id), 'coordinator notification missing';
  perform public.pb_classify_incident(coordinator,dispute_id,'BLOCKED','Blockage reported by both farmers');
  assert (select status from public.water_handoffs where id=pending_id)='BLOCKED', 'coordinator report missing';
  assert (select received_at from public.water_handoffs where id=pending_id) is null, 'classification cannot confirm receipt';
  perform public.pb_resolve(coordinator,dispute_id,'Coordinator acknowledged the delay');
  assert (select received_at from public.water_handoffs where id=pending_id) is null, 'incident resolution cannot confirm delivery';
  insert into public.voice_prompts(actor_id,action,target_id) values(farmer_b,'received',pending_id) returning id into prompt_id;
  record := public.pb_confirm(farmer_b,prompt_id,60);
  assert record->>'status' = 'RECEIVED_CONFIRMED' and record->>'received_at' is not null, 'recipient confirmation missing';
  assert public.pb_issue_otp(farmer_a,'reset','example-digest') is not null, 'issue OTP';
  assert public.pb_issue_otp(farmer_a,'reset','duplicate') is null, 'OTP cooldown';
  assert not public.pb_use_otp(farmer_a,'reset','wrong','new-test-hash'), 'wrong OTP';
  update public.otp_codes set expires_at=now()-interval '1 minute' where user_id=farmer_a;
  assert not public.pb_use_otp(farmer_a,'reset','example-digest','new-test-hash'), 'expired OTP';
  update public.otp_codes set created_at=now()-interval '2 minutes' where user_id=farmer_a;
  insert into public.sessions(user_id) values(farmer_a);
  assert public.pb_issue_otp(farmer_a,'reset','new-digest') is not null, 'OTP reissue';
  assert public.pb_use_otp(farmer_a,'reset','new-digest','new-test-hash'), 'password reset';
  assert (select password_hash from public.users where id=farmer_a)='new-test-hash', 'password hash must update';
  assert (select revoked_at from public.sessions where user_id=farmer_a) is not null, 'password reset must revoke sessions';
  assert not public.pb_use_otp(farmer_a,'reset','new-digest','another-test-hash'), 'OTP must be one-time';
  assert not has_table_privilege('anon', 'public.users', 'SELECT'), 'public access to passwords';
  assert not has_function_privilege('authenticated', 'public.pb_confirm(uuid,uuid,integer)', 'EXECUTE'), 'public workflow RPC';
end $$;
rollback;
