import { Link, useNavigate } from "react-router";
import { assigneeLabel, projectPath, subtasksOf, taskPath } from "../lib/tasks";
import { useStore } from "../store";
import type { Task } from "../types";
import { PriorityBadge, StatusBadge } from "./Badges";

export function SubtaskSection({ task }: { task: Task }) {
  const { tasks } = useStore();
  const navigate = useNavigate();
  const subtasks = subtasksOf(tasks, task.id);
  return (
    <section className="stack">
      <div className="row between">
        <h3>Subtasks ({subtasks.length})</h3>
        <button
          type="button"
          onClick={() => navigate(`${projectPath(task.projectId)}/new-task?parent=${task.id}`)}
        >
          + Add subtask
        </button>
      </div>
      {subtasks.length === 0 && <span className="small tone-muted">No subtasks</span>}
      {subtasks.map((subtask) => (
        <div key={subtask.id} className="row">
          <StatusBadge status={subtask.status} />
          <Link to={taskPath(subtask)}>{subtask.title}</Link>
          <PriorityBadge priority={subtask.priority} />
          <span className="small tone-muted">{assigneeLabel(subtask.assignee)}</span>
        </div>
      ))}
    </section>
  );
}
