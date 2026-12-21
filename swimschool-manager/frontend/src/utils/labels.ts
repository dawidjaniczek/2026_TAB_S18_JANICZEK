export const SKILL_LEVEL_LABELS: Record<string, string> = {
  BEGINNER: "Początkujący",
  INTERMEDIATE: "Średniozaawansowany",
  ADVANCED: "Zaawansowany",
};

export const CLIENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Aktywny",
  INACTIVE: "Nieaktywny",
  SUSPENDED: "Zawieszony",
};

export const PASS_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Aktywny",
  FROZEN: "Zamrożony",
  EXPIRED: "Wygasły",
  FINISHED: "Wykorzystany",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  PAID: "Opłacony",
  PARTIAL: "Częściowo",
  UNPAID: "Nieopłacony",
  NOT_SET: "Nie określono",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: "Gotówka",
  CARD: "Karta",
  TRANSFER: "Przelew",
  BLIK: "BLIK",
};

export const BOOKING_STATUS_LABELS: Record<string, string> = {
  BOOKED: "Zarezerwowana",
  ATTENDED: "Obecny",
  CANCELLED_ON_TIME: "Odwołana na czas",
  NO_SHOW: "Nieobecny",
  RESCHEDULED: "Przełożona",
};

export const MEMBERSHIP_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Aktywny",
  WAITLISTED: "Lista rezerwowa",
  RESIGNED: "Rezygnacja",
  COMPLETED: "Zakończono",
};

export const LESSON_TYPE_LABELS: Record<string, string> = {
  INDIVIDUAL: "Indywidualne",
  SEMI_INDIVIDUAL: "Półindywidualne",
  GROUP: "Grupowe",
  AQUAAEROBICS: "Aquaaerobik",
  SPECIAL_EVENT: "Wydarzenie specjalne",
};

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pl-PL", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pl-PL");
}

export const MIN_BIRTH_DATE = "1900-01-01";
export const INVALID_BIRTH_DATE_MESSAGE =
  "Nieprawidłowa data urodzenia. Podaj prawidłową datę (od 01.01.1900 do dzisiaj).";

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function validateBirthDate(
  value: string,
  badInput = false
): string | null {
  if (badInput) {
    return INVALID_BIRTH_DATE_MESSAGE;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return INVALID_BIRTH_DATE_MESSAGE;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return INVALID_BIRTH_DATE_MESSAGE;
  }
  if (trimmed < MIN_BIRTH_DATE || trimmed > getTodayIsoDate()) {
    return INVALID_BIRTH_DATE_MESSAGE;
  }
  return null;
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "ACTIVE":
    case "ATTENDED":
    case "SIGNED":
    case "PAID":
      return "badge badge-success";
    case "FROZEN":
    case "WAITLISTED":
    case "RESCHEDULED":
    case "PARTIAL":
      return "badge badge-warning";
    case "BOOKED":
      return "badge badge-info";
    case "INACTIVE":
    case "FINISHED":
    case "COMPLETED":
    case "CANCELLED_ON_TIME":
    case "RESIGNED":
    case "NOT_SET":
      return "badge badge-muted";
    case "SUSPENDED":
    case "EXPIRED":
    case "NO_SHOW":
    case "UNSIGNED":
    case "UNPAID":
      return "badge badge-danger";
    default:
      return "badge";
  }
}
