// Basic administration: reports, listings, users, categories and campus locations.
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { useMe } from "../App";
import { api, type Meta } from "../lib/api";
import { formatDate, formatNumber } from "../lib/format";
import { Alert, Empty, Field, PageTitle, Spinner, StatusBadge, useAsync } from "../components/ui";

const TABS = [
  { id: "reports", label: "البلاغات" },
  { id: "listings", label: "الإعلانات" },
  { id: "users", label: "المستخدمين" },
  { id: "lookups", label: "التصنيفات والأماكن" },
] as const;

type Row = Record<string, string | boolean | null>;

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "reports";
  return (
    <div>
      <PageTitle title="لوحة الإدارة" subtitle="راجع البلاغات وتابع الإعلانات والمستخدمين" />
      <div className="-mx-4 mb-6 overflow-x-auto px-4">
        <div className="flex w-max gap-1 rounded-2xl border border-line bg-white p-1" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParams({ tab: t.id })}
              className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium ${tab === t.id ? "bg-navy-800 text-white" : "text-muted hover:text-navy-800"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === "reports" && <Reports />}
      {tab === "listings" && <Listings />}
      {tab === "users" && <Users />}
      {tab === "lookups" && <Lookups />}
    </div>
  );
}

function Reports() {
  const [status, setStatus] = useState("open");
  const { data, error, loading, reload } = useAsync(() => api.get<Row[]>(`/admin/reports?status=${status}`), [status]);
  const update = async (id: string, next: string) => {
    await api.patch(`/admin/reports/${id}`, { status: next }).catch((e: Error) => alert(e.message));
    reload();
  };
  return (
    <div className="space-y-4">
      <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="حالة البلاغ">
        <option value="open">مفتوحة</option>
        <option value="resolved">اتحلت</option>
        <option value="dismissed">اترفضت</option>
      </select>
      {loading ? <Spinner /> : error ? <Alert>{error}</Alert> : !data!.length ? <Empty title="مفيش بلاغات هنا" /> : (
        <ul className="space-y-3">
          {data!.map((r) => (
            <li key={String(r.id)} className="card space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Link to={`/items/${r.listing_id}`} className="font-semibold text-navy-800 hover:underline">{r.listing_title}</Link>
                <StatusBadge status={String(r.listing_status)} kind="listing" />
                <span className="ms-auto text-sm text-muted">{formatDate(String(r.created_at))} · {r.reporter_name}</span>
              </div>
              <p className="rounded-xl bg-sky-100/60 p-3 text-sm">{r.reason}</p>
              {status === "open" && (
                <div className="flex flex-wrap gap-2">
                  <Link to={`/items/${r.listing_id}`} className="btn-secondary py-2 text-sm">افتح الإعلان (للحذف)</Link>
                  <button className="btn-secondary py-2 text-sm" onClick={() => update(String(r.id), "resolved")}>اتحل</button>
                  <button className="btn-secondary py-2 text-sm" onClick={() => update(String(r.id), "dismissed")}>ارفض البلاغ</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SearchBox({ onSearch, placeholder }: { onSearch: (q: string) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSearch(q.trim()); }} className="flex max-w-md gap-2" role="search">
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label="البحث" />
      <button className="btn-primary">دوّر</button>
    </form>
  );
}

function Listings() {
  const [q, setQ] = useState("");
  const { data, error, loading } = useAsync(() => api.get<{ items: Row[]; total: number }>(`/admin/listings?q=${encodeURIComponent(q)}`), [q]);
  return (
    <div className="space-y-4">
      <SearchBox onSearch={setQ} placeholder="دوّر باسم الإعلان" />
      {loading ? <Spinner /> : error ? <Alert>{error}</Alert> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-sky-100/60 text-start text-navy-800">
              <tr><th className="p-3 text-start">الإعلان</th><th className="p-3 text-start">اللي نشره</th><th className="p-3 text-start">الحالة</th><th className="p-3 text-start">التاريخ</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data!.items.map((l) => (
                <tr key={String(l.id)}>
                  <td className="p-3"><Link to={`/items/${l.id}`} className="font-medium text-navy-800 hover:underline">{l.title}</Link></td>
                  <td className="p-3">{l.finder_name}</td>
                  <td className="p-3"><StatusBadge status={String(l.status)} kind="listing" /></td>
                  <td className="p-3 text-muted">{formatDate(String(l.created_at))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-sm text-muted">الإجمالي: {formatNumber(data!.total)}</p>
        </div>
      )}
    </div>
  );
}

const roleLabel: Record<string, string> = { student: "طالب", moderator: "مشرف", admin: "أدمن" };

function Users() {
  const me = useMe();
  const [q, setQ] = useState("");
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: Row[]; total: number }>(`/admin/users?q=${encodeURIComponent(q)}`), [q]);
  const toggle = async (u: Row) => {
    const suspend = Boolean(u.is_active);
    if (!confirm(suspend ? `إيقاف حساب ${u.full_name || u.email}؟` : "إعادة تفعيل الحساب؟")) return;
    await api.patch(`/admin/users/${u.id}`, { isActive: !suspend }).catch((e: Error) => alert(e.message));
    reload();
  };
  return (
    <div className="space-y-4">
      <SearchBox onSearch={setQ} placeholder="دوّر بالاسم أو البريد" />
      {loading ? <Spinner /> : error ? <Alert>{error}</Alert> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-sky-100/60 text-navy-800">
              <tr><th className="p-3 text-start">الاسم</th><th className="p-3 text-start">البريد</th><th className="p-3 text-start">الدور</th><th className="p-3 text-start">الحالة</th><th className="p-3" /></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data!.items.map((u) => (
                <tr key={String(u.id)}>
                  <td className="p-3 font-medium">{u.full_name || "—"}</td>
                  <td className="p-3"><span className="ltr">{u.email}</span></td>
                  <td className="p-3">{roleLabel[String(u.role)]}</td>
                  <td className="p-3">{u.is_active ? <span className="text-emerald-700">نشط</span> : <span className="text-red-700">موقوف</span>}</td>
                  <td className="p-3 text-end">
                    {me.role === "admin" && u.role !== "admin" && u.id !== me.id && (
                      <button className={u.is_active ? "btn-danger py-1.5 text-sm" : "btn-secondary py-1.5 text-sm"} onClick={() => toggle(u)}>
                        {u.is_active ? "إيقاف" : "تفعيل"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-sm text-muted">الإجمالي: {formatNumber(data!.total)}</p>
        </div>
      )}
    </div>
  );
}

function Lookups() {
  const { data, error, loading, reload } = useAsync(() => api.get<Meta>("/meta"), []);
  if (loading) return <Spinner />;
  if (error) return <Alert>{error}</Alert>;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <LookupList title="التصنيفات" kind="categories" items={data!.categories} onChange={reload} />
      <LookupList title="أماكن الجامعة" kind="locations" items={data!.locations} onChange={reload} />
    </div>
  );
}

function LookupList({ title, kind, items, onChange }: { title: string; kind: string; items: Meta["categories"]; onChange: () => void }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState("");
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      await api.post(`/admin/lookups/${kind}`, { slug, name });
      setName("");
      setSlug("");
      onChange();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const toggle = async (s: string, isActive: boolean) => {
    await api.patch(`/admin/lookups/${kind}/${s}`, { isActive: !isActive }).catch((e: Error) => alert(e.message));
    onChange();
  };
  return (
    <section className="card p-5">
      <h2 className="mb-3 text-lg font-bold text-navy-800">{title}</h2>
      <ul className="mb-4 divide-y divide-line">
        {items.map((i) => (
          <li key={i.slug} className="flex items-center gap-3 py-2">
            <span className={i.isActive ? "" : "text-muted line-through"}>{i.name}</span>
            <span className="ltr text-xs text-muted">{i.slug}</span>
            <button className="ms-auto text-sm text-navy-600 hover:underline" onClick={() => toggle(i.slug, i.isActive)}>
              {i.isActive ? "إخفاء" : "إظهار"}
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="space-y-3 border-t border-line pt-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="الاسم"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} /></Field>
          <Field label="معرّف بالإنجليزي" hint="حروف صغيرة وشرطة، مثل: main-library">
            <input className="input" dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} pattern="[a-z0-9-]{2,40}" required />
          </Field>
        </div>
        <button className="btn-primary">إضافة</button>
      </form>
    </section>
  );
}
