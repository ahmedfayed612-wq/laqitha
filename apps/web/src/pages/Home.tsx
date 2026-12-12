import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMe } from "../App";
import { api, type Listing, type Meta, type Page } from "../lib/api";
import ListingCard from "../components/ListingCard";
import { Alert, Empty, Icon, Spinner, useAsync } from "../components/ui";

export default function Home() {
  const me = useMe();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const meta = useAsync(() => api.get<Meta>("/meta"), []);
  const recent = useAsync(() => api.get<Page<Listing>>("/listings?limit=8"), []);

  const search = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/items${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`);
  };
  const firstName = me.fullName.split(" ")[0];

  return (
    <div className="space-y-10">
      {/* Hero: welcome, search, main action */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-bl from-sky-200 via-sky-100 to-white px-5 py-8 sm:px-10 sm:py-12">
        <div className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
          <div>
            <p className="font-medium text-navy-600">{firstName ? `أهلًا يا ${firstName}` : "أهلًا بيك"}</p>
            <h1 className="mt-2 text-3xl font-bold leading-tight text-navy-800 sm:text-4xl">أهلًا بك في لقيتها</h1>
            <p className="mt-2 text-lg text-muted">خلّينا نساعدك تلاقي مفقودك، أو ترجّع حاجة لقيتها لصاحبها.</p>
            <form onSubmit={search} className="mt-6 flex max-w-xl items-center gap-2 rounded-2xl border border-line bg-white p-1.5 shadow-sm" role="search">
              <Icon name="search" className="ms-3 size-5 shrink-0 text-muted" />
              <input
                className="min-w-0 flex-1 bg-transparent px-1 py-2.5 text-base focus:outline-none"
                placeholder="دوّر على حاجة ضايعة… محفظة، مفاتيح، كارنيه"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="البحث"
              />
              <button className="btn-primary px-4 py-2.5">دوّر</button>
            </form>
            <Link to="/items/new" className="btn-secondary mt-4 border-navy-800/20">
              <Icon name="plus" /> بلّغ عن حاجة لقيتها
            </Link>
          </div>
          <img src="/brand/logo-official.jpg" alt="" className="hidden w-64 rounded-3xl mix-blend-multiply md:block" />
        </div>
      </section>

      {/* Categories + locations as quick filters */}
      {meta.data && (
        <section className="space-y-5">
          <div>
            <h2 className="mb-3 text-xl font-bold text-navy-800">التصنيفات</h2>
            <div className="flex flex-wrap gap-2">
              {meta.data.categories.filter((c) => c.isActive).map((c) => (
                <Link key={c.slug} to={`/items?category=${c.slug}`} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-navy-800 hover:border-sky-500 hover:bg-sky-100">
                  {c.name}
                </Link>
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-3 text-xl font-bold text-navy-800">أماكن في الجامعة</h2>
            <div className="flex flex-wrap gap-2">
              {meta.data.locations.filter((l) => l.isActive).map((l) => (
                <Link key={l.slug} to={`/items?location=${l.slug}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm text-muted hover:border-sky-500 hover:text-navy-800">
                  <Icon name="pin" className="size-4" /> {l.name}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Recently found */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold text-navy-800">اتلقت مؤخرًا</h2>
          <Link to="/items" className="text-sm font-medium text-navy-600 hover:underline">
            شوف الكل
          </Link>
        </div>
        {recent.loading ? (
          <Spinner />
        ) : recent.error ? (
          <Alert>{recent.error}</Alert>
        ) : recent.data!.items.length === 0 ? (
          <Empty title="مفيش حاجات منشورة لسه" text="لو لقيت حاجة في الجامعة، كن أول واحد يبلّغ عنها." action={<Link to="/items/new" className="btn-primary">بلّغ عن حاجة لقيتها</Link>} />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {recent.data!.items.map((l) => <ListingCard key={l.id} listing={l} />)}
          </div>
        )}
      </section>
    </div>
  );
}
