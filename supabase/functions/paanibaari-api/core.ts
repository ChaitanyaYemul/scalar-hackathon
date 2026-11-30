import { createClient } from "npm:@supabase/supabase-js@2.49.4";

export const env = (key: string) => Deno.env.get(key) ?? "";
export const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ApiError(400, "INVALID_INPUT", message);
}

export function forbidden(): never {
  throw new ApiError(403, "FORBIDDEN", "You cannot access this resource.");
}

export function missing(): never {
  throw new ApiError(404, "NOT_FOUND", "This record was not found.");
}

export function unavailable(message: string): never {
  throw new ApiError(503, "UNAVAILABLE", message);
}

export function conflict(message: string): never {
  throw new ApiError(409, "CONFLICT", message);
}

export function uuid(value: unknown): string {
  requireValue(typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value), "Use a valid record ID.");
  return value.toLowerCase();
}

export function field(value: unknown, maximum: number, label: string, minimum = 1): string {
  requireValue(typeof value === "string" && value.trim().length >= minimum && value.trim().length <= maximum, `Enter a valid ${label}.`);
  return value.trim();
}

export type Input = Record<string, unknown>;
export type Role = "FARMER" | "COORDINATOR" | "ADMIN";
export type Actor = { id: string; role: Role; session: string };

export async function requestText(request: Request, max: number): Promise<string> {
  const stream = request.body?.getReader();
  requireValue(stream, "Send a request body.");
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await stream.cancel();
      throw new ApiError(413, "TOO_LARGE", "This request exceeds the upload limit.");
    }
    body += decoder.decode(value, { stream: true });
  }
  return body + decoder.decode();
}

export async function input(request: Request, max = 1_000_000): Promise<Input> {
  requireValue(request.headers.get("content-type")?.startsWith("application/json"), "Send a JSON request.");
  const body = await requestText(request, max);
  try {
    const value = JSON.parse(body);
    requireValue(value && typeof value === "object" && !Array.isArray(value), "Send a JSON object.");
    return value;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Send a valid JSON object.");
  }
}

type DbResponse = { data: unknown; error: { code?: string } | null };
type SuccessfulData<T> = T extends { error: null; data: infer Data } ? Data : never;
type QueryData<R> = SuccessfulData<Awaited<R>>;

export async function query<R extends PromiseLike<DbResponse>>(operation: R): Promise<QueryData<R>> {
  const { data, error } = await operation;
  if (error) {
    if (["23505", "23P01", "23503", "40P01", "P0001"].includes(error.code ?? "")) {
      conflict("This action conflicts with the current record. Refresh and check its status.");
    }
    throw new Error("Database request failed");
  }
  return data as QueryData<R>;
}

export async function audit(actor: string, entity: string, event: string) {
  await query(db.from("audit_logs").insert({ actor_id: actor, entity_id: entity, event }));
}

export async function rate(bucket: string, limit: number, seconds: number) {
  if (!await query(db.rpc("pb_rate", { p_bucket: bucket, p_limit: limit, p_seconds: seconds }))) {
    throw new ApiError(429, "RATE_LIMITED", "Too many attempts. Wait and try again.");
  }
}

export function hasRole(actor: Actor, ...roles: Role[]) {
  if (!roles.includes(actor.role)) forbidden();
}

export function language(value: unknown): "en" | "hi" | "mr" {
  requireValue(value === "en" || value === "hi" || value === "mr", "Select Marathi, Hindi or English.");
  return value;
}
