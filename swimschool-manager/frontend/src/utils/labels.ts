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

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "ACTIVE":
    case "ATTENDED":
    case "SIGNED":
      return "badge badge-success";
    case "FROZEN":
    case "WAITLISTED":
    case "RESCHEDULED":
      return "badge badge-warning";
    case "BOOKED":
      return "badge badge-info";
    case "INACTIVE":
    case "FINISHED":
    case "COMPLETED":
    case "CANCELLED_ON_TIME":
    case "RESIGNED":
      return "badge badge-muted";
    case "SUSPENDED":
    case "EXPIRED":
    case "NO_SHOW":
    case "UNSIGNED":
      return "badge badge-danger";
    default:
      return "badge";
  }
}
