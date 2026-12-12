// Student dashboard: my listings, incoming/outgoing claims, returned items, notifications, profile.
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useMe, useSession } from "../App";
import { api, type Claim, type Listing, type Notification, type Page } from "../lib/api";
import { formatDate, timeAgo } from "../lib/format";
import ListingCard from "../components/ListingCard";
import { Alert, Empty, Field, Icon, PageTitle, Spinner, StatusBadge, useAsync } from "../components/ui";

const TABS = [
  { id: "listings", label: "إعلاناتي" },
  { id: "incoming", label: "المطالبات الواردة" },
  { id: "outgoing", label: "المطالبات المقدمة" },
  { id: "returned", label: "العناصر المستردة" },
  { id: "notifications", label: "الإشعارات" },
  { id: "profile", label: "الملف الشخصي" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function Dashboard() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "listings") as Tab;

  return (
    <div>
      <PageTitle title="حسابي" action={<Link to="/items/new" className="btn-primary"><Icon name="plus" /> بلّغ عن حاجة لقيتها</Link>} />
      <div className="-mx-4 mb-6 overflow-x-auto px-4">
        <div className="flex w-max gap-1 rounded-2xl border border-line bg-white p-1" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setParams({ tab: t.id })}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition ${tab === t.id ? "bg-navy-800 text-white" : "text-muted hover:text-navy-800"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === "listings" && <MyListings />}
      {tab === "incoming" && <Claims kind="incoming" />}
      {tab === "outgoing" && <Claims kind="outgoing" />}
      {tab === "returned" && <Returned />}
      {tab === "notifications" && <Notifications />}
      {tab === "profile" && <Profile />}
    </div>
  );
}

function MyListings() {
  const { data, error, loading } = useAsync(() => api.get<Page<Listing>>("/listings?mine=1&limit=24"), []);
  if (loading) return <Spinner />;
  if (error) return <Alert>{error}</Alert>;
  if (!data!.items.length)
    return <Empty title="لسه منشرتش أي حاجة" text="لو لقيت حاجة في الجامعة، انشرها هنا عشان صاحبها يلاقيها." action={<Link to="/items/new" className="btn-primary">بلّغ عن حاجة لقيتها</Link>} />;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {data!.items.map((l) => <ListingCard key={l.id} listing={l} />)}
    </div>
  );
}

