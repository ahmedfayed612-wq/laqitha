import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { api, ApiError, type Me } from "./lib/api";
import { authClient, clearAccessToken } from "./lib/auth";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import { SignIn, SignUp, VerifyEmail, ForgotPassword, ResetPassword, Blocked } from "./pages/AuthPages";
import Home from "./pages/Home";
import Browse from "./pages/Browse";
import ListingDetails from "./pages/ListingDetails";
import PublishListing from "./pages/PublishListing";
import Dashboard from "./pages/Dashboard";
import Admin from "./pages/Admin";
import NotFound from "./pages/NotFound";

// ---------------------------------------------------------------- session
type SessionState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "unverified"; email: string }
  | { status: "blocked"; message: string }
  | { status: "ready"; me: Me };

const SessionContext = createContext<{ session: SessionState; refresh: () => Promise<void>; signOut: () => Promise<void> }>(
  null!,
);
export const useSession = () => useContext(SessionContext);
export function useMe(): Me {
  const { session } = useSession();
  if (session.status !== "ready") throw new Error("useMe outside a signed-in route");
  return session.me;
}

function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: "loading" });

  const refresh = useCallback(async () => {
    clearAccessToken();
    const { data } = await authClient.getSession();
    const user = data?.user;
    if (!user) return setSession({ status: "signed-out" });
    if (!user.emailVerified && import.meta.env.VITE_REQUIRE_EMAIL_VERIFICATION !== "false") return setSession({ status: "unverified", email: user.email });
    try {
      // The C++ API is the real gatekeeper: it checks the token, the university domain and suspension.
      const me = await api.get<Me>("/me");
      setSession({ status: "ready", me });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) setSession({ status: "blocked", message: e.message });
      else if (e instanceof ApiError && e.status === 401) setSession({ status: "signed-out" });
      else setSession({ status: "blocked", message: (e as Error).message });
    }
  }, []);

  const signOut = useCallback(async () => {
    await authClient.signOut();
    clearAccessToken();
    setSession({ status: "signed-out" });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return <SessionContext.Provider value={{ session, refresh, signOut }}>{children}</SessionContext.Provider>;
}

// Signed-in, verified, eligible students only.
function Protected({ children, staff = false }: { children: ReactNode; staff?: boolean }) {
  const { session } = useSession();
  const location = useLocation();
  if (session.status === "loading") return <Spinner />;
  if (session.status === "signed-out")
    return <Navigate to={`/auth/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (session.status === "unverified") return <Navigate to="/auth/verify" replace />;
  if (session.status === "blocked") return <Navigate to="/auth/blocked" replace />;
  if (staff && session.me.role === "student") return <Navigate to="/" replace />;
  return <Layout>{children}</Layout>;
}

// Auth pages: bounce signed-in users to the app.
function GuestOnly({ children }: { children: ReactNode }) {
  const { session } = useSession();
  if (session.status === "loading") return <Spinner />;
  if (session.status === "ready") return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Routes>
          <Route path="/auth/sign-in" element={<GuestOnly><SignIn /></GuestOnly>} />
          <Route path="/auth/sign-up" element={<GuestOnly><SignUp /></GuestOnly>} />
          <Route path="/auth/verify" element={<GuestOnly><VerifyEmail /></GuestOnly>} />
          <Route path="/auth/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
          <Route path="/auth/reset-password" element={<GuestOnly><ResetPassword /></GuestOnly>} />
          <Route path="/auth/blocked" element={<Blocked />} />

          <Route path="/" element={<Protected><Home /></Protected>} />
          <Route path="/items" element={<Protected><Browse /></Protected>} />
          <Route path="/items/new" element={<Protected><PublishListing /></Protected>} />
          <Route path="/items/:id" element={<Protected><ListingDetails /></Protected>} />
          <Route path="/items/:id/edit" element={<Protected><PublishListing /></Protected>} />
          <Route path="/account" element={<Protected><Dashboard /></Protected>} />
          <Route path="/admin" element={<Protected staff><Admin /></Protected>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </SessionProvider>
    </BrowserRouter>
  );
}
