// Arabic RTL authentication pages built on Neon Auth (Managed Better Auth) with email codes.
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSession } from "../App";
import { authClient, authErrorMessage, emailOtp, isUniversityEmail } from "../lib/auth";
import { Alert, Field, Icon } from "../components/ui";

const allowedDomains = ((import.meta.env.VITE_ALLOWED_EMAIL_DOMAINS as string | undefined) ?? "")
  .split(",")
  .map((d) => d.trim().toLowerCase())
  .filter(Boolean);
const domainHint = allowedDomains.length ? `لازم يكون بريدك الجامعي (\u2068@${allowedDomains[0]}\u2069)` : "استخدم بريدك الجامعي";
const requireEmailVerification = import.meta.env.VITE_REQUIRE_EMAIL_VERIFICATION !== "false";
const emailPlaceholder = allowedDomains.length ? `@${allowedDomains[0]}` : "";

function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-sky-100 to-paper px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <img src="/brand/logo-lockup.jpg" alt="لقيتها" className="h-36 w-auto mix-blend-multiply" />
        </div>
        <div className="card p-6 shadow-sm sm:p-8">
          <h1 className="text-center text-2xl font-bold text-navy-800">{title}</h1>
          <p className="mb-6 mt-1 text-center text-muted">{subtitle}</p>
          {children}
        </div>
        {footer && <div className="mt-5 text-center text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}

function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className="input pe-12"
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        dir="ltr"
        minLength={8}
        required
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 end-0 px-3 text-sm text-muted hover:text-navy-800"
        aria-label={show ? "إخفاء كلمة السر" : "إظهار كلمة السر"}
      >
        {show ? "إخفاء" : "إظهار"}
      </button>
    </div>
  );
}

const emailInputProps = { className: "input text-start", type: "email", dir: "ltr", required: true, autoComplete: "email" } as const;

// ---------------------------------------------------------------- sign in
export function SignIn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await authClient.signIn.email({ email: email.trim(), password });
    if (error) {
      setBusy(false);
      if ((error.code ?? "").toUpperCase().includes("EMAIL_NOT_VERIFIED"))
        return navigate(`/auth/verify?email=${encodeURIComponent(email.trim())}`);
      return setError(authErrorMessage(error));
    }
    await refresh();
    const next = params.get("next");
    navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : "/", { replace: true });
  };

  return (
    <AuthShell
      title="تسجيل الدخول"
      subtitle="سجّل دخولك عشان تلاقي مفقودك"
      footer={
        <>
          معندكش حساب؟{" "}
          <Link to="/auth/sign-up" className="font-semibold text-navy-800 underline">
            اعمل حساب جديد
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="البريد الجامعي">
          <input {...emailInputProps} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={emailPlaceholder} />
        </Field>
        <Field label="كلمة السر">
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "جاري الدخول…" : "دخول"}
        </button>
        <div className="text-center">
          <Link to="/auth/forgot-password" className="text-sm text-navy-600 hover:underline">
            نسيت كلمة السر؟
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

// ---------------------------------------------------------------- sign up
export function SignUp() {
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (name.trim().length < 2) return setError("اكتب اسمك بالكامل");
    if (!isUniversityEmail(email, allowedDomains)) return setError(domainHint);
    if (password.length < 8) return setError("كلمة السر لازم تكون ٨ حروف على الأقل");
    if (password !== confirm) return setError("كلمتين السر مش زي بعض");
    setBusy(true);
    const { error } = await authClient.signUp.email({ name: name.trim(), email: email.trim(), password });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    if (!requireEmailVerification) {
      // No email code step: sign in straight away.
      const signIn = await authClient.signIn.email({ email: email.trim(), password });
      if (signIn.error) return setError(authErrorMessage(signIn.error));
      await refresh();
      return navigate("/", { replace: true });
    }
    navigate(`/auth/verify?email=${encodeURIComponent(email.trim())}`);
  };

  return (
    <AuthShell
      title="إنشاء حساب"
      subtitle="لطلاب الجامعة بس، بالبريد الجامعي"
      footer={
        <>
          عندك حساب؟{" "}
          <Link to="/auth/sign-in" className="font-semibold text-navy-800 underline">
            سجّل دخول
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="الاسم بالكامل">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={100} />
        </Field>
        <Field label="البريد الجامعي" hint={domainHint}>
          <input {...emailInputProps} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="كلمة السر" hint="٨ حروف على الأقل">
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </Field>
        <Field label="تأكيد كلمة السر">
          <PasswordInput value={confirm} onChange={setConfirm} autoComplete="new-password" />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "جاري إنشاء الحساب…" : "إنشاء حساب"}
        </button>
      </form>
    </AuthShell>
  );
}

