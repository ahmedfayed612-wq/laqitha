import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMe } from "../App";
import { api, type Listing } from "../lib/api";
import { claimStatusLabel, formatDate } from "../lib/format";
import { Alert, Field, Icon, Modal, Spinner, StatusBadge, useAsync } from "../components/ui";

// The four claim questions are combined into the single private `evidence` field.
const CLAIM_QUESTIONS = [
  { key: "how", label: "إزاي عرفت إنها حاجتك؟", placeholder: "مثلًا: ضاعت مني يوم الاتنين بعد محاضرة الساعة ١٠" },
  { key: "marks", label: "علامات مميزة", placeholder: "لون، خدش، ستيكر، حاجة مكتوبة عليها…" },
  { key: "private", label: "معلومة خاصة محدش يعرفها غيرك", placeholder: "مثلًا: إيه اللي جوه المحفظة، أو خلفية الموبايل" },
  { key: "extra", label: "أي إثبات تاني (اختياري)", placeholder: "صورة قديمة ليها، فاتورة، إلخ" },
] as const;

function ClaimForm({ listing, onDone }: { listing: Listing; onDone: (msg: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const evidence = CLAIM_QUESTIONS.filter((q) => values[q.key]?.trim())
      .map((q) => `${q.label}\n${values[q.key].trim()}`)
      .join("\n\n");
    if ((values.how ?? "").trim().length < 5 || (values.private ?? "").trim().length < 5)
      return setError("جاوب على السؤال الأول وسؤال المعلومة الخاصة عشان صاحب الإعلان يقدر يتأكد");
    setBusy(true);
    setError("");
    try {
      const { message } = await api.post(`/listings/${listing.id}/claims`, { evidence });
      onDone(message);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Alert tone="info">إجاباتك سرية: صاحب الإعلان بس هو اللي هيشوفها عشان يتأكد إنها حاجتك.</Alert>
      {error && <Alert>{error}</Alert>}
      {CLAIM_QUESTIONS.map((q) => (
        <Field key={q.key} label={q.label}>
          <textarea
            className="input min-h-20"
            placeholder={q.placeholder}
            maxLength={450}
            value={values[q.key] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [q.key]: e.target.value }))}
          />
        </Field>
      ))}
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "جاري الإرسال…" : "ابعت المطالبة"}
      </button>
    </form>
  );
}

function ReportForm({ listingId, onDone }: { listingId: string; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const { message } = await api.post("/reports", { listingId, reason });
      onDone(message);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <Field label="إيه المشكلة في الإعلان ده؟">
        <textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required />
      </Field>
      <button className="btn-primary w-full">ابعت البلاغ</button>
    </form>
  );
}

