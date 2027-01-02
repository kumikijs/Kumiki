import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { PRIORITIES } from "../lib/labels";
import { parseTags, projectPath, taskPath } from "../lib/tasks";
import { useStore } from "../store";
import type { Priority } from "../types";

const EMPTY_DRAFT = {
  title: "",
  description: "",
  priority: "Med" as Priority,
  assignee: "",
  tags: "",
  dueDate: "",
};

type NewTaskFormProps = { projectId: string; parentTaskId: string | null };

export function NewTaskForm({ projectId, parentTaskId }: NewTaskFormProps) {
  const { createTask } = useStore();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const change = (changes: Partial<typeof EMPTY_DRAFT>) =>
    setDraft((prev) => ({ ...prev, ...changes }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const title = draft.title.trim();
    if (title === "") return;
    const task = createTask({
      projectId,
      parentTaskId,
      title,
      description: draft.description.trim(),
      priority: draft.priority,
      assignee: draft.assignee.trim(),
      tags: parseTags(draft.tags),
      dueDate: draft.dueDate || null,
    });
    navigate(taskPath(task));
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <label htmlFor="task-title">Title</label>
      <input
        id="task-title"
        value={draft.title}
        onChange={(e) => change({ title: e.target.value })}
        placeholder="What needs to be done?"
      />
      <label htmlFor="task-description">Description</label>
      <textarea
        id="task-description"
        value={draft.description}
        onChange={(e) => change({ description: e.target.value })}
        placeholder="Details"
        rows={4}
      />
      <label htmlFor="task-priority">Priority</label>
      <select
        id="task-priority"
        value={draft.priority}
        onChange={(e) => change({ priority: e.target.value as Priority })}
      >
        {PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {priority}
          </option>
        ))}
      </select>
      <label htmlFor="task-assignee">Assignee</label>
      <input
        id="task-assignee"
        value={draft.assignee}
        onChange={(e) => change({ assignee: e.target.value })}
        placeholder="Who is responsible?"
      />
      <label htmlFor="task-tags">Tags</label>
      <input
        id="task-tags"
        value={draft.tags}
        onChange={(e) => change({ tags: e.target.value })}
        placeholder="design, backend, urgent"
      />
      <label htmlFor="task-due">Due date</label>
      <input
        id="task-due"
        type="date"
        value={draft.dueDate}
        onChange={(e) => change({ dueDate: e.target.value })}
      />
      <div className="row">
        <button type="submit" className="primary">
          Create task
        </button>
        <Link to={projectPath(projectId)}>Cancel</Link>
      </div>
    </form>
  );
}
