// The one place that talks to the C++ API.
import { getAccessToken } from "./auth";

const BASE = import.meta.env.VITE_API_BASE_URL as string;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

async function request<T>(method: Method, path: string, body?: unknown): Promise<{ data: T; message: string }> {
  const token = await getAccessToken();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "مش قادرين نوصل للسيرفر، اتأكد من الإنترنت وجرّب تاني");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new ApiError(res.status, json?.message || "حصلت مشكلة، جرّب تاني");
  return { data: json.data as T, message: json.message as string };
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path).then((r) => r.data),
  post: <T = unknown>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  patch: <T = unknown>(path: string, body: unknown = {}) => request<T>("PATCH", path, body),
  del: <T = unknown>(path: string) => request<T>("DELETE", path),
};

// Upload straight to the private bucket with the presigned URL from the API, with progress.
export function uploadFile(url: string, file: File, onProgress: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("upload")));
    xhr.onerror = () => reject(new Error("upload"));
    xhr.send(file);
  });
}

// ---------------------------------------------------------------- shared types
export type Role = "student" | "moderator" | "admin";
export interface Me {
  id: string;
  email: string;
  fullName: string;
  faculty: string;
  role: Role;
}
export interface Lookup {
  slug: string;
  name: string;
  isActive: boolean;
}
export interface Meta {
  categories: Lookup[];
  locations: Lookup[];
}
export type ListingStatus = "draft" | "published" | "reserved" | "returned" | "archived" | "removed";
export interface Listing {
  id: string;
  title: string;
  description: string;
  category: string;
  categoryName: string;
  location: string;
  locationName: string;
  foundAt: string;
  createdAt: string;
  status: ListingStatus;
  images: string[];
  isOwner?: boolean;
  canClaim?: boolean;
  myClaimStatus?: ClaimStatus | null;
}
export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}
export type ClaimStatus = "pending" | "approved" | "rejected" | "withdrawn" | "completed";
export interface Claim {
  id: string;
  status: ClaimStatus;
  listingId: string;
  listingTitle: string;
  listingStatus: ListingStatus;
  images: string[];
  otherName: string;
  otherEmail?: string;
  evidence?: string;
  finderConfirmed: boolean;
  claimantConfirmed: boolean;
  createdAt: string;
}
export interface Notification {
  id: string;
  type: string;
  message: string;
  listing_id: string | null;
  claim_id: string | null;
  is_read: boolean;
  created_at: string;
}
