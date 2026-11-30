export const CALENDAR_START_MIN = 15 * 60 + 30; // 15:30
export const CALENDAR_END_MIN = 20 * 60; // 20:00
export const CALENDAR_TOTAL_MIN = CALENDAR_END_MIN - CALENDAR_START_MIN; // 270 min

export interface QuarterSlot {
  start: string;
  end: string;
  startMin: number;
  isMajor: boolean;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function minutesToHHMM(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

// 18 slots every 15 minutes: 15:30, 15:45, 16:00, ..., 19:45 -> 20:00
export const CALENDAR_SLOTS_15: QuarterSlot[] = Array.from(
  { length: CALENDAR_TOTAL_MIN / 15 },
  (_, i) => {
    const startMin = CALENDAR_START_MIN + i * 15;
    const m = startMin % 60;
    return {
      start: minutesToHHMM(startMin),
      end: minutesToHHMM(startMin + 15),
      startMin,
      isMajor: m === 0 || m === 30,
    };
  }
);

export function toLocalDateKey(dt: Date): string {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function toLocalTimeHHMM(dt: Date): string {
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

export function formatEndTime(start: Date, durationMinutes: number): string {
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return toLocalTimeHHMM(end);
}

export const ALLOWED_DOC_ACCEPT =
  ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.gif,.bmp,image/*,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const ALLOWED_DOC_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".bmp",
]);

export const ALLOWED_DOC_ERROR =
  "Niedozwolony format pliku. Dozwolone formaty to: zdjęcie (JPG, PNG, WEBP, GIF, BMP), PDF oraz DOC/DOCX.";

export function isAllowedDocumentFile(file: File): boolean {
  const dotIdx = file.name.lastIndexOf(".");
  if (dotIdx === -1) return false;
  const ext = file.name.slice(dotIdx).toLowerCase();
  return ALLOWED_DOC_EXTENSIONS.has(ext);
}

export interface OverlapPlacement {
  col: number;
  totalCols: number;
}

export function computeOverlapLayout(
  items: Array<{ id: string; startMin: number; endMin: number }>
): Map<string, OverlapPlacement> {
  const sorted = [...items].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin
  );
  const result = new Map<string, OverlapPlacement>();

  // Group into overlapping clusters
  let cluster: typeof sorted = [];
  let clusterEnd = -1;

  function flushCluster() {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const assigned: Array<{ id: string; col: number }> = [];

    for (const item of cluster) {
      let colIdx = colEnds.findIndex((end) => end <= item.startMin);
      if (colIdx === -1) {
        colIdx = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[colIdx] = item.endMin;
      }
      assigned.push({ id: item.id, col: colIdx });
    }

    const totalCols = Math.max(colEnds.length, 1);
    for (const entry of assigned) {
      result.set(entry.id, { col: entry.col, totalCols });
    }
    cluster = [];
    clusterEnd = -1;
  }

  for (const item of sorted) {
    if (cluster.length > 0 && item.startMin >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  }
  flushCluster();

  return result;
}
