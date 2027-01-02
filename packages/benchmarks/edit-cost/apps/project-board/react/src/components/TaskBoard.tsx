import { Link } from "react-router";
import { STATUS_LABELS, STATUSES } from "../lib/labels";
import { assigneeLabel, taskPath } from "../lib/tasks";
import { useStore } from "../store";
import type { Status, Task } from "../types";
import { DueBadge, PriorityBadge, TagList } from "./Badges";

function BoardCard({ task }: { task: Task }) {
  const { advanceTask } = useStore();
  return (
    <article className="card">
      <Link to={taskPath(task)} className="title">
        {task.title}
      </Link>
      <div className="row wrap">
        <PriorityBadge priority={task.priority} />
        <DueBadge dueDate={task.dueDate} />
      </div>
      <span className="small tone-muted">{assigneeLabel(task.assignee)}</span>
      <TagList tags={task.tags} />
      {task.status !== "Done" && (
        <button type="button" onClick={() => advanceTask(task.id)}>
          Advance
        </button>
      )}
    </article>
  );
}

function BoardColumn({ status, tasks }: { status: Status; tasks: Task[] }) {
  return (
    <section className="panel stack board-column">
      <div className="row between">
        <strong>{STATUS_LABELS[status]}</strong>
        <span className="small tone-muted">{tasks.length}</span>
      </div>
      {tasks.length === 0 && <span className="small tone-muted">Empty</span>}
      {tasks.map((task) => (
        <BoardCard key={task.id} task={task} />
      ))}
    </section>
  );
}

export function TaskBoard({ tasks }: { tasks: Task[] }) {
  return (
    <div className="board">
      {STATUSES.map((status) => (
        <BoardColumn
          key={status}
          status={status}
          tasks={tasks.filter((task) => task.status === status)}
        />
      ))}
    </div>
  );
}
