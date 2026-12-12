import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { api, type Listing, type Meta, type Page } from "../lib/api";
import { formatNumber } from "../lib/format";
import ListingCard from "../components/ListingCard";
import { Alert, Empty, Icon, PageTitle, Spinner, useAsync } from "../components/ui";

const FILTERS = ["q", "category", "location", "from", "to"] as const;

export default function Browse() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const page = Math.max(1, Number(params.get("page")) || 1);
  const meta = useAsync(() => api.get<Meta>("/meta"), []);

  const query = new URLSearchParams();
  FILTERS.forEach((k) => params.get(k) && query.set(k, params.get(k)!));
  query.set("page", String(page));
  query.set("limit", "12");
  const listings = useAsync(() => api.get<Page<Listing>>(`/listings?${query}`), [query.toString()]);

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };
  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    setFilter("q", q.trim());
  };
  const goToPage = (p: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    setParams(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const hasFilters = FILTERS.some((k) => params.get(k));
  const totalPages = listings.data ? Math.max(1, Math.ceil(listings.data.total / listings.data.limit)) : 1;

  return (
    <div>
      <PageTitle title="الحاجات اللي اتلقت" subtitle="دوّر بالاسم أو فلتر بالتصنيف والمكان والتاريخ" />

      <div className="card mb-6 space-y-4 p-4">
        <form onSubmit={submitSearch} className="flex gap-2" role="search">
          <div className="relative flex-1">
            <Icon name="search" className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted" />
            <input className="input ps-10" placeholder="اسم الحاجة أو وصفها" value={q} onChange={(e) => setQ(e.target.value)} aria-label="البحث" />
          </div>
          <button className="btn-primary">دوّر</button>
        </form>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <select className="input" value={params.get("category") ?? ""} onChange={(e) => setFilter("category", e.target.value)} aria-label="التصنيف">
            <option value="">كل التصنيفات</option>
            {meta.data?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
          </select>
          <select className="input" value={params.get("location") ?? ""} onChange={(e) => setFilter("location", e.target.value)} aria-label="المكان">
            <option value="">كل الأماكن</option>
            {meta.data?.locations.map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
          </select>
          <label className="block">
            <span className="sr-only">من تاريخ</span>
            <input type="date" className="input" value={params.get("from") ?? ""} onChange={(e) => setFilter("from", e.target.value)} title="من تاريخ" />
          </label>
          <label className="block">
            <span className="sr-only">إلى تاريخ</span>
            <input type="date" className="input" value={params.get("to") ?? ""} onChange={(e) => setFilter("to", e.target.value)} title="إلى تاريخ" />
          </label>
        </div>
        {hasFilters && (
          <button
            onClick={() => {
              setQ("");
              setParams(new URLSearchParams());
            }}
            className="text-sm font-medium text-navy-600 hover:underline"
          >
            امسح الفلاتر
          </button>
        )}
      </div>

      {listings.loading ? (
        <Spinner />
      ) : listings.error ? (
        <Alert>{listings.error}</Alert>
      ) : listings.data!.items.length === 0 ? (
        <Empty title="مفيش نتايج" text={hasFilters ? "جرّب كلمة تانية أو شيل بعض الفلاتر." : "مفيش حاجات منشورة لسه."} />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">{formatNumber(listings.data!.total)} نتيجة</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listings.data!.items.map((l) => <ListingCard key={l.id} listing={l} />)}
          </div>
          {totalPages > 1 && (
            <nav className="mt-8 flex items-center justify-center gap-3" aria-label="الصفحات">
              <button className="btn-secondary" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                السابق
              </button>
              <span className="text-muted">
                صفحة {formatNumber(page)} من {formatNumber(totalPages)}
              </span>
              <button className="btn-secondary" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>
                التالي
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
