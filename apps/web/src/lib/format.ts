// Arabic (Egypt) formatting and status labels.
import type { ClaimStatus, ListingStatus } from "./api";

const TZ = "Africa/Cairo";

export function formatDate(value: string): string {
  // Plain dates (YYYY-MM-DD) are calendar days: format them at noon to avoid timezone shifts.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + "T12:00:00") : parseTs(value);
  if (isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", year: "numeric", timeZone: TZ }).format(d);
}

export function timeAgo(value: string): string {
  const d = parseTs(value);
  const diff = (d.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("ar-EG", { numeric: "auto" });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"], [3600, "minute"], [86400, "hour"], [604800, "day"], [2629800, "week"], [31557600, "month"],
  ];
  for (let i = 0; i < steps.length; i++) {
    const [limit, unit] = steps[i];
    if (Math.abs(diff) < limit) {
      const size = i === 0 ? 1 : steps[i - 1][0];
      return rtf.format(Math.round(diff / size), unit);
    }
  }
  return formatDate(value);
}

export const formatNumber = (n: number) => new Intl.NumberFormat("ar-EG").format(n);

/** Today's date in Cairo as YYYY-MM-DD (for date inputs). */
export function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export const listingStatusLabel: Record<ListingStatus, string> = {
  draft: "مسودة",
  published: "متاحة",
  reserved: "محجوزة لصاحبها",
  returned: "رجعت لصاحبها",
  archived: "مؤرشفة",
  removed: "محذوفة",
};

export const claimStatusLabel: Record<ClaimStatus, string> = {
  pending: "قيد المراجعة",
  approved: "اتقبلت",
  rejected: "اترفضت",
  withdrawn: "اتسحبت",
  completed: "اتسلمت",
};

export const statusTone: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700",
  published: "bg-emerald-50 text-emerald-700",
  reserved: "bg-amber-50 text-amber-800",
  returned: "bg-sky-100 text-navy-700",
  archived: "bg-slate-100 text-slate-600",
  removed: "bg-red-50 text-red-700",
  pending: "bg-amber-50 text-amber-800",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-red-50 text-red-700",
  withdrawn: "bg-slate-100 text-slate-600",
  completed: "bg-sky-100 text-navy-700",
};

/** Postgres timestamps ("2026-12-12 15:40:52.1+00") -> Date, in a way every browser accepts. */
function parseTs(value: string): Date {
  return new Date(value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
}
