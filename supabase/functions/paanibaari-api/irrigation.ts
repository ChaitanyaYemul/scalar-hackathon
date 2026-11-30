import { type Actor, type Input, ApiError, audit, conflict, db, env, field, forbidden, hasRole, input, language, missing, query, requireValue, uuid } from "./core.ts";

const scheduleFields = "id,channel_id,farmer_id,starts_at,ends_at,status,started_at";
const handoffFields = "id,source_schedule_id,recipient_schedule_id,channel_id,from_farmer,to_farmer,status,released_at,received_at";
const unresolved = ["NOT_RECEIVED", "DELAYED", "BLOCKED", "DISPUTED"];
const escalationSeconds = () => {
  const seconds = Number(env("ESCALATION_SECONDS") || 1800);
  return Number.isInteger(seconds) && seconds >= 60 && seconds <= 86400 ? seconds : 1800;
};

async function managedGroups(actor: Actor) {
  hasRole(actor, "COORDINATOR", "ADMIN");
  let request = db.from("irrigation_groups").select("id,name,coordinator_id");
  if (actor.role === "COORDINATOR") request = request.eq("coordinator_id", actor.id);
  return await query(request.order("name"));
}

async function channelScope(actor: Actor) {
  if (actor.role === "FARMER") {
    const memberships = await query(db.from("channel_members").select("channel_id").eq("user_id", actor.id));
    return memberships.map((row) => row.channel_id as string);
  }
  const groups = (await managedGroups(actor)).map((row) => row.id);
  if (!groups.length) return [];
  const channels = await query(db.from("irrigation_channels").select("id").in("group_id", groups));
  return channels.map((row) => row.id as string);
}

async function canManageGroup(actor: Actor, id: string) {
  if (!(await managedGroups(actor)).some((row) => row.id === id)) forbidden();
}

async function canManageChannel(actor: Actor, id: string) {
  hasRole(actor, "COORDINATOR", "ADMIN");
  if (!(await channelScope(actor)).includes(id)) forbidden();
}

async function groupDetails(actor: Actor, id: string) {
  await canManageGroup(actor, id);
  const channels = await query(db.from("irrigation_channels").select("id,name").eq("group_id", id).order("name"));
  if (!channels.length) return { channels, members: [] };
  const memberships = await query(db.from("channel_members").select("channel_id,user_id").in("channel_id", channels.map((row) => row.id)));
  const ids = [...new Set(memberships.map((row) => row.user_id))];
  const names = ids.length ? await query(db.from("user_profiles").select("user_id,name").in("user_id", ids)) : [];
  return { channels, members: memberships.map((row) => ({ ...row, name: names.find((name) => name.user_id === row.user_id)?.name })) };
}

