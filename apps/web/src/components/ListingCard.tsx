import { Link } from "react-router";
import type { Listing } from "../lib/api";
import { formatDate } from "../lib/format";
import { Icon, StatusBadge } from "./ui";

export default function ListingCard({ listing }: { listing: Listing }) {
  return (
    <Link to={`/items/${listing.id}`} className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="relative aspect-[4/3] bg-sky-100">
        {listing.images[0] ? (
          <img src={listing.images[0]} alt={listing.title} loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-sky-500">
            <Icon name="image" className="size-10" />
          </div>
        )}
        <span className="absolute start-3 top-3">
          <StatusBadge status={listing.status} kind="listing" />
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="line-clamp-1 text-lg font-semibold text-navy-800 group-hover:text-navy-600">{listing.title}</h3>
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <Icon name="tag" className="size-4 shrink-0" /> {listing.categoryName}
        </p>
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <Icon name="pin" className="size-4 shrink-0" /> <span className="line-clamp-1">{listing.locationName}</span>
        </p>
        <p className="mt-auto flex items-center gap-1.5 text-sm text-muted">
          <Icon name="calendar" className="size-4 shrink-0" /> اتلقت يوم {formatDate(listing.foundAt)}
        </p>
      </div>
    </Link>
  );
}
