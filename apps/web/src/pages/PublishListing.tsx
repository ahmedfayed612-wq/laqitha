// Publish (or edit) a found item: draft first, then direct image uploads, then publish.
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { api, uploadFile, type Listing, type Meta } from "../lib/api";
import { cairoToday, formatDate, formatNumber } from "../lib/format";
import { Alert, Field, Icon, PageTitle, Spinner, useAsync } from "../components/ui";

const MAX_IMAGES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

// An image is either already stored (key) or a new local file waiting to upload.
type Img = { id: string; preview: string; key?: string; file?: File; progress?: number };

interface Form {
  title: string;
  category: string;
  description: string;
  location: string;
  foundAt: string;
}

export default function PublishListing() {
  const { id: editId } = useParams();
  const navigate = useNavigate();
  const meta = useAsync(() => api.get<Meta>("/meta"), []);
  const [form, setForm] = useState<Form>({ title: "", category: "", description: "", location: "", foundAt: cairoToday() });
  const [images, setImages] = useState<Img[]>([]);
  const [listingId, setListingId] = useState<string | undefined>(editId);
  const [step, setStep] = useState<"form" | "preview">("form");
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "images", string>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  const [wasPublished, setWasPublished] = useState(false);

  // Edit mode: load the existing listing.
  useEffect(() => {
    if (!editId) return;
    api
      .get<Listing & { imageKeys?: string[] }>(`/listings/${editId}`)
      .then((l) => {
        if (!l.isOwner) return navigate(`/items/${editId}`, { replace: true });
        setForm({ title: l.title, category: l.category, description: l.description, location: l.location, foundAt: l.foundAt });
        setImages((l.imageKeys ?? []).map((key, i) => ({ id: key, key, preview: l.images[i] })));
        setWasPublished(l.status === "published");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoadingEdit(false));
  }, [editId, navigate]);

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const next = [...images];
    let problem = "";
    for (const file of Array.from(files)) {
      if (next.length >= MAX_IMAGES) problem = "مسموح بأربع صور بحد أقصى";
      else if (!TYPES.includes(file.type)) problem = "الصور المسموحة: JPG أو PNG أو WebP بس";
      else if (file.size > MAX_BYTES) problem = "كل صورة لازم تكون أقل من ٥ ميجا";
      else next.push({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) });
    }
    setImages(next);
    setErrors((er) => ({ ...er, images: problem }));
  };

  const removeImage = (id: string) => setImages((imgs) => imgs.filter((i) => i.id !== id));

  const validate = () => {
    const er: typeof errors = {};
    if (form.title.trim().length < 3) er.title = "اكتب اسم واضح للحاجة (٣ حروف على الأقل)";
    if (!form.category) er.category = "اختار التصنيف";
    if (!form.location) er.location = "اختار المكان";
    if (!form.foundAt) er.foundAt = "اختار التاريخ";
    else if (form.foundAt > cairoToday()) er.foundAt = "التاريخ مينفعش يكون في المستقبل";
    if (images.length === 0) er.images = "ضيف صورة واحدة على الأقل";
    setErrors(er);
    return Object.keys(er).length === 0;
  };

  const toPreview = (e: FormEvent) => {
    e.preventDefault();
    if (validate()) setStep("preview");
  };

  const publish = async () => {
    setBusy(true);
    setError("");
    try {
      const fields = { ...form, title: form.title.trim(), description: form.description.trim() };
      // 1) Create the draft (or update the fields of an existing one).
      let id = listingId;
      if (!id) {
        const { data } = await api.post<{ id: string }>("/listings", fields);
        id = data.id;
        setListingId(id);
      } else {
        // Drop removed images first so the server's 4-image limit counts only the ones kept.
        await api.patch(`/listings/${id}`, { ...fields, imageKeys: images.filter((i) => i.key).map((i) => i.key) });
      }
      // 2) Upload new images directly to storage with presigned URLs.
      const keys: string[] = [];
      for (const img of images) {
        if (img.key) {
          keys.push(img.key);
          continue;
        }
        const file = img.file!;
        const { data } = await api.post<{ key: string; uploadUrl: string }>(`/listings/${id}/upload-url`, { contentType: file.type, size: file.size });
        await uploadFile(data.uploadUrl, file, (p) => setImages((imgs) => imgs.map((i) => (i.id === img.id ? { ...i, progress: p } : i))));
        img.key = data.key;
        keys.push(data.key);
        setImages((imgs) => imgs.map((i) => (i.id === img.id ? { ...i, key: data.key, progress: 100 } : i)));
        // Save after each upload so the server's image count stays accurate if a later one fails.
        await api.patch(`/listings/${id}`, { imageKeys: keys });
      }
      await api.patch(`/listings/${id}`, { imageKeys: keys });
      // 3) Publish (new listings / drafts only).
      if (!wasPublished) await api.post(`/listings/${id}/publish`);
      navigate(`/items/${id}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error && e.message !== "upload" ? e.message : "رفع الصورة فشل، اتأكد من الإنترنت وجرّب تاني");
      setBusy(false);
    }
  };

  if (meta.loading || loadingEdit) return <Spinner />;
  const categoryName = meta.data?.categories.find((c) => c.slug === form.category)?.name;
  const locationName = meta.data?.locations.find((l) => l.slug === form.location)?.name;

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle
        title={editId ? "تعديل الإعلان" : "بلّغ عن حاجة لقيتها"}
        subtitle={step === "form" ? "شكرًا إنك بتساعد حد يرجّع حاجته. اكتب التفاصيل اللي تساعد صاحبها يعرفها." : "راجع الإعلان قبل النشر"}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      {step === "form" ? (
        <form onSubmit={toPreview} className="card space-y-5 p-5 sm:p-6" noValidate>
          <Field label="اسم الحاجة" error={errors.title}>
            <input className="input" value={form.title} onChange={set("title")} maxLength={80} placeholder="مثلًا: محفظة جلد كحلي" />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="التصنيف" error={errors.category}>
              <select className="input" value={form.category} onChange={set("category")}>
                <option value="">اختار التصنيف</option>
                {meta.data?.categories.filter((c) => c.isActive).map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="مكان العثور عليها" error={errors.location}>
              <select className="input" value={form.location} onChange={set("location")}>
                <option value="">اختار المكان</option>
                {meta.data?.locations.filter((l) => l.isActive).map((l) => <option key={l.slug} value={l.slug}>{l.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="تاريخ العثور عليها" error={errors.foundAt}>
            <input type="date" className="input" value={form.foundAt} max={cairoToday()} onChange={set("foundAt")} />
          </Field>
          <Field label="الوصف" hint="متكتبش تفاصيل سرية (زي اللي جوه المحفظة)؛ دي اللي صاحبها هيثبت بيها ملكيته.">
            <textarea className="input min-h-28" value={form.description} onChange={set("description")} maxLength={1000} />
          </Field>

          <div>
            <span className="label">الصور ({formatNumber(images.length)} من {formatNumber(MAX_IMAGES)})</span>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {images.map((img) => (
                <div key={img.id} className="relative aspect-square overflow-hidden rounded-xl border border-line bg-sky-100">
                  <img src={img.preview} alt="" className="size-full object-cover" />
                  <button type="button" onClick={() => removeImage(img.id)} className="absolute end-1.5 top-1.5 rounded-full bg-white/90 p-1 text-red-700 shadow" aria-label="شيل الصورة">
                    <Icon name="close" className="size-4" />
                  </button>
                </div>
              ))}
              {images.length < MAX_IMAGES && (
                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sky-300 bg-sky-100/50 text-navy-600 hover:bg-sky-100">
                  <Icon name="image" className="size-7" />
                  <span className="text-sm font-medium">ضيف صور</span>
                  <input type="file" accept={TYPES.join(",")} multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                </label>
              )}
            </div>
            <p className={`mt-1.5 text-sm ${errors.images ? "text-red-700" : "text-muted"}`}>{errors.images || "JPG أو PNG أو WebP، أقل من ٥ ميجا للصورة"}</p>
          </div>

          <button className="btn-primary w-full">معاينة قبل النشر</button>
        </form>
      ) : (
        <div className="space-y-5">
          <div className="card overflow-hidden">
            <div className="grid grid-cols-4 gap-1 bg-sky-100">
              {images.map((img) => (
                <div key={img.id} className="relative aspect-square">
                  <img src={img.preview} alt="" className="size-full object-cover" />
                  {img.progress !== undefined && img.progress < 100 && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/70">
                      <div className="h-full bg-navy-800 transition-all" style={{ width: `${img.progress}%` }} />
                    </div>
                  )}
                  {img.progress === 100 && <span className="absolute end-1 top-1 rounded-full bg-emerald-600 p-0.5 text-white"><Icon name="check" className="size-3.5" /></span>}
                </div>
              ))}
            </div>
            <div className="space-y-2 p-5">
              <h2 className="text-2xl font-bold text-navy-800">{form.title}</h2>
              <p className="text-muted">{categoryName} · {locationName} · {formatDate(form.foundAt)}</p>
              {form.description && <p className="whitespace-pre-line">{form.description}</p>}
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={publish} className="btn-primary flex-1" disabled={busy}>
              {busy ? "جاري النشر…" : editId && wasPublished ? "حفظ التعديلات" : "انشر الإعلان"}
            </button>
            <button onClick={() => setStep("form")} className="btn-secondary" disabled={busy}>
              رجوع للتعديل
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
