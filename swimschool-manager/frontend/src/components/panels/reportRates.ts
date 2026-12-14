import type { FacilityItem } from "../../types/api";

export type MonthPeriod = "full" | "first_half" | "second_half";
export type FacilityTier = "A" | "B";

export const INDIVIDUAL_LESSON_RATE = 50;

export const POLISH_MONTHS = [
  { value: 1, label: "Styczeń" },
  { value: 2, label: "Luty" },
  { value: 3, label: "Marzec" },
  { value: 4, label: "Kwiecień" },
  { value: 5, label: "Maj" },
  { value: 6, label: "Czerwiec" },
  { value: 7, label: "Lipiec" },
  { value: 8, label: "Sierpień" },
  { value: 9, label: "Wrzesień" },
  { value: 10, label: "Październik" },
  { value: 11, label: "Listopad" },
  { value: 12, label: "Grudzień" },
] as const;

export const GROUP_RATE_ROWS = [
  { label: "1", rateA: 50, rateB: 50 },
  { label: "2", rateA: 55, rateB: 55 },
  { label: "3", rateA: 60, rateB: 60 },
  { label: "4", rateA: 70, rateB: 65 },
  { label: "5", rateA: 75, rateB: 70 },
  { label: "6", rateA: 80, rateB: 75 },
  { label: "7", rateA: 80, rateB: 75 },
  { label: "8+", rateA: 85, rateB: 80 },
] as const;

export function getGroupModuleRate(
  attendeeCount: number,
  tier: FacilityTier
): number {
  if (attendeeCount <= 0) return 0;
  if (attendeeCount === 1) return 50;
  if (attendeeCount === 2) return 55;
  if (attendeeCount === 3) return 60;
  if (attendeeCount === 4) return tier === "A" ? 70 : 65;
  if (attendeeCount === 5) return tier === "A" ? 75 : 70;
  if (attendeeCount === 6) return tier === "A" ? 80 : 75;
  if (attendeeCount === 7) return tier === "A" ? 80 : 75;
  return tier === "A" ? 85 : 80;
}

export function formatPLN(amount: number): string {
  return `${amount.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function isDateInPeriod(
  date: Date,
  year: number,
  month: number,
  period: MonthPeriod
): boolean {
  if (date.getFullYear() !== year || date.getMonth() + 1 !== month) {
    return false;
  }
  const day = date.getDate();
  if (period === "first_half") return day >= 1 && day <= 15;
  if (period === "second_half") return day >= 16;
  return true;
}

export function formatPeriodRange(
  year: number,
  month: number,
  period: MonthPeriod
): string {
  const mm = String(month).padStart(2, "0");
  const lastDay = getDaysInMonth(year, month);
  if (period === "first_half") return `01.${mm}.${year} – 15.${mm}.${year}`;
  if (period === "second_half")
    return `16.${mm}.${year} – ${String(lastDay).padStart(2, "0")}.${mm}.${year}`;
  return `01.${mm}.${year} – ${String(lastDay).padStart(2, "0")}.${mm}.${year}`;
}

export function resolveFacilityTier(
  facilityId: string,
  facilities: FacilityItem[],
  savedTiers: Record<string, FacilityTier> = {}
): FacilityTier {
  if (savedTiers[facilityId]) return savedTiers[facilityId];
  const idx = facilities.findIndex((f) => f.id === facilityId);
  const name = (facilities[idx]?.name ?? "").toLowerCase();
  if (name.includes("obiekt b") || name.includes("północ")) return "B";
  if (name.includes("obiekt a") || name.includes("central")) return "A";
  return idx % 2 === 1 ? "B" : "A";
}
