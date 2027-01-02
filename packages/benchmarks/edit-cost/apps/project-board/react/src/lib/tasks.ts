import type { Comment, Filter, Project, Task } from "../types";

export const EMPTY_FILTER: Filter = { status: "all", priority: "all", assignee: "", search: "" };

const byUpdatedAt = (a: Task, b: Task) => b.updatedAt - a.updatedAt;
const byCreatedAt = (a: { createdAt: number }, b: { createdAt: number }) =>
  a.createdAt - b.createdAt;

function matchesFilter(task: Task, filter: Filter): boolean {
  if (filter.status !== "all" && task.status !== filter.status) return false;
  if (filter.priority !== "all" && task.priority !== filter.priority) return false;
  const assignee = filter.assignee.trim().toLowerCase();
  if (assignee !== "" && !task.assignee.toLowerCase().includes(assignee)) return false;
  const search = filter.search.trim().toLowerCase();
  return (
    search === "" ||
    task.title.toLowerCase().includes(search) ||
    task.description.toLowerCase().includes(search) ||
    task.tags.some((tag) => tag.toLowerCase().includes(search))
  );
}

export const projectTasks = (tasks: Task[], projectId: string): Task[] =>
  tasks.filter((t) => t.projectId === projectId).sort(byUpdatedAt);

export const filteredTasks = (tasks: Task[], projectId: string, filter: Filter): Task[] =>
  projectTasks(tasks, projectId).filter((t) => matchesFilter(t, filter));

export const activeCount = (tasks: Task[], projectId: string): number =>
  tasks.filter((t) => t.projectId === projectId && t.status !== "Done").length;

export const subtasksOf = (tasks: Task[], parentId: string): Task[] =>
  tasks.filter((t) => t.parentTaskId === parentId).sort(byCreatedAt);

export const commentsOf = (comments: Comment[], taskId: string): Comment[] =>
  comments.filter((c) => c.taskId === taskId).sort(byCreatedAt);

export const newestFirst = (projects: Project[]): Project[] =>
  [...projects].sort((a, b) => b.createdAt - a.createdAt);

export const parseTags = (raw: string): string[] => [
  ...new Set(
    raw
      .split(",")
      .map((tag) => tag.trim())
      .filter((tag) => tag !== ""),
  ),
];

export const assigneeLabel = (assignee: string): string =>
  assignee.trim() === "" ? "Unassigned" : `@${assignee.trim()}`;

export const projectPath = (projectId: string): string => `/projects/${projectId}`;
export const taskPath = (task: Task): string => `/projects/${task.projectId}/tasks/${task.id}`;
