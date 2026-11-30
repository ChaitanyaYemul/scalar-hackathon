import { type Actor, ApiError, db, env, forbidden, hasRole, input, language, query, rate, requestText, requireValue, uuid } from "./core.ts";
import { type Action, confirmPrompt, createPrompt, dashboard } from "./irrigation.ts";
import { type Intent, type Locale, identify, prompts, stateLabel } from "./voice-intent.ts";

const actionNames = new Set<Intent>(["start","release","received","not_received","flowing","stopped"]);
const locales = { mr: "mr-IN", hi: "hi-IN", en: "en-IN" };
const encoder = new TextEncoder();
export function sameSecret(left: string, right: string) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  return diff === 0;
}

async function conversation(actor: Actor, locale: Locale, intent: Intent, target?: string, callId?: string, promptId?: string) {
  const words = prompts[locale];
  if (promptId && intent === "yes") {
    await confirmPrompt(actor, promptId, undefined, target, callId);
    return { message: words.saved, saved: true };
  }
  if (intent === "no") {
    if (promptId) {
      await query(db.from("voice_prompts").update({ expires_at: new Date().toISOString() })
        .eq("id", promptId).eq("actor_id", actor.id).is("confirmed_at", null));
    }
    return { message: words.cancelled };
  }
  const data = await dashboard(actor);
  if (intent === "status" || intent === "history") {
    const time = data.upcoming?.starts_at ?? data.current?.starts_at;
    const turn = intent === "status" && time ? words.status.replace("{time}", new Intl.DateTimeFormat(locales[locale], {
      dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
    }).format(new Date(time))) : "";
    const last = data.history[0] ? words.latest.replace("{state}", stateLabel(data.history[0].status, locale)) : "";
    const empty = intent === "status"
      ? { en: "You have no scheduled water turn yet.", hi: "अभी आपकी सिंचाई की कोई बारी तय नहीं है।", mr: "तुमची सिंचन पाळी अजून ठरलेली नाही." }
      : { en: "You have no recorded handovers yet.", hi: "अभी आपके पानी हस्तांतरण का कोई रिकॉर्ड नहीं है।", mr: "तुमच्या पाणी हस्तांतरणाची अजून नोंद नाही." };
    return { message: [turn, last].filter(Boolean).join(" ") || empty[locale], promptId };
  }
  if (!actionNames.has(intent)) return { message: words.unclear, promptId };
  if (promptId) {
    await query(db.from("voice_prompts").update({ expires_at: new Date().toISOString() })
      .eq("id", promptId).eq("actor_id", actor.id).is("confirmed_at", null));
  }
  const action = intent as Action;
  const turn = action === "start" || action === "release";
  const fromFarmer = action === "flowing" || action === "stopped";
  const options = turn ? data.schedules.filter((item) => action === "release" ? item.status === "TURN_STARTED" :
    item.status === "SCHEDULED" && Date.parse(item.starts_at) <= Date.now() && Date.parse(item.ends_at) > Date.now())
    : data.history.filter((item) => !item.received_at && (fromFarmer ? item.from_farmer === actor.id && item.status !== "HANDOVER_PENDING" : item.to_farmer === actor.id));
  if (!target && options.length > 1) {
    const messages = { en: "Choose the turn or handover in the app before speaking.", hi: "बोलने से पहले ऐप में बारी या हस्तांतरण चुनें।", mr: "बोलण्यापूर्वी ॲपमध्ये पाळी किंवा हस्तांतरण निवडा." };
    return { message: messages[locale] };
  }
  const id = target ?? options[0]?.id;
  if (!id || !options.some((item) => item.id === id)) return { message: words.noTarget };
  const pending = await createPrompt(actor, action, id, locale, callId);
  return { message: words[action].replace("{name}", () => pending.recipientName ?? ""), promptId: pending.promptId };
}

export async function appVoice(actor: Actor, request: Request) {
  hasRole(actor, "FARMER");
  const body = await input(request, 3000);
  const locale = language(body.language);
  const promptId = body.promptId ? uuid(body.promptId) : undefined;
  const target = body.targetId ? uuid(body.targetId) : undefined;
  const transcript = body.transcript;
  requireValue(typeof transcript === "string" && transcript.trim().length > 0 && transcript.length <= 400, "Speak or type a short command.");
  return await conversation(actor, locale, identify(transcript), target, undefined, promptId);
}

const escape = (value: string) => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&apos;");
const category = (notification?: string) => notification === "REQUEST_FLOW_REPORT" ? "flow" :
  ["HANDOVER_PENDING", "RECHECK_RECEIPT"].includes(notification ?? "") ? "incoming" : "call";

