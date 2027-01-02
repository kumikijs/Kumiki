import { DUE_LABELS, DUE_TONES, dueState } from "../lib/dates";
import { PRIORITY_TONES, STATUS_LABELS, STATUS_TONES } from "../lib/labels";
import type { Priority, Status } from "../types";

export function StatusBadge({ status }: { status: Status }) {
  return <span className={`badge bg-${STATUS_TONES[status]}`}>{STATUS_LABELS[status]}</span>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`badge bg-${PRIORITY_TONES[priority]}`}>{priority}</span>;
}

export function DueBadge({ dueDate }: { dueDate: string | null }) {
  const state = dueState(dueDate);
  return (
    <span className={`small tone-${DUE_TONES[state]}`}>
      {dueDate === null ? DUE_LABELS.none : `${dueDate} (${DUE_LABELS[state]})`}
    </span>
  );
}

export function TagList({ tags }: { tags: string[] }) {
  return (
    <div className="row wrap">
      {tags.map((tag) => (
        <span key={tag} className="chip">
          #{tag}
        </span>
      ))}
    </div>
  );
}
