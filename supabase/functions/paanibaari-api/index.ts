import { accountAction, authenticateRequest, editProfile, profile } from "./auth.ts";
import { appVoice, phoneWebhook, processVoiceQueue, sameSecret } from "./voice.ts";
import { admin, irrigation } from "./irrigation.ts";
import { ApiError, db, env, forbidden, missing, query, rate } from "./core.ts";

const publicAccountRoutes = new Set(["/auth/signup","/auth/login","/auth/verify-email","/auth/resend-code","/auth/forgot-password","/auth/reset-password"]);
const origins = env("ALLOWED_ORIGINS").split(",").map((origin) => origin.trim()).filter(Boolean);
const base = "/paanibaari-api";

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff", "Vary": "Origin",
  });
  const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  try {
    if (origin && !origins.includes(origin)) forbidden();
    if (origin) headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const incomingPath = new URL(request.url).pathname.replace(/\/$/, "");
    const offset = incomingPath.indexOf(base + "/");
    const path = offset < 0 ? incomingPath : incomingPath.slice(offset + base.length);
    const { method } = request;
    if (path.startsWith("/voice/twilio/")) return await phoneWebhook(path, request);
    let data: unknown;
    if (method === "GET" && path === "/health") data = { status: "ok" };
    else if (method === "POST" && path === "/internal/tick") {
      const secret = env("SCHEDULER_SECRET");
      if (secret.length < 32 || !sameSecret(request.headers.get("x-scheduler-secret") ?? "", secret)) forbidden();
      data = await processVoiceQueue();
    } else if (method === "POST" && publicAccountRoutes.has(path)) {
      const ip = request.headers.get("x-real-ip");
      if (ip) await rate(`public:${ip}`, 30, 60);
      data = await accountAction(path, request);
    } else {
      const actor = await authenticateRequest(request);
      await rate(`actor:${actor.id}`, 180, 60);
      if (method === "POST" && path === "/auth/logout") {
        await query(db.from("sessions").update({ revoked_at: new Date().toISOString() }).eq("id", actor.session));
        data = { revoked: true };
      } else if (method === "GET" && ["/auth/me","/profile"].includes(path)) data = await profile(actor);
      else if ((method === "PATCH" && path === "/profile") || (method === "POST" && path === "/profile/photo")) data = await editProfile(actor, path, request);
      else if (method === "POST" && path === "/voice") data = await appVoice(actor, request);
      else if (path.startsWith("/admin/")) data = await admin(actor, method, path, request);
      else if (/^\/(groups|farmer|schedules|handoffs|incidents)(\/|$)/.test(path)) data = await irrigation(actor, method, path, request);
      else missing();
    }
    return response({ success: true, data });
  } catch (error) {
    if (error instanceof ApiError) return response({ success: false, error: { code: error.code, message: error.message } }, error.status);
    console.error("PaaniBaari request failed");
    return response({ success: false, error: { code: "INTERNAL_ERROR", message: "PaaniBaari could not complete the request. Try again shortly." } }, 500);
  }
});
