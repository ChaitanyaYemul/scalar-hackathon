import { SignJWT } from "npm:jose@5.9.6";

const key = new TextEncoder().encode("local-test-only-key-at-least-32-characters");
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:9");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "local-test-placeholder");
Deno.env.set("JWT_SECRET", new TextDecoder().decode(key));
const { authenticateRequest } = await import("./auth.ts");
const { ApiError, hasRole } = await import("./core.ts");

async function rejected(status: number, operation: () => unknown) {
  try { await operation(); }
  catch (error) {
    if (error instanceof ApiError && error.status === status) return;
    throw error;
  }
  throw new Error("Request unexpectedly succeeded");
}

Deno.test("invalid JWT is rejected before contacting the database", async () => {
  const request = new Request("http://localhost/profile", { headers: { Authorization: "Bearer invalid" } });
  await rejected(401, () => authenticateRequest(request));
});

Deno.test("expired JWT is rejected before contacting the database", async () => {
  const token = await new SignJWT({ role: "ADMIN" }).setProtectedHeader({ alg: "HS256" })
    .setSubject(crypto.randomUUID()).setJti(crypto.randomUUID()).setAudience("paanibaari-app").setIssuer("paanibaari")
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60).sign(key);
  const request = new Request("http://localhost/admin/users", { headers: { Authorization: "Bearer " + token } });
  await rejected(401, () => authenticateRequest(request));
});

Deno.test("farmer and coordinator roles are both rejected by the admin guard", async () => {
  for (const role of ["FARMER", "COORDINATOR"] as const) {
    await rejected(403, () => hasRole({ id: "actor", session: "session", role }, "ADMIN"));
  }
});