function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      className="input text-center text-2xl tracking-[0.5em]"
      inputMode="numeric"
      autoComplete="one-time-code"
      dir="ltr"
      maxLength={6}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      required
      aria-label="كود التأكيد"
    />
  );
}

// ---------------------------------------------------------------- verify email (6-digit code)
export function VerifyEmail() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session, refresh } = useSession();
  const email = params.get("email") ?? (session.status === "unverified" ? session.email : "");
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await emailOtp.verifyEmail({ email, otp });
    if (error) {
      setBusy(false);
      return setError(authErrorMessage(error));
    }
    await refresh();
    setBusy(false);
    navigate("/", { replace: true });
  };

  const resend = async () => {
    setError("");
    const { error } = await emailOtp.sendVerificationOtp({ email, type: "email-verification" });
    if (error) setError(authErrorMessage(error));
    else setInfo("بعتنالك كود جديد، شوف بريدك (وفولدر الـ Spam كمان)");
  };

  return (
    <AuthShell title="تأكيد البريد الإلكتروني" subtitle="بعتنالك كود من ٦ أرقام على بريدك الجامعي">
      {!email ? (
        <Alert tone="info">
          سجّل دخولك الأول عشان نعرف البريد اللي هنأكده.{" "}
          <Link to="/auth/sign-in" className="font-semibold underline">
            تسجيل الدخول
          </Link>
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-center text-sm text-muted">
            الكود اتبعت على <span className="ltr font-medium text-ink">{email}</span>
          </p>
          {error && <Alert>{error}</Alert>}
          {info && <Alert tone="success">{info}</Alert>}
          <OtpInput value={otp} onChange={setOtp} />
          <button className="btn-primary w-full" disabled={busy || otp.length !== 6}>
            {busy ? "جاري التأكيد…" : "تأكيد"}
          </button>
          <button type="button" onClick={resend} className="btn-secondary w-full">
            ابعتلي كود جديد
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// ---------------------------------------------------------------- forgot / reset password
export function ForgotPassword() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await emailOtp.sendVerificationOtp({ email: email.trim(), type: "forget-password" });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    navigate(`/auth/reset-password?email=${encodeURIComponent(email.trim())}`);
  };

  return (
    <AuthShell
      title="نسيت كلمة السر"
      subtitle="اكتب بريدك الجامعي وهنبعتلك كود تغيّر بيه كلمة السر"
      footer={<Link to="/auth/sign-in" className="font-semibold text-navy-800 underline">رجوع لتسجيل الدخول</Link>}
    >
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="البريد الجامعي">
          <input {...emailInputProps} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "جاري الإرسال…" : "ابعت الكود"}
        </button>
      </form>
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const email = params.get("email") ?? "";
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("كلمة السر لازم تكون ٨ حروف على الأقل");
    setBusy(true);
    setError("");
    const { error } = await emailOtp.resetPassword({ email, otp, password });
    setBusy(false);
    if (error) return setError(authErrorMessage(error));
    setDone(true);
  };

  return (
    <AuthShell title="إعادة تعيين كلمة السر" subtitle="اكتب الكود اللي وصلك وكلمة السر الجديدة">
      {done ? (
        <div className="space-y-4 text-center">
          <Alert tone="success">تم تغيير كلمة السر. سجّل دخولك بكلمة السر الجديدة.</Alert>
          <button className="btn-primary w-full" onClick={() => navigate("/auth/sign-in")}>
            تسجيل الدخول
          </button>
        </div>
      ) : !email ? (
        <Alert tone="info">
          ابدأ من صفحة{" "}
          <Link to="/auth/forgot-password" className="font-semibold underline">
            نسيت كلمة السر
          </Link>
        </Alert>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label="كود التأكيد">
            <OtpInput value={otp} onChange={setOtp} />
          </Field>
          <Field label="كلمة السر الجديدة" hint="٨ حروف على الأقل">
            <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
          </Field>
          <button className="btn-primary w-full" disabled={busy || otp.length !== 6}>
            {busy ? "جاري الحفظ…" : "حفظ كلمة السر"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

// ---------------------------------------------------------------- not eligible / suspended
export function Blocked() {
  const { session, signOut } = useSession();
  const navigate = useNavigate();
  const message = session.status === "blocked" ? session.message : "مش قادرين نفتحلك لقيتها دلوقتي";
  return (
    <AuthShell title="مش متاح لحسابك" subtitle="لقيتها مخصصة لطلاب الجامعة الموثّقين">
      <div className="space-y-4">
        <Alert>{message}</Alert>
        <button
          className="btn-secondary w-full"
          onClick={async () => {
            await signOut();
            navigate("/auth/sign-in");
          }}
        >
          <Icon name="logout" className="size-5 rtl:-scale-x-100" />
          تسجيل الخروج والدخول بحساب تاني
        </button>
      </div>
    </AuthShell>
  );
}