interface VoiceProvider {
  startCall(phone: string, callId: string): Promise<string>;
  verify(request: Request, parameters: URLSearchParams): Promise<boolean>;
  collect(message: string, locale: Locale, callId: string, promptId?: string): Response;
  hangup(message: string, locale: Locale): Response;
}

class TwilioProvider implements VoiceProvider {
  private url(path: string) { return `${env("VOICE_WEBHOOK_BASE").replace(/\/$/, "")}/voice/twilio/${path}`; }
  private xml(content: string) { return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${content}</Response>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" },
  }); }
  private say(message: string, locale: Locale) {
    const voice = { en: "Polly.Aditi", hi: "Polly.Aditi", mr: env("TWILIO_MARATHI_VOICE") || "" }[locale];
    return voice
      ? `<Say language="${locales[locale]}" voice="${escape(voice)}">${escape(message)}</Say>`
      : `<Say language="hi-IN" voice="Polly.Aditi">${escape(message)}</Say>`;
  }
  async startCall(phone: string, callId: string) {
    const account = env("TWILIO_ACCOUNT_SID");
    const auth = env("TWILIO_AUTH_TOKEN");
    const reply = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(account)}/Calls.json`, {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { authorization: `Basic ${btoa(`${account}:${auth}`)}` },
      body: new URLSearchParams({ To: phone, From: env("TWILIO_FROM_NUMBER"), Url: this.url(`call?cid=${callId}`), Timeout: "30" }),
    });
    if (!reply.ok) { await reply.body?.cancel(); throw new ApiError(502, "CALL_REJECTED", "The telephone provider rejected the call."); }
    const body = await reply.json();
    if (!/^CA[0-9a-f]{32}$/i.test(body.sid)) throw new Error("Telephone provider response missing call ID");
    return body.sid as string;
  }
  async verify(request: Request, parameters: URLSearchParams) {
    const signature = request.headers.get("x-twilio-signature");
    if (!signature) return false;
    const url = new URL(request.url);
    const path = url.pathname.split("/voice/twilio/")[1];
    const names = [...new Set(parameters.keys())].sort();
    const form = names.map((name) => parameters.getAll(name).sort().map((value) => name + value).join("")).join("");
    const key = await crypto.subtle.importKey("raw", encoder.encode(env("TWILIO_AUTH_TOKEN")), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(this.url(path) + url.search + form));
    return sameSecret(signature, btoa(String.fromCharCode(...new Uint8Array(digest))));
  }
  collect(message: string, locale: Locale, callId: string, promptId?: string) {
    const action = escape(this.url(`answer?cid=${callId}${promptId ? "&prompt=" + promptId : ""}`));
    return this.xml(`<Gather input="dtmf speech" numDigits="1" timeout="6" speechTimeout="auto" language="${locales[locale]}" action="${action}">${this.say(message, locale)}</Gather><Hangup/>`);
  }
  hangup(message: string, locale: Locale) { return this.xml(this.say(message, locale) + "<Hangup/>"); }
}

function provider(): VoiceProvider | null {
  return env("VOICE_PROVIDER") === "twilio" && ["TWILIO_ACCOUNT_SID","TWILIO_AUTH_TOKEN","TWILIO_FROM_NUMBER","VOICE_WEBHOOK_BASE"].every(env)
    ? new TwilioProvider() : null;
}

async function dial(service: VoiceProvider, userId: string, phone: string, notificationId?: string) {
  const call = await query(db.from("voice_calls").insert({ user_id: userId, phone, notification_id: notificationId ?? null }).select("id").single());
  try {
    const sid = await service.startCall(phone, call.id);
    await query(db.from("voice_calls").update({ provider_call_id: sid }).eq("id", call.id));
  } catch (error) {
    if (error instanceof ApiError && error.code === "CALL_REJECTED") {
      await query(db.from("voice_calls").delete().eq("id", call.id).is("provider_call_id", null));
      if (notificationId) await query(db.from("notifications").update({ call_state: "PENDING", call_claimed_at: null }).eq("id", notificationId));
    }
    throw error;
  }
}

export async function processVoiceQueue() {
  const escalated = await query(db.rpc("pb_escalate"));
  const service = provider();
  if (!service) return { escalated, calls: 0, phoneConfigured: false };
  const pending = await query(db.from("notifications").select("id,user_id,handoff_id").eq("call_state", "PENDING").order("created_at").limit(3));
  let sent = 0;
  for (const item of pending) {
    const handoff = await query(db.from("water_handoffs").select("received_at").eq("id", item.handoff_id).maybeSingle());
    const person = handoff && !handoff.received_at ? await query(db.from("user_profiles").select("phone,users!inner(verified_at,suspended_at,role)").eq("user_id", item.user_id)
      .not("phone_verified_at", "is", null).eq("users.role","FARMER").not("users.verified_at", "is", null).is("users.suspended_at", null).maybeSingle()) : null;
    const claimed = await query(db.from("notifications").update({ call_state: person ? "SENDING" : "NOT_REQUESTED", call_claimed_at: new Date().toISOString() })
      .eq("id", item.id).eq("call_state", "PENDING").select("id").maybeSingle());
    if (!claimed || !person) continue;
    try {
      await dial(service, item.user_id, person.phone, item.id);
      await query(db.from("notifications").update({ call_state: "SENT" }).eq("id", item.id));
      sent++;
    } catch {
      console.warn("A queued phone call could not be completed");
    }
  }
  return { escalated, calls: sent, phoneConfigured: true };
}

export async function phoneWebhook(path: string, request: Request) {
  const service = provider();
  if (!service || request.method !== "POST") forbidden();
  const body = await requestText(request, 16000);
  const parameters = new URLSearchParams(body);
  if (!await service.verify(request, parameters)) forbidden();
  if (path === "/voice/twilio/inbound") {
    const phone = parameters.get("From") ?? "";
    if (/^\+[1-9]\d{7,14}$/.test(phone)) {
      try {
        await rate(`callback:${phone}`, 2, 900);
        const person = await query(db.from("user_profiles").select("user_id,phone,users!inner(verified_at,suspended_at,role)")
          .eq("phone", phone).not("phone_verified_at", "is", null).eq("users.role","FARMER").not("users.verified_at", "is", null).is("users.suspended_at", null).maybeSingle());
        if (person) await dial(service, person.user_id, person.phone);
      } catch { console.warn("An inbound callback could not be scheduled"); }
    }
    return service.hangup(prompts.en.callback, "en");
  }
  if (!["/voice/twilio/call", "/voice/twilio/answer"].includes(path)) forbidden();
  const { searchParams } = new URL(request.url);
  const cid = uuid(searchParams.get("cid"));
  const providerId = parameters.get("CallSid") ?? "";
  if (!/^CA[0-9a-f]{32}$/i.test(providerId)) forbidden();
  const call = await query(db.from("voice_calls").select("id,user_id,phone,notification_id").eq("id", cid)
    .eq("provider_call_id", providerId).gt("created_at", new Date(Date.now() - 900000).toISOString()).maybeSingle());
  if (!call) forbidden();
  const account = await query(db.from("users").select("id,role,user_profiles!inner(language)").eq("id", call.user_id)
    .eq("user_profiles.phone", call.phone).not("user_profiles.phone_verified_at", "is", null)
    .is("suspended_at", null).not("verified_at", "is", null).maybeSingle());
  if (account?.role !== "FARMER") forbidden();
  const actor: Actor = { id: call.user_id, role: "FARMER", session: call.id };
  const preferred = language((account.user_profiles as unknown as { language: Locale }).language);
  const locale = preferred === "mr" && !env("TWILIO_MARATHI_VOICE") ? "hi" : preferred;
  const notification = call.notification_id ? await query(db.from("notifications").select("event,handoff_id").eq("id", call.notification_id).single()) : null;
  const kind = category(notification?.event);
  const words = prompts[locale];
  if (path.endsWith("/call")) return service.collect(words[kind], locale, call.id);
  const promptId = searchParams.has("prompt") ? uuid(searchParams.get("prompt")) : undefined;
  const digits = parameters.get("Digits");
  const speech = parameters.get("SpeechResult") ?? "";
  let intent = identify(speech);
  if (digits) {
    const menu: Record<string, Intent> = {
      "1": "status", "2": "history", "3": "start", "4": "release", "5": "received", "6": "not_received",
    };
    const confirm: Record<string, Intent> = { "1": "yes", "2": "no" };
    intent = (!promptId && kind === "call" ? menu : confirm)[digits] ?? "unknown";
  }
  if (!promptId && ["yes","no"].includes(intent)) {
    if (kind === "incoming") intent = intent === "yes" ? "received" : "not_received";
    if (kind === "flow") intent = intent === "yes" ? "flowing" : "stopped";
  }
  try {
    const response = await conversation(actor, locale, intent, notification?.handoff_id ?? undefined, call.id, promptId);
    if (response.promptId && !response.saved) return service.collect(response.message + " " + words.confirm, locale, call.id, response.promptId);
    return service.hangup(response.message, locale);
  } catch (error) {
    if (error instanceof ApiError) return service.hangup(words.noTarget, locale);
    throw error;
  }
}
