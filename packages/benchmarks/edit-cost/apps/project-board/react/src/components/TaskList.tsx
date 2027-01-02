import { Link } from "react-router";
import { assigneeLabel, taskPath } from "../lib/tasks";
import type { Task } from "../types";
import { DueBadge, PriorityBadge, StatusBadge, TagList } from "./Badges";

function TaskCard({ task }: { task: Task }) {
  return (
    <article className="card">
      <div className="row wrap">
        <Link to={taskPath(task)} className="title">
          {task.title}
        </Link>
        <StatusBadge status={task.status} />
        <PriorityBadge priority={task.priority} />
        {task.parentTaskId !== null && <span className="small tone-muted">subtask</span>}
      </div>
      <div className="row wrap">
        <span className="small tone-muted">{assigneeLabel(task.assignee)}</span>
        <DueBadge dueDate={task.dueDate} />
        <TagList tags={task.tags} />
      </div>
    </article>
  );
}

export function TaskList({ tasks }: { tasks: Task[] }) {
  return (
    <div className="stack">
      {tasks.length === 0 && <p className="tone-muted">No tasks match the current filters.</p>}
      {tasks.map((task) => (
        <TaskCard key={task.id} task={task} />
      ))}
    </div>
  );
}