export default function ListingDetails() {
  const { id } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const { data: listing, error, loading, reload } = useAsync(() => api.get<Listing>(`/listings/${id}`), [id]);
  const [active, setActive] = useState(0);
  const [modal, setModal] = useState<"claim" | "report" | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  if (loading) return <Spinner />;
  if (error || !listing) return <Alert>{error}</Alert>;

  const finish = (msg: string) => {
    setModal(null);
    setNotice(msg);
    reload();
  };
  const removeListing = async () => {
    const staffRemoval = !listing.isOwner;
    if (!confirm(staffRemoval ? "متأكد إنك عايز تحذف الإعلان ده لأنه مخالف؟" : "متأكد إنك عايز تشيل الإعلان؟")) return;
    try {
      await api.del(`/listings/${listing.id}`);
      navigate(staffRemoval ? "/admin" : "/account");
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-800">
        <Icon name="back" className="size-4" /> رجوع
      </button>
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {actionError && <div className="mb-4"><Alert>{actionError}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        {/* Gallery */}
        <div>
          <div className="card aspect-[4/3] overflow-hidden bg-sky-100">
            {listing.images[active] ? (
              <img src={listing.images[active]} alt={listing.title} className="size-full object-contain" />
            ) : (
              <div className="grid size-full place-items-center text-sky-500"><Icon name="image" className="size-14" /></div>
            )}
          </div>
          {listing.images.length > 1 && (
            <div className="mt-3 flex gap-2">
              {listing.images.map((src, i) => (
                <button key={src} onClick={() => setActive(i)} className={`size-20 overflow-hidden rounded-xl border-2 ${i === active ? "border-navy-800" : "border-transparent"}`} aria-label={`صورة ${i + 1}`}>
                  <img src={src} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Info + actions */}
        <div className="space-y-5">
          <div>
            <StatusBadge status={listing.status} kind="listing" />
            <h1 className="mt-2 text-3xl font-bold text-navy-800">{listing.title}</h1>
          </div>
          <dl className="card divide-y divide-line">
            {[
              ["tag", "التصنيف", listing.categoryName],
              ["pin", "مكان العثور عليها", listing.locationName],
              ["calendar", "تاريخ العثور عليها", formatDate(listing.foundAt)],
            ].map(([icon, label, value]) => (
              <div key={label} className="flex items-center gap-3 px-4 py-3">
                <Icon name={icon} className="size-5 text-sky-500" />
                <dt className="text-muted">{label}</dt>
                <dd className="ms-auto font-medium text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          {listing.description && (
            <div>
              <h2 className="mb-1 font-semibold text-navy-800">الوصف</h2>
              <p className="whitespace-pre-line text-ink">{listing.description}</p>
            </div>
          )}

          {listing.isOwner ? (
            <div className="space-y-3">
              <Alert tone="info">ده إعلانك. هتلاقي المطالبات عليه في حسابك.</Alert>
              <div className="flex flex-wrap gap-2">
                <Link to="/account?tab=incoming" className="btn-primary">المطالبات الواردة</Link>
                {(listing.status === "draft" || listing.status === "published") && (
                  <>
                    <Link to={`/items/${listing.id}/edit`} className="btn-secondary">تعديل</Link>
                    <button onClick={removeListing} className="btn-danger">شيل الإعلان</button>
                  </>
                )}
              </div>
            </div>
          ) : listing.canClaim ? (
            <button onClick={() => setModal("claim")} className="btn-primary w-full py-4 text-lg">
              دي حاجتي
            </button>
          ) : listing.myClaimStatus ? (
            <Alert tone="info">
              مطالبتك على الحاجة دي: <strong>{claimStatusLabel[listing.myClaimStatus]}</strong>.{" "}
              <Link to="/account?tab=outgoing" className="font-semibold underline">تابعها من حسابك</Link>
            </Alert>
          ) : listing.status === "reserved" ? (
            <Alert tone="info">الحاجة دي محجوزة لصاحبها وفي انتظار التسليم.</Alert>
          ) : listing.status === "returned" ? (
            <Alert tone="success">الحاجة دي رجعت لصاحبها بالفعل.</Alert>
          ) : null}

          <div className="flex flex-wrap gap-4 border-t border-line pt-4 text-sm">
            {!listing.isOwner && (
              <button onClick={() => setModal("report")} className="inline-flex items-center gap-1.5 text-muted hover:text-red-700">
                <Icon name="flag" className="size-4" /> بلّغ عن الإعلان
              </button>
            )}
            {!listing.isOwner && me.role !== "student" && listing.status !== "removed" && listing.status !== "returned" && (
              <button onClick={removeListing} className="inline-flex items-center gap-1.5 text-red-700 hover:underline">
                <Icon name="trash" className="size-4" /> حذف الإعلان (إشراف)
              </button>
            )}
          </div>
        </div>
      </div>

      <Modal open={modal === "claim"} onClose={() => setModal(null)} title="دي حاجتي">
        <ClaimForm listing={listing} onDone={finish} />
      </Modal>
      <Modal open={modal === "report"} onClose={() => setModal(null)} title="بلّغ عن الإعلان">
        <ReportForm listingId={listing.id} onDone={finish} />
      </Modal>
    </div>
  );
}