async function groupRoute(actor: Actor, method: string, path: string, request: Request) {
  hasRole(actor, "COORDINATOR", "ADMIN");
  if (path === "/groups") {
    if (method === "GET") return await managedGroups(actor);
    if (method === "POST") {
      const body = await input(request);
      const coordinator = actor.role === "ADMIN" ? uuid(body.coordinatorId) : actor.id;
      const active = await query(db.from("users").select("id").eq("id", coordinator).eq("role","COORDINATOR").is("suspended_at", null).not("verified_at","is",null).maybeSingle());
      requireValue(active, "Choose an active, verified coordinator.");
      const created = await query(db.from("irrigation_groups").insert({ name: field(body.name, 100, "group name"), coordinator_id: coordinator }).select().single());
      await audit(actor.id, created.id, "GROUP_CREATED");
      return created;
    }
  }
  const match = path.match(/^\/groups\/([^/]+)(?:\/(channels|members)(?:\/([^/]+))?)?$/);
  if (!match) missing();
  const id = uuid(match[1]);
  if (!match[2] && method === "GET") return await groupDetails(actor, id);
  await canManageGroup(actor, id);
  if (!match[2] && method === "PATCH") {
    hasRole(actor, "ADMIN");
    const coordinator = uuid((await input(request)).coordinatorId);
    const active = await query(db.from("users").select("id").eq("id", coordinator).eq("role","COORDINATOR").is("suspended_at", null).not("verified_at","is",null).maybeSingle());
    requireValue(active, "Choose an active, verified coordinator.");
    const row = await query(db.from("irrigation_groups").update({ coordinator_id: coordinator }).eq("id", id).select().single());
    await audit(actor.id, id, "GROUP_REASSIGNED");
    return row;
  }
  if (match[2] === "channels" && !match[3] && method === "POST") {
    const body = await input(request);
    const channel = await query(db.from("irrigation_channels").insert({ group_id: id, name: field(body.name, 100, "channel name") }).select().single());
    await audit(actor.id, channel.id, "CHANNEL_CREATED");
    return channel;
  }
  if (match[2] === "members" && (method === "POST" || method === "DELETE")) {
    const body = method === "POST" ? await input(request) : {};
    const channel = uuid(method === "POST" ? body.channelId : new URL(request.url).searchParams.get("channelId"));
    const channelRow = await query(db.from("irrigation_channels").select("id").eq("id", channel).eq("group_id", id).maybeSingle());
    if (!channelRow) forbidden();
    if (method === "DELETE" && match[3]) {
      await query(db.from("channel_members").delete().eq("channel_id", channel).eq("user_id", uuid(match[3])));
      await audit(actor.id, channel, "CHANNEL_MEMBER_REMOVED");
      return { removed: true };
    }
    if (method === "POST" && !match[3]) {
      let finder = db.from("users").select("id").eq("role", "FARMER").not("verified_at", "is", null).is("suspended_at", null);
      finder = body.userId ? finder.eq("id", uuid(body.userId)) : finder.eq("email", field(body.email, 254, "farmer email").toLowerCase());
      const member = await query(finder.maybeSingle());
      if (!member) missing();
      const record = await query(db.from("channel_members").insert({ channel_id: channel, user_id: member.id }).select().single());
      await audit(actor.id, channel, "CHANNEL_MEMBER_ADDED");
      return record;
    }
  }
  missing();
}

function dateField(value: unknown, label: string) {
  const text = field(value, 40, label);
  requireValue(/T.*(?:Z|[+-]\d\d:\d\d)$/.test(text) && Number.isFinite(Date.parse(text)), `Enter ${label} with a time zone.`);
  return new Date(text).toISOString();
}

async function scheduleList(actor: Actor, own = false) {
  const channels = await channelScope(actor);
  if (!channels.length) return [];
  let request = db.from("water_schedules").select(scheduleFields).in("channel_id", channels);
  if (actor.role === "FARMER" || own) request = request.eq("farmer_id", actor.id);
  const rows = await query(request.order("starts_at", { ascending: false }).limit(150));
  const ids = [...new Set(rows.map((row) => row.farmer_id))];
  const names = ids.length ? await query(db.from("user_profiles").select("user_id,name").in("user_id", ids)) : [];
  return rows.map((row) => ({ ...row, farmer_name: names.find((name) => name.user_id === row.farmer_id)?.name }));
}

async function scheduleRoute(actor: Actor, method: string, path: string, request: Request) {
  if (method === "GET" && path === "/schedules") return await scheduleList(actor);
  hasRole(actor, "COORDINATOR", "ADMIN");
  if (method === "POST" && path === "/schedules") {
    const body = await input(request);
    const channel = uuid(body.channelId);
    await canManageChannel(actor, channel);
    const starts = dateField(body.startsAt, "start time");
    const ends = dateField(body.endsAt, "end time");
    requireValue(starts < ends, "The end time must follow the start time.");
    const row = await query(db.from("water_schedules").insert({
      channel_id: channel, farmer_id: uuid(body.farmerId), starts_at: starts, ends_at: ends,
    }).select(scheduleFields).single());
    await audit(actor.id, row.id, "SCHEDULE_CREATED");
    return row;
  }
  const match = /^\/schedules\/([^/]+)$/.exec(path);
  if (!match || !["PATCH", "DELETE"].includes(method)) missing();
  const id = uuid(match[1]);
  const row = await query(db.from("water_schedules").select(scheduleFields).eq("id", id).maybeSingle());
  if (!row) missing();
  await canManageChannel(actor, row.channel_id);
  let changes;
  if (method === "DELETE") changes = { status: "CANCELLED" };
  else {
    const body = await input(request);
    const starts = body.startsAt ? dateField(body.startsAt, "start time") : row.starts_at;
    const ends = body.endsAt ? dateField(body.endsAt, "end time") : row.ends_at;
    requireValue(Date.parse(starts) < Date.parse(ends), "The end time must follow the start time.");
    changes = { starts_at: starts, ends_at: ends, farmer_id: body.farmerId ? uuid(body.farmerId) : row.farmer_id };
  }
  const result = await query(db.from("water_schedules").update(changes).eq("id", id).select(scheduleFields).single());
  await audit(actor.id, id, method === "DELETE" ? "SCHEDULE_CANCELLED" : "SCHEDULE_CHANGED");
  return result;
}

