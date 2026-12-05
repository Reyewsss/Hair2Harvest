// frontend/src/features/suppliers/data/suppliers-data.ts
import {
  TODAY,
  addDays,
  formatDate,
  formatTime,
} from "@/features/inventory/data/inventory-data";

export type SupplierStatus = "candidate" | "enrolled";
export type PickupFrequency = "nightly" | "twice-weekly" | "weekly";
export type HairType = "treated" | "untreated";
export type ContaminationGrade = "A" | "B" | "C" | "D";

export interface SupplierPickup {
  id: string;
  date: string;
  collector: string;
  sacks: number;
  grade: ContaminationGrade;
}

export interface SupplierInput {
  shopName: string;
  firstName: string;
  lastName: string;
  // 👇 Kept for backward compatibility with records that don't have firstName/lastName
  ownerName: string;
  email: string;
  phone: string;
  barangay: string;
  street: string;
  unit?: string;
  lat?: number;
  lng?: number;
  /** No exact location found; the pin is the barangay centre. */
  pinApproximate?: boolean;
  frequency: PickupFrequency;
  windowStart: string;
  windowEnd: string;
  accessNotes: string;
  consentParticipate: boolean;
  consentPhotos: boolean;
  consentDate: string;
  consentDocument?: string;
  registrationSource?: "admin" | "self" | "web";
  consentAgreedBy?: string;
}

export interface Supplier extends SupplierInput {
  id: string;
  status: SupplierStatus;
  hairType: HairType;
  history: SupplierPickup[];
  lastReminder?: { at: string; message: string };
  /** Backend review state: web sign-ups wait as "pending" until an admin approves. */
  review?: "pending" | "approved" | "rejected";
  remarks?: string;
  registeredAt?: string;
  archivedAt?: string;
}

export type NewPickupInput = Omit<SupplierPickup, "id">;

/* ---------- Options ---------- */

export const frequencyOptions: { value: PickupFrequency; label: string }[] = [
  { value: "nightly", label: "Nightly" },
  { value: "twice-weekly", label: "Twice Weekly" },
  { value: "weekly", label: "Weekly" },
];

export const statusOptions: { value: SupplierStatus; label: string }[] = [
  { value: "enrolled", label: "Enrolled" },
  { value: "candidate", label: "Candidate" },
];

export const contaminationGrades: {
  value: ContaminationGrade;
  label: string;
}[] = [
  { value: "A", label: "A · Clean" },
  { value: "B", label: "B · Minor" },
  { value: "C", label: "C · Moderate" },
  { value: "D", label: "D · Heavy" },
];

export const sampleCollectors = ["Paolo Cruz", "Ana Dizon", "Bea Lim"];

/* ---------- Helpers ---------- */

export const frequencyLabel = (f: PickupFrequency) =>
  frequencyOptions.find((o) => o.value === f)?.label ?? f;

export const statusFromConsent = (
  consentParticipate: boolean,
): SupplierStatus => (consentParticipate ? "enrolled" : "candidate");

export const windowLabel = (
  s: Pick<SupplierInput, "windowStart" | "windowEnd">,
) => `${formatTime(s.windowStart)} – ${formatTime(s.windowEnd)}`;

export const hasPin = (s: Pick<SupplierInput, "lat" | "lng">) =>
  Number.isFinite(s.lat) && Number.isFinite(s.lng);

// Barangay-centre fallback the backend used when it couldn't place an address.
const FALLBACK_PIN = { lat: 14.7289, lng: 121.0375 };
export const isFallbackPin = (lat?: number, lng?: number) =>
  lat !== undefined &&
  lng !== undefined &&
  Math.abs(lat - FALLBACK_PIN.lat) < 1e-6 &&
  Math.abs(lng - FALLBACK_PIN.lng) < 1e-6;

/** Formats the split address for display */
export const formatAddress = (
  s: Pick<SupplierInput, "street" | "unit" | "barangay">,
) => [s.unit, s.street, s.barangay].filter(Boolean).join(", ");

/** Gets the display name safely, falling back to ownerName if firstName is empty */
export const displayName = (
  s: Pick<SupplierInput, "firstName" | "lastName" | "ownerName">,
) => {
  const full = `${s.firstName || ""} ${s.lastName || ""}`.trim();
  return full || s.ownerName || "Unknown Owner";
};

export function nextPickupDate(s: Supplier): string | null {
  if (s.status !== "enrolled") return null;
  const step =
    s.frequency === "nightly" ? 1 : s.frequency === "twice-weekly" ? 3 : 7;
  const next = addDays(s.history[0]?.date ?? TODAY, step);
  return next < TODAY ? TODAY : next;
}

export const nextPickupLabel = (s: Supplier) => {
  const next = nextPickupDate(s);
  return next ? `${formatDate(next)}, ${windowLabel(s)}` : "Not scheduled yet";
};

export function historySummary(history: SupplierPickup[]) {
  return {
    pickups: history.length,
    sacks: history.reduce((sum, p) => sum + p.sacks, 0),
  };
}

export const defaultReminderMessage = (s: Supplier) => {
  const next = nextPickupDate(s);
  const when = next ? `${formatDate(next)} between ${windowLabel(s)}` : "soon";
  // 👇 Use firstName instead of ownerName (with fallback)
  const firstName = s.firstName || s.ownerName?.split(" ")[0] || "there";
  return `Hi ${firstName}, this is a reminder from Hair2Harvest: the next hair pickup at ${s.shopName} is on ${when}. Please have your sacks ready. Thank you!`;
};

/** A box around the Philippines: [south-west, north-east] as [lat, lng]. Maps can't leave it. */
export const PH_BOUNDS: [[number, number], [number, number]] = [
  [4.2, 116.7],
  [21.3, 127.0],
];

export const inPhilippines = (lat: number, lng: number) =>
  lat >= PH_BOUNDS[0][0] && lat <= PH_BOUNDS[1][0] && lng >= PH_BOUNDS[0][1] && lng <= PH_BOUNDS[1][1];
