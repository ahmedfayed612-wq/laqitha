import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { useMe, useSession } from "../App";
import { api, type Notification } from "../lib/api";
import { formatNumber, timeAgo } from "../lib/format";
import { Icon } from "./ui";

const POLL_MS = 30_000;

function useNotifications() {
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    try {
      const data = await api.get<{ items: Notification[]; unread: number }>("/notifications");
      setItems(data.items);
      setUnread(data.unread);
    } catch {
      /* keep the last list; the next poll retries */
    }
  }, []);
  useEffect(() => {
    load();
    // Poll every 30 seconds, only while the tab is visible.
    const timer = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);
  return { items, unread, reload: load };
}

function NotificationBell() {
  const { items, unread, reload } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const openItem = async (n: Notification) => {
    setOpen(false);
    if (!n.is_read) await api.patch(`/notifications/${n.id}/read`).catch(() => {});
    reload();
    if (n.claim_id) navigate("/account?tab=" + (n.type === "claim_received" ? "incoming" : "outgoing"));
    else if (n.listing_id) navigate(`/items/${n.listing_id}`);
  };

  const markAll = async () => {
    await api.patch("/notifications/all/read").catch(() => {});
    reload();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-xl p-2 text-navy-800 hover:bg-sky-100"
        aria-label={unread ? `الإشعارات، ${formatNumber(unread)} جديدة` : "الإشعارات"}
      >
        <Icon name="bell" className="size-6" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -end-0.5 grid min-w-5 place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
            {formatNumber(Math.min(unread, 99))}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute end-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="font-semibold text-navy-800">الإشعارات</span>
            {unread > 0 && (
              <button onClick={markAll} className="text-sm text-navy-600 hover:underline">
                علّم الكل كمقروء
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-8 text-center text-muted">مفيش إشعارات لسه</li>}
            {items.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => openItem(n)}
                  className={`block w-full px-4 py-3 text-start hover:bg-sky-100 ${n.is_read ? "" : "bg-sky-100/60"}`}
                >
                  <p className="text-sm text-ink">{n.message}</p>
                  <p className="mt-1 text-xs text-muted">{timeAgo(n.created_at)}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const navItems = [
  { to: "/", label: "الرئيسية", icon: "home", end: true },
  { to: "/items", label: "دوّر", icon: "search", end: false },
  { to: "/items/new", label: "بلّغ", icon: "plus", end: false },
  { to: "/account", label: "حسابي", icon: "user", end: false },
];

export default function Layout({ children }: { children: ReactNode }) {
  const me = useMe();
  const { signOut } = useSession();

  return (
    <div className="min-h-dvh pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <Link to="/" aria-label="لقيتها — الرئيسية" className="shrink-0">
            <img src="/brand/wordmark.jpg" alt="لقيتها" className="h-8 w-auto mix-blend-multiply" />
          </Link>
          <nav className="ms-6 hidden gap-1 md:flex">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-xl px-3 py-2 font-medium ${isActive ? "bg-sky-100 text-navy-800" : "text-muted hover:text-navy-800"}`
                }
              >
                {item.to === "/items/new" ? "بلّغ عن حاجة لقيتها" : item.label}
              </NavLink>
            ))}
            {me.role !== "student" && (
              <NavLink
                to="/admin"
                className={({ isActive }) => `rounded-xl px-3 py-2 font-medium ${isActive ? "bg-sky-100 text-navy-800" : "text-muted hover:text-navy-800"}`}
              >
                الإدارة
              </NavLink>
            )}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <NotificationBell />
            <button onClick={signOut} className="hidden rounded-xl p-2 text-muted hover:bg-sky-100 hover:text-navy-800 md:block" aria-label="تسجيل الخروج" title="تسجيل الخروج">
              <Icon name="logout" className="size-6 rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">{children}</main>

      {/* Mobile bottom navigation (first item on the right, as in RTL apps). */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white md:hidden" aria-label="التنقل الرئيسي">
        <div className="mx-auto grid max-w-md grid-cols-4">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 py-2.5 text-xs font-medium ${isActive ? "text-navy-800" : "text-muted"}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`grid place-items-center rounded-full ${item.to === "/items/new" ? "size-9 bg-navy-800 text-white" : ""}`}>
                    <Icon name={item.icon} className="size-6" />
                  </span>
                  <span className={isActive ? "font-semibold" : ""}>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
