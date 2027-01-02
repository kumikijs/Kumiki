const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDate(time: number): string {
  const d = new Date(time);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDateTime(time: number): string {
  const d = new Date(time);
  return `${formatDate(time)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type DueState = "overdue" | "today" | "soon" | "upcoming" | "none";

export function dueState(dueDate: string | null): DueState {
  if (dueDate === null) return "none";
  const now = Date.now();
  if (dueDate === formatDate(now)) return "today";
  const due = new Date(`${dueDate}T00:00:00`).getTime();
  if (due < now) return "overdue";
  return due < now + 3 * DAY_MS ? "soon" : "upcoming";
}

export const DUE_LABELS: Record<DueState, string> = {
  overdue: "Overdue",
  today: "Due today",
  soon: "Due soon",
  upcoming: "Upcoming",
  none: "No due date",
};

export const DUE_TONES: Record<DueState, string> = {
  overdue: "danger",
  today: "warning",
  soon: "warning",
  upcoming: "success",
  none: "muted",
};
