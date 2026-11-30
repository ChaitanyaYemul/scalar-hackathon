import bcrypt from "npm:bcryptjs@3.0.2";
import { SignJWT, jwtVerify } from "npm:jose@5.9.6";
import { type Actor, type Input, ApiError, audit, db, env, field, input, language, query, rate, requireValue, unavailable } from "./core.ts";

const encoder = new TextEncoder();
function secret() {
  const value = encoder.encode(env("JWT_SECRET"));
  if (value.length < 32) unavailable("Account access is temporarily unavailable.");
  return value;
}
const emailAddress = (value: unknown) => {
  const email = field(value, 254, "email address").toLowerCase();
  requireValue(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid email address.");
  return email;
};
const password = (value: unknown, minimum = 12) => {
  requireValue(typeof value === "string" && value.length >= minimum && encoder.encode(value).length <= 72,
    minimum === 1 ? "Enter your password." : "Use at least 12 characters and at most 72 UTF-8 bytes for your password.");
  return value;
};
const invalidLogin = () => new ApiError(401, "INVALID_LOGIN", "The email or password is incorrect.");
const invalidOtp = () => new ApiError(400, "INVALID_CODE", "This code is incorrect, expired, or already used.");

function profileFields(body: Input) {
  const name = field(body.name, 100, "name");
  const phone = field(body.phone, 16, "phone number");
  requireValue(/^\+[1-9]\d{7,14}$/.test(phone), "Enter your phone with its country code, such as +91.");
  const age = body.age;
  requireValue(typeof age === "number" && Number.isInteger(age) && age >= 18 && age <= 120, "Enter an age from 18 to 120.");
  return { name, phone, age, language: language(body.language) };
}

function profilePhoto(value: unknown) {
  const photo = field(value, 900000, "profile photo", 30);
  requireValue(/^data:image\/jpeg;base64,\/[A-Za-z0-9+/]+={0,2}$/.test(photo), "Select a JPEG profile photo.");
  try {
    const bytes = atob(photo.slice(23, 39));
    requireValue(bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216 && bytes.charCodeAt(2) === 255, "Select a JPEG profile photo.");
  } catch {
    requireValue(false, "Select a JPEG profile photo.");
  }
  return photo;
}

function providers() {
  const brevo = env("BREVO_API_KEY") && env("BREVO_SENDER_EMAIL");
  const resend = env("RESEND_API_KEY") && env("RESEND_SENDER_EMAIL");
  const localSupabase = /^http:\/\/(?:kong|supabase_kong_paanibaari|localhost|127\.0\.0\.1)(?::\d+)?\/?$/.test(env("SUPABASE_URL"));
  const mailpit = env("PAANIBAARI_LOCAL_MAIL") === "1" && localSupabase;
  if (!brevo && !resend && !mailpit) unavailable("Verification email is temporarily unavailable.");
  return { brevo, resend, mailpit };
}

async function sendEmail(email: string, code: string) {
  const { brevo, resend, mailpit } = providers();
  const subject = "Your PaaniBaari verification code";
  const message = `Your PaaniBaari code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`;
  const send = async (url: string, headers: Record<string, string>, body: unknown) => {
    try {
      const response = await fetch(url, {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
      });
      await response.body?.cancel();
      return response.ok;
    } catch { return false; }
  };
  if (mailpit) {
    return await send("http://supabase_inbucket_paanibaari:8025/api/v1/send", {}, {
      From: { Email: "verification@paanibaari.invalid", Name: "PaaniBaari" },
      To: [{ Email: email }], Subject: subject, Text: message,
    });
  }
  if (brevo && await send("https://api.brevo.com/v3/smtp/email", { "api-key": env("BREVO_API_KEY") }, {
    sender: { email: env("BREVO_SENDER_EMAIL"), name: "PaaniBaari" }, to: [{ email }], subject, textContent: message,
  })) return true;
  return Boolean(resend && await send("https://api.resend.com/emails", { authorization: `Bearer ${env("RESEND_API_KEY")}` }, {
    from: env("RESEND_SENDER_EMAIL"), to: [email], subject, text: message,
  }));
}

async function digest(id: string, purpose: string, code: string) {
  const key = await crypto.subtle.importKey("raw", secret(), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`otp:${id}:${purpose}:${code}`));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function issue(id: string, email: string, purpose: "signup" | "reset") {
  const random = new Uint32Array(1);
  do { crypto.getRandomValues(random); } while (random[0] >= 4294000000);
  const code = String(random[0] % 1_000_000).padStart(6, "0");
  const codeId = await query(db.rpc("pb_issue_otp", { p_user: id, p_purpose: purpose, p_digest: await digest(id, purpose, code) }));
  if (!codeId) return;
  if (!await sendEmail(email, code)) {
    await query(db.from("otp_codes").update({ consumed_at: new Date().toISOString() }).eq("id", codeId));
    unavailable("Verification email could not be sent. Wait one minute and try again.");
  }
}

async function accountByEmail(email: string) {
  return await query(db.from("users").select("id,email,password_hash,role,verified_at,suspended_at").eq("email", email).maybeSingle());
}

export async function authenticateRequest(request: Request): Promise<Actor> {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  const invalid = () => new ApiError(401, "SESSION_EXPIRED", "Sign in to continue.");
  if (!token) throw invalid();
  const key = secret();
  let claims;
  try { ({ payload: claims } = await jwtVerify(token, key, { algorithms: ["HS256"], issuer: "paanibaari", audience: "paanibaari-app" })); }
  catch { throw invalid(); }
  if (!claims.sub || !claims.jti) throw invalid();
  const session = await query(db.from("sessions").select("id,users!inner(id,role,verified_at,suspended_at)")
    .eq("id", claims.jti).eq("user_id", claims.sub).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle());
  const account = session?.users as unknown as { id: string; role: Actor["role"]; verified_at: string; suspended_at: string | null } | undefined;
  if (!session || !account?.verified_at || account.suspended_at) throw invalid();
  return { id: account.id, role: account.role, session: session.id };
}

export async function profile(actor: Actor) {
  const row = await query(db.from("user_profiles").select("name,phone,phone_verified_at,age,language,photo").eq("user_id", actor.id).single());
  const user = await query(db.from("users").select("email,verified_at").eq("id", actor.id).single());
  return { id: actor.id, role: actor.role, ...row, ...user };
}

export async function editProfile(actor: Actor, path: string, request: Request) {
  const body = await input(request);
  const details = path === "/profile/photo" ? { photo: profilePhoto(body.photo) } : profileFields(body);
  await query(db.from("user_profiles").update(details).eq("user_id", actor.id));
  await audit(actor.id, actor.id, "PROFILE_CHANGED");
  return await profile(actor);
}

export async function accountAction(path: string, request: Request) {
  const body = await input(request);
  const email = emailAddress(body.email);
  const bucket = await digest(email, "rate", "");
  await rate(`account:${path}:${bucket}`, path === "/auth/signup" ? 5 : 15, 3600);
  const account = await accountByEmail(email);
  if (path === "/auth/signup") {
    providers();
    const values = profileFields(body);
    const photo = profilePhoto(body.photo);
    const plain = password(body.password);
    if (account) {
      if (!account.verified_at && !account.suspended_at) await issue(account.id, email, "signup");
      return { accepted: true };
    }
    const id = await query(db.rpc("pb_signup", {
      p_email: email, p_hash: await bcrypt.hash(plain, 12), p_name: values.name, p_phone: values.phone,
      p_age: values.age, p_language: values.language, p_photo: photo,
    }));
    await issue(id, email, "signup");
    return { accepted: true };
  }
  if (path === "/auth/resend-code" || path === "/auth/forgot-password") {
    providers();
    const signup = path === "/auth/resend-code";
    if (account && !account.suspended_at && Boolean(account.verified_at) !== signup) {
      await issue(account.id, email, signup ? "signup" : "reset");
    }
    return { accepted: true };
  }
  if (path === "/auth/verify-email" || path === "/auth/reset-password") {
    const purpose = path.endsWith("reset-password") ? "reset" : "signup";
    const code = field(body.code, 6, "six-digit code", 6);
    requireValue(/^\d{6}$/.test(code), "Enter the six-digit code.");
    if (!account || account.suspended_at || Boolean(account.verified_at) !== (purpose === "reset")) throw invalidOtp();
    if (purpose === "signup" && !await bcrypt.compare(password(body.password), account.password_hash)) throw invalidOtp();
    const hash = purpose === "reset" ? await bcrypt.hash(password(body.password), 12) : null;
    if (!await query(db.rpc("pb_use_otp", {
      p_user: account.id, p_purpose: purpose, p_digest: await digest(account.id, purpose, code), p_new_hash: hash,
    }))) throw invalidOtp();
    return { accepted: true };
  }
  const plain = password(body.password, 1);
  const dummyHash = "$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";
  const valid = await bcrypt.compare(plain, account?.password_hash ?? dummyHash);
  if (!account || !valid || account.suspended_at) throw invalidLogin();
  if (!account.verified_at) throw new ApiError(403, "EMAIL_UNVERIFIED", "Verify your email before signing in.");
  const session = await query(db.from("sessions").insert({ user_id: account.id }).select("id,expires_at").single());
  const token = await new SignJWT({ role: account.role }).setProtectedHeader({ alg: "HS256" })
    .setSubject(account.id).setJti(session.id).setIssuer("paanibaari").setAudience("paanibaari-app")
    .setIssuedAt().setExpirationTime(Math.floor(Date.parse(session.expires_at) / 1000)).sign(secret());
  await audit(account.id, account.id, "LOGIN");
  return { token, expiresAt: session.expires_at, user: await profile({ id: account.id, role: account.role, session: session.id }) };
}