export async function handoffs(actor: Actor, id?: string) {
  let request = db.from("water_handoffs").select(handoffFields);
  if (actor.role === "FARMER") request = request.or(`from_farmer.eq.${actor.id},to_farmer.eq.${actor.id}`);
  else {
    const channels = await channelScope(actor);
    if (!channels.length) { if (id) missing(); return []; }
    request = request.in("channel_id", channels);
  }
  const items = id ? await query(request.eq("id", id)) : await query(request.order("released_at", { ascending: false }).limit(100));
  if (id && !items.length) missing();
  const ids = [...new Set(items.flatMap((row) => [row.from_farmer, row.to_farmer]))];
  const names = ids.length ? await query(db.from("user_profiles").select("user_id,name").in("user_id", ids)) : [];
  return items.map((item) => ({
    ...item,
    from_name: names.find((person) => person.user_id === item.from_farmer)?.name,
    to_name: names.find((person) => person.user_id === item.to_farmer)?.name,
  }));
}

export async function dashboard(actor: Actor) {
  hasRole(actor, "FARMER");
  const [schedules, history, notifications] = await Promise.all([
    scheduleList(actor, true), handoffs(actor),
    query(db.from("notifications").select("id,handoff_id,event,read_at,created_at").eq("user_id", actor.id)
      .order("created_at", { ascending: false }).limit(30)),
  ]);
  const now = Date.now();
  const upcoming = schedules.filter((row) => row.status === "SCHEDULED" && Date.parse(row.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const active = schedules.find((row) => row.status === "TURN_STARTED");
  const current = active ?? upcoming[0] ?? null;
  return { schedules, history, notifications, current, upcoming: upcoming[0] ?? null };
}

export async function incidents(actor: Actor, id?: string) {
  hasRole(actor, "COORDINATOR", "ADMIN");
  const channels = await channelScope(actor);
  if (!channels.length) { if (id) missing(); return []; }
  let request = db.from("incidents")
    .select("id,handoff_id,status,escalation_at,resolved_at,resolution,created_at,water_handoffs!inner(channel_id,from_farmer,to_farmer,released_at,received_at,status)")
    .in("water_handoffs.channel_id", channels);
  if (id) request = request.eq("id", id);
  const rows = await query(request.order("created_at", { ascending: false }).limit(100));
  if (id && !rows.length) missing();
  const events = rows.length ? await query(db.from("incident_events").select("id,incident_id,actor_id,event,created_at")
    .in("incident_id", rows.map((row) => row.id)).order("created_at")) : [];
  return rows.map((row) => ({ ...row, events: events.filter((event) => event.incident_id === row.id) }));
}

export type Action = "start" | "release" | "received" | "not_received" | "flowing" | "stopped";
export async function createPrompt(actor: Actor, action: Action, targetId: string, locale: "mr" | "hi" | "en", callId?: string) {
  hasRole(actor, "FARMER");
  let successorId: string | null = null;
  let recipientName: string | null = null;
  if (action === "start" || action === "release") {
    const turn = await query(db.from("water_schedules").select(scheduleFields).eq("id", targetId).eq("farmer_id", actor.id).maybeSingle());
    if (!turn) missing();
    if (turn.status !== (action === "start" ? "SCHEDULED" : "TURN_STARTED")) conflict("This turn is unavailable for that action.");
    if (action === "release") {
      const next = await query(db.from("water_schedules").select("id,farmer_id,status").eq("channel_id", turn.channel_id)
        .gte("starts_at", turn.ends_at).neq("status", "CANCELLED").order("starts_at").limit(1).maybeSingle());
      if (!next || next.farmer_id === actor.id || next.status !== "SCHEDULED") conflict("There is no eligible next farmer.");
      successorId = next.id;
      recipientName = (await query(db.from("user_profiles").select("name").eq("user_id", next.farmer_id).single())).name;
    }
  } else {
    const [row] = await handoffs(actor, targetId);
    const isFlow = action === "flowing" || action === "stopped";
    if (isFlow ? row.from_farmer !== actor.id || !unresolved.includes(row.status) : row.to_farmer !== actor.id || row.received_at) forbidden();
  }
  const row = await query(db.from("voice_prompts").insert({
    actor_id: actor.id, action, target_id: targetId, channel_id: successorId,
    language: locale, call_id: callId ?? null,
  }).select("id").single());
  return { promptId: row.id, recipientName };
}

export async function confirmPrompt(actor: Actor, promptId: string, action?: Action, target?: string, callId?: string) {
  hasRole(actor, "FARMER");
  if (action || target || callId) {
    const prompt = await query(db.from("voice_prompts").select("action,target_id,call_id").eq("id", promptId).eq("actor_id", actor.id).maybeSingle());
    if (!prompt || (action && prompt.action !== action) || (target && prompt.target_id !== target) ||
        (callId && prompt.call_id !== callId)) forbidden();
  }
  return await query(db.rpc("pb_confirm", { p_actor: actor.id, p_prompt: promptId, p_escalation_seconds: escalationSeconds() }));
}

export async function irrigation(actor: Actor, method: string, path: string, request: Request) {
  if (path.startsWith("/groups")) return await groupRoute(actor, method, path, request);
  if (path.startsWith("/schedules")) return await scheduleRoute(actor, method, path, request);
  if (method === "GET" && path.startsWith("/farmer/")) {
    const data = await dashboard(actor);
    switch (path) {
      case "/farmer/dashboard": return data;
      case "/farmer/schedule": return data.schedules;
      case "/farmer/current-status": return { current: data.current, handoff: data.history[0] ?? null };
      case "/farmer/history": return data.history;
    }
  }
  const handoffMatch = path.match(/^\/handoffs(?:\/([^/]+))?(?:\/(confirm|report-delay))?$/);
  if (handoffMatch && method === "GET" && !handoffMatch[2]) {
    const id = handoffMatch[1] ? uuid(handoffMatch[1]) : undefined;
    const rows = await handoffs(actor, id);
    if (!id) return rows;
    const confirmations = await query(db.from("handoff_confirmations").select("id,actor_id,report,language,created_at")
      .eq("handoff_id", id).order("created_at"));
    return { ...rows[0], confirmations };
  }
  const actionPaths: Record<string, Action> = {
    "/farmer/start-turn": "start", "/farmer/release-water": "release",
    "/farmer/report-not-received": "not_received", "/farmer/confirm-received": "received", "/handoffs": "release",
  };
  const action = actionPaths[path] ?? (handoffMatch?.[2] === "confirm" ? "received" : handoffMatch?.[2] === "report-delay" ? "not_received" : undefined);
  if (method === "POST" && action) {
    const body = await input(request, 3000);
    const id = uuid(handoffMatch?.[1] ?? body.targetId);
    return body.promptId ? await confirmPrompt(actor, uuid(body.promptId), action, id) :
      await createPrompt(actor, action, id, language(body.language));
  }
  const incidentMatch = path.match(/^\/incidents(?:\/([^/]+))?(?:\/(resolve|classify))?$/);
  if (incidentMatch) {
    const id = incidentMatch[1] ? uuid(incidentMatch[1]) : undefined;
    if (method === "GET" && !incidentMatch[2]) {
      const rows = await incidents(actor, id);
      return id ? rows[0] : rows;
    }
    if (method === "POST" && id && incidentMatch[2]) {
      await incidents(actor, id);
      const body = await input(request, 4000);
      if (incidentMatch[2] === "classify") {
        requireValue(body.status === "BLOCKED" || body.status === "DISPUTED", "Select blocked or disputed.");
        return await query(db.rpc("pb_classify_incident", {
          p_actor: actor.id, p_incident: id, p_status: body.status, p_evidence: field(body.evidence, 400, "evidence", 4),
        }));
      }
      return await query(db.rpc("pb_resolve", { p_actor: actor.id, p_incident: id, p_resolution: field(body.resolution, 400, "resolution", 4) }));
    }
  }
  throw new ApiError(404, "NOT_FOUND", "This API route does not exist.");
}

export async function admin(actor: Actor, method: string, path: string, request: Request) {
  hasRole(actor, "ADMIN");
  if (path === "/admin/stats" && method === "GET") {
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const requests = {
      farmers: db.from("users").select("id", { count: "exact", head: true }).eq("role", "FARMER"),
      activeFarmers: db.from("users").select("id", { count: "exact", head: true }).eq("role", "FARMER").is("suspended_at", null).not("verified_at", "is", null),
      verified: db.from("users").select("id", { count: "exact", head: true }).not("verified_at", "is", null),
      suspended: db.from("users").select("id", { count: "exact", head: true }).not("suspended_at", "is", null),
      coordinators: db.from("users").select("id", { count: "exact", head: true }).eq("role", "COORDINATOR"),
      groups: db.from("irrigation_groups").select("id", { count: "exact", head: true }),
      channels: db.from("irrigation_channels").select("id", { count: "exact", head: true }),
      turnsToday: db.from("water_schedules").select("id", { count: "exact", head: true }).gte("starts_at", today.toISOString()).lt("starts_at", new Date(+today + 86400000).toISOString()),
      handoffsToday: db.from("water_handoffs").select("id", { count: "exact", head: true }).gte("released_at", today.toISOString()),
      pending: db.from("water_handoffs").select("id", { count: "exact", head: true }).eq("status", "HANDOVER_PENDING"),
      delayed: db.from("water_handoffs").select("id", { count: "exact", head: true }).in("status", unresolved),
      openIncidents: db.from("incidents").select("id", { count: "exact", head: true }).neq("status", "RESOLVED"),
    };
    return Object.fromEntries(await Promise.all(Object.entries(requests).map(async ([key, operation]) => {
      const { count, error } = await operation;
      if (error) throw new Error("Statistics query failed");
      return [key, count ?? 0];
    })));
  }
  if (path === "/admin/users" && method === "GET") {
    const { searchParams } = new URL(request.url);
    const role = searchParams.get("role");
    const verified = searchParams.get("verified");
    const status = searchParams.get("status");
    const search = (searchParams.get("q") ?? "").trim();
    const page = Number(searchParams.get("page") ?? 0);
    requireValue(Number.isInteger(page) && page >= 0 && page <= 10000, "Invalid page.");
    requireValue(search.length <= 100 && !/[%_,()\\]/.test(search), "Use plain name, phone or email text to search.");
    let users = db.from("users").select("id,email,role,verified_at,suspended_at,user_profiles!inner(name,phone,phone_verified_at)");
    if (role && ["ADMIN", "COORDINATOR", "FARMER"].includes(role)) users = users.eq("role", role);
    if (verified === "yes") users = users.not("verified_at", "is", null);
    if (verified === "no") users = users.is("verified_at", null);
    if (status === "active") users = users.is("suspended_at", null);
    if (status === "suspended") users = users.not("suspended_at", "is", null);
    if (search) {
      const people = await query(db.from("user_profiles").select("user_id").or(`name.ilike.*${search}*,phone.ilike.*${search}*`).limit(200));
      const ids = people.map((row) => row.user_id);
      users = ids.length ? users.or(`email.ilike.*${search}*,id.in.(${ids.join(",")})`) : users.ilike("email", `%${search}%`);
    }
    return await query(users.order("created_at", { ascending: false }).range(page * 50, page * 50 + 49));
  }
  if (path === "/admin/audit-logs" && method === "GET") return await query(db.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(100));
  const verify = path.match(/^\/admin\/users\/([^/]+)\/verify-phone$/);
  if (method === "POST" && verify) {
    const phone = field((await input(request, 3000)).phone, 16, "phone");
    if (!await query(db.rpc("pb_verify_phone", { p_actor: actor.id, p_user: uuid(verify[1]), p_phone: phone }))) {
      conflict("The account phone has changed. Verify the new number.");
    }
    return { verified: true };
  }
  const match = path.match(/^\/admin\/users\/([^/]+)\/(role|status)$/);
  if (method === "PATCH" && match) {
    const body: Input = await input(request, 3000);
    if (match[2] === "role") requireValue(["ADMIN", "COORDINATOR", "FARMER"].includes(String(body.role)), "Select a valid role.");
    else requireValue(typeof body.suspended === "boolean", "Select active or suspended.");
    await query(db.rpc("pb_manage_user", {
      p_actor: actor.id, p_user: uuid(match[1]), p_role: match[2] === "role" ? body.role : null,
      p_suspend: match[2] === "status" ? body.suspended : null,
    }));
    return { updated: true };
  }
  missing();
}
