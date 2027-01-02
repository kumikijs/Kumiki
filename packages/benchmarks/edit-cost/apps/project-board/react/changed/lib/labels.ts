import type { Priority, Status } from "../types";

export const STATUSES: Status[] = ["Backlog", "InProgress", "Blocked", "Review", "Done"];
export const PRIORITIES: Priority[] = ["Low", "Med", "High", "Critical"];

export const STATUS_LABELS: Record<Status, string> = {
  Backlog: "Backlog",
  InProgress: "In Progress",
  Blocked: "Blocked",
  Review: "Review",
  Done: "Done",
};

export const STATUS_TONES: Record<Status, string> = {
  Backlog: "muted",
  InProgress: "primary",
  Blocked: "danger",
  Review: "warning",
  Done: "success",
};

export const PRIORITY_TONES: Record<Priority, string> = {
  Low: "muted",
  Med: "primary",
  High: "warning",
  Critical: "danger",
};

export const NEXT_STATUS: Record<Status, Status> = {
  Backlog: "InProgress",
  InProgress: "Review",
  Blocked: "InProgress",
  Review: "Done",
  Done: "Done",
};

export const PROJECT_COLORS = [
  { label: "Indigo", value: "#6366f1" },
  { label: "Emerald", value: "#10b981" },
  { label: "Amber", value: "#f59e0b" },
  { label: "Rose", value: "#f43f5e" },
  { label: "Sky", value: "#0ea5e9" },
  { label: "Slate", value: "#64748b" },
];
