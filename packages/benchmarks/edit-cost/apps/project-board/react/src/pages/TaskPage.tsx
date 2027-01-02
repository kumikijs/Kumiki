import { Link, useNavigate, useParams } from "react-router";
import { DueBadge } from "../components/Badges";
import { CommentSection } from "../components/CommentSection";
import { MissingView } from "../components/MissingView";
import { SubtaskSection } from "../components/SubtaskSection";
import { TagSection } from "../components/TagSection";
import { formatDateTime } from "../lib/dates";
import { PRIORITIES, STATUS_LABELS, STATUSES } from "../lib/labels";
import { projectPath, taskPath } from "../lib/tasks";
import { useStore } from "../store";
import type { Priority, Status, Task } from "../types";

function ParentInfo({ parentId }: { parentId: string }) {
  const { tasks } = useStore();
  const parent = tasks.find((t) => t.id === parentId);
  if (!parent) return <span className="small tone-muted">Parent task was deleted</span>;
  return (
    <Link to={taskPath(parent)} className="small">
      Subtask of: {parent.title}
    </Link>
  );
}

function TaskFields({ task }: { task: Task }) {
  const { updateTask } = useStore();
  const change = (changes: Partial<Task>) => updateTask(task.id, changes);
  return (
    <>
      <input
        value={task.title}
        onChange={(e) => e.target.value.trim() !== "" && change({ title: e.target.value })}
        placeholder="Task title"
        aria-label="Task title"
      />
      <textarea
        value={task.description}
        onChange={(e) => change({ description: e.target.value })}
        placeholder="Add a description"
        aria-label="Description"
        rows={4}
      />
      <div className="fields">
        <div className="stack">
          <label htmlFor="detail-status">Status</label>
          <select
            id="detail-status"
            value={task.status}
            onChange={(e) => change({ status: e.target.value as Status })}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div className="stack">
          <label htmlFor="detail-priority">Priority</label>
          <select
            id="detail-priority"
            value={task.priority}
            onChange={(e) => change({ priority: e.target.value as Priority })}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {priority}
              </option>
            ))}
          </select>
        </div>
        <div className="stack">
          <label htmlFor="detail-assignee">Assignee</label>
          <input
            id="detail-assignee"
            value={task.assignee}
            onChange={(e) => change({ assignee: e.target.value })}
            placeholder="Unassigned"
          />
        </div>
        <div className="stack">
          <label htmlFor="detail-due">Due date</label>
          <input
            id="detail-due"
            type="date"
            value={task.dueDate ?? ""}
            onChange={(e) => change({ dueDate: e.target.value || null })}
          />
          <DueBadge dueDate={task.dueDate} />
        </div>
      </div>
    </>
  );
}

export function TaskPage() {
  const { taskId } = useParams();
  const { tasks, deleteTask } = useStore();
  const navigate = useNavigate();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return <MissingView />;

  function remove(removed: Task) {
    deleteTask(removed.id);
    navigate(projectPath(removed.projectId));
  }

  return (
    <main className="stack">
      <div className="row between">
        <Link to={projectPath(task.projectId)}>&lt; Back to project</Link>
        <button type="button" className="danger" onClick={() => remove(task)}>
          Delete task
        </button>
      </div>
      {task.parentTaskId !== null && <ParentInfo parentId={task.parentTaskId} />}
      <h1>{task.title}</h1>
      <p>{task.description}</p>
      <TaskFields task={task} />
      <p className="small tone-muted">
        Created {formatDateTime(task.createdAt)} / Updated {formatDateTime(task.updatedAt)}
      </p>
      <TagSection task={task} />
      <SubtaskSection task={task} />
      <CommentSection taskId={task.id} />
    </main>
  );
}