function ClaimCard({ claim, kind, onChange }: { claim: Claim; kind: "incoming" | "outgoing"; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const act = async (path: string, body: unknown = {}, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post(path, body);
      setMessage(res.message);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const iConfirmed = kind === "incoming" ? claim.finderConfirmed : claim.claimantConfirmed;
  const theyConfirmed = kind === "incoming" ? claim.claimantConfirmed : claim.finderConfirmed;

  return (
    <article className="card overflow-hidden">
      <div className="flex gap-4 p-4">
        <Link to={`/items/${claim.listingId}`} className="size-20 shrink-0 overflow-hidden rounded-xl bg-sky-100">
          {claim.images[0] ? <img src={claim.images[0]} alt="" loading="lazy" className="size-full object-cover" /> : <div className="grid size-full place-items-center text-sky-500"><Icon name="image" /></div>}
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/items/${claim.listingId}`} className="font-semibold text-navy-800 hover:underline">{claim.listingTitle}</Link>
            <StatusBadge status={claim.status} kind="claim" />
          </div>
          <p className="mt-1 text-sm text-muted">
            {kind === "incoming" ? `من ${claim.otherName}` : `صاحب الإعلان: ${claim.otherName}`} · {timeAgo(claim.createdAt)}
          </p>
        </div>
      </div>

      {claim.evidence && (
        <details className="border-t border-line px-4 py-3" open={kind === "incoming" && claim.status === "pending"}>
          <summary className="cursor-pointer text-sm font-medium text-navy-800">{kind === "incoming" ? "إثبات الملكية (سري)" : "الإثبات اللي بعته"}</summary>
          <p className="mt-2 whitespace-pre-line rounded-xl bg-sky-100/60 p-3 text-sm">{claim.evidence}</p>
        </details>
      )}

      {(claim.status === "approved" || claim.status === "completed") && claim.otherEmail && (
        <div className="border-t border-line bg-emerald-50/60 px-4 py-3 text-sm">
          <p className="font-medium text-emerald-800">اتفقوا على التسليم في مكان عام جوه الجامعة:</p>
          <p className="mt-1">
            {kind === "incoming" ? "بريد صاحب الحاجة" : "بريد اللي لقاها"}:{" "}
            <a href={`mailto:${claim.otherEmail}`} className="ltr font-medium text-navy-800 underline">{claim.otherEmail}</a>
          </p>
        </div>
      )}

      {(error || message) && <div className="px-4 pb-3">{error ? <Alert>{error}</Alert> : <Alert tone="success">{message}</Alert>}</div>}

      {kind === "incoming" && claim.status === "pending" && (
        <div className="flex gap-2 border-t border-line p-4">
          <button className="btn-primary flex-1" disabled={busy} onClick={() => act(`/claims/${claim.id}/decision`, { decision: "approve" }, "لما توافق، الإعلان هيتحجز للطالب ده وباقي المطالبات هتترفض. متأكد؟")}>
            قبول
          </button>
          <button className="btn-danger flex-1" disabled={busy} onClick={() => act(`/claims/${claim.id}/decision`, { decision: "reject" }, "متأكد إنك عايز ترفض المطالبة؟")}>
            رفض
          </button>
        </div>
      )}

      {claim.status === "approved" && (
        <div className="border-t border-line p-4">
          {iConfirmed ? (
            <p className="text-sm text-muted">أكّدت التسليم، مستنيين {kind === "incoming" ? "صاحب الحاجة" : "اللي لقاها"} يأكد.</p>
          ) : (
            <>
              {theyConfirmed && <p className="mb-2 text-sm text-emerald-700">الطرف التاني أكّد التسليم.</p>}
              <button className="btn-primary w-full" disabled={busy} onClick={() => act(`/claims/${claim.id}/complete`, {}, kind === "incoming" ? "تأكيد إنك سلّمت الحاجة لصاحبها؟" : "تأكيد إنك استلمت حاجتك؟")}>
                <Icon name="check" /> {kind === "incoming" ? "سلّمت الحاجة" : "استلمت حاجتي"}
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}

function Claims({ kind }: { kind: "incoming" | "outgoing" }) {
  const { data, error, loading, reload } = useAsync(() => api.get<Claim[]>(`/claims/${kind}`), [kind]);
  if (loading && !data) return <Spinner />;
  if (error) return <Alert>{error}</Alert>;
  if (!data!.length)
    return kind === "incoming" ? (
      <Empty title="مفيش مطالبات واردة" text="لما حد يقدّم مطالبة على حاجة نشرتها، هتظهر هنا." />
    ) : (
      <Empty title="مقدمتش مطالبات" text="لو لقيت حاجتك في لقيتها، ادخل عليها واضغط «دي حاجتي»." action={<Link to="/items" className="btn-primary">دوّر على حاجتك</Link>} />
    );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {data!.map((c) => <ClaimCard key={c.id} claim={c} kind={kind} onChange={reload} />)}
    </div>
  );
}

function Returned() {
  const { data, error, loading } = useAsync(
    () => Promise.all([api.get<Page<Listing>>("/listings?mine=1&limit=24"), api.get<Claim[]>("/claims/outgoing")]),
    [],
  );
  if (loading) return <Spinner />;
  if (error) return <Alert>{error}</Alert>;
  const given = data![0].items.filter((l) => l.status === "returned");
  const received = data![1].filter((c) => c.status === "completed");
  if (!given.length && !received.length) return <Empty title="لسه مفيش حاجات رجعت" text="لما تسلّم حاجة لصاحبها أو تستلم حاجتك، هتظهر هنا." />;
  return (
    <div className="space-y-8">
      {received.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-navy-800">حاجات رجعتلي</h2>
          <ul className="card divide-y divide-line">
            {received.map((c) => (
              <li key={c.id} className="flex items-center gap-3 p-4">
                <Icon name="check" className="size-5 text-emerald-600" />
                <Link to={`/items/${c.listingId}`} className="font-medium text-navy-800 hover:underline">{c.listingTitle}</Link>
                <span className="ms-auto text-sm text-muted">{formatDate(c.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {given.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-navy-800">حاجات رجّعتها لأصحابها</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{given.map((l) => <ListingCard key={l.id} listing={l} />)}</div>
        </section>
      )}
    </div>
  );
}

function Notifications() {
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: Notification[]; unread: number }>("/notifications"), []);
  if (loading && !data) return <Spinner />;
  if (error) return <Alert>{error}</Alert>;
  if (!data!.items.length) return <Empty title="مفيش إشعارات" text="هنبلغك هنا لما حد يطالب بحاجة نشرتها أو لما يتم الرد على مطالبتك." />;
  return (
    <div className="space-y-3">
      {data!.unread > 0 && (
        <button className="text-sm font-medium text-navy-600 hover:underline" onClick={() => api.patch("/notifications/all/read").then(reload)}>
          علّم الكل كمقروء
        </button>
      )}
      <ul className="card divide-y divide-line">
        {data!.items.map((n) => (
          <li key={n.id} className={`flex gap-3 p-4 ${n.is_read ? "" : "bg-sky-100/50"}`}>
            <span className={`mt-2 size-2 shrink-0 rounded-full ${n.is_read ? "bg-transparent" : "bg-sky-500"}`} />
            <div>
              <p>{n.message}</p>
              <p className="mt-1 text-xs text-muted">{timeAgo(n.created_at)}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Profile() {
  const me = useMe();
  const { refresh, signOut } = useSession();
  const [fullName, setFullName] = useState(me.fullName);
  const [faculty, setFaculty] = useState(me.faculty);
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.patch("/me", { fullName, faculty });
      setStatus({ tone: "success", text: res.message });
      await refresh();
    } catch (err) {
      setStatus({ tone: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <form onSubmit={save} className="card space-y-4 p-5 sm:p-6">
        {status && <Alert tone={status.tone}>{status.text}</Alert>}
        <Field label="البريد الجامعي" hint="البريد مينفعش يتغير">
          <input className="input" value={me.email} dir="ltr" disabled />
        </Field>
        <Field label="الاسم بالكامل">
          <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} minLength={2} maxLength={100} required />
        </Field>
        <Field label="الكلية">
          <input className="input" value={faculty} onChange={(e) => setFaculty(e.target.value)} maxLength={100} placeholder="مثلًا: كلية الهندسة" />
        </Field>
        <button className="btn-primary" disabled={busy}>{busy ? "جاري الحفظ…" : "حفظ"}</button>
      </form>
      <div className="card h-fit space-y-3 p-5">
        <p className="flex items-center gap-2 text-sm text-muted">
          <Icon name="shield" className="size-5 text-sky-500" /> حسابك موثّق ببريدك الجامعي
        </p>
        <button className="btn-secondary w-full" onClick={signOut}>
          <Icon name="logout" className="size-5 rtl:-scale-x-100" /> تسجيل الخروج
        </button>
      </div>
    </div>
  );
}
