/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_NEON_AUTH_URL: string;
  readonly VITE_ALLOWED_EMAIL_DOMAINS?: string;
  readonly VITE_REQUIRE_EMAIL_VERIFICATION?: string;
}
