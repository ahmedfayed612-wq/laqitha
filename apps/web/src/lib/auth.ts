// Neon Auth (Managed Better Auth) client + a tiny session store for React.
import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";

export const authClient = createAuthClient(import.meta.env.VITE_NEON_AUTH_URL, {
  // The auth server lives on another origin, so send its session cookie cross-site.
  adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } }),
});

// Arabic messages for the auth errors students actually hit.
export function authErrorMessage(error: { code?: string; message?: string; status?: number } | null | undefined): string {
  const code = (error?.code ?? "").toUpperCase();
  if (code.includes("INVALID_EMAIL_OR_PASSWORD") || code.includes("INVALID_CREDENTIALS"))
    return "البريد الإلكتروني أو كلمة السر مش صح";
  if (code.includes("EMAIL_NOT_VERIFIED")) return "لازم تأكد بريدك الإلكتروني الأول";
  if (code.includes("USER_ALREADY_EXISTS")) return "في حساب بالبريد ده بالفعل، جرّب تسجّل دخول";
  if (code.includes("PASSWORD_TOO_SHORT")) return "كلمة السر لازم تكون ٨ حروف على الأقل";
  if (code.includes("PASSWORD_TOO_LONG")) return "كلمة السر طويلة أوي";
  if (code.includes("INVALID_OTP") || code.includes("OTP")) return "الكود غلط أو انتهت صلاحيته";
  if (code.includes("TOO_MANY") || error?.status === 429) return "محاولات كتير، استنى شوية وجرّب تاني";
  if (code.includes("INVALID_EMAIL")) return "البريد الإلكتروني مش صحيح";
  return "حصلت مشكلة، جرّب تاني";
}

// Cached JWT for the C++ API (tokens live 15 minutes; refresh a bit earlier).
let cachedToken: { value: string; expiresAt: number } | null = null;

export async function getAccessToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  // The Neon adapter puts the JWT (from the `set-auth-jwt` header) into session.token.
  // If we ever get the opaque session token instead, ask the /token endpoint for a JWT.
  const { data } = await authClient.getSession();
  let token = (data?.session as { token?: string } | undefined)?.token;
  if (token && token.split(".").length !== 3) {
    const tokenFn = (authClient as unknown as { token?: () => Promise<{ data?: { token?: string } | null }> }).token;
    token = tokenFn ? (await tokenFn()).data?.token : undefined;
  }
  if (!token) {
    cachedToken = null;
    return null;
  }
  cachedToken = { value: token, expiresAt: jwtExpiry(token) };
  return token;
}

export function clearAccessToken() {
  cachedToken = null;
}

function jwtExpiry(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return (payload.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}

export function isUniversityEmail(email: string, domains: string[]) {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  return domains.length === 0 || domains.includes(domain);
}

// Email-code (OTP) methods. They exist at runtime (Managed Auth enables the Email OTP plugin),
// but @neon/auth 0.8's client type loses plugin methods, so we describe the ones we use here.
type AuthResult = Promise<{ data: unknown; error: { code?: string; message?: string; status?: number } | null }>;
interface EmailOtpApi {
  sendVerificationOtp(args: { email: string; type: "email-verification" | "forget-password" | "sign-in" }): AuthResult;
  verifyEmail(args: { email: string; otp: string }): AuthResult;
  resetPassword(args: { email: string; otp: string; password: string }): AuthResult;
}
export const emailOtp = (authClient as unknown as { emailOtp: EmailOtpApi }).emailOtp;
