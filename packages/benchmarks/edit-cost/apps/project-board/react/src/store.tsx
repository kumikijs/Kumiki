import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { NEXT_STATUS } from "./lib/labels";
import { EMPTY_FILTER } from "./lib/tasks";
import { usePersistentState } from "./lib/usePersistentState";
import type { Comment, Filter, Project, Task, ThemeName, ViewMode } from "./types";

type NewProject = Pick<Project, "name" | "description" | "color">;
type NewTask = Pick<
  Task,
  | "projectId"
  | "title"
  | "description"
  | "priority"
  | "assignee"
  | "dueDate"
  | "tags"
  | "parentTaskId"
>;

type Store = {
  projects: Project[];
  tasks: Task[];
  comments: Comment[];
  storageError: string | null;
  filter: Filter;
  viewMode: ViewMode;
  theme: ThemeName;
  createProject: (project: NewProject) => Project;
  setArchived: (projectId: string, archived: boolean) => void;
  deleteProject: (projectId: string) => void;
  createTask: (task: NewTask) => Task;
  updateTask: (taskId: string, changes: Partial<Task>) => void;
  advanceTask: (taskId: string) => void;
  deleteTask: (taskId: string) => void;
  addComment: (taskId: string, body: string) => void;
  deleteComment: (commentId: string) => void;
  setFilter: (changes: Partial<Filter>) => void;
  clearFilter: () => void;
  toggleViewMode: () => void;
  toggleTheme: () => void;
};

const StoreContext = createContext<Store | null>(null);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (store === null) throw new Error("useStore needs a StoreProvider above it");
  return store;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects, projectsError] = usePersistentState<Project[]>("pm.projects", []);
  const [tasks, setTasks, tasksError] = usePersistentState<Task[]>("pm.tasks", []);
  const [comments, setComments, commentsError] = usePersistentState<Comment[]>("pm.comments", []);
  const [filter, setFilterState] = useState<Filter>(EMPTY_FILTER);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [theme, setTheme] = useState<ThemeName>("light");

  const store = useMemo<Store>(() => {
    const updateTask: Store["updateTask"] = (taskId, changes) =>
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, ...changes, updatedAt: Date.now() } : t)),
      );

    return {
      projects,
      tasks,
      comments,
      storageError: projectsError ?? tasksError ?? commentsError,
      filter,
      viewMode,
      theme,
      createProject: (draft) => {
        const project: Project = {
          ...draft,
          id: crypto.randomUUID(),
          archived: false,
          createdAt: Date.now(),
        };
        setProjects((prev) => [...prev, project]);
        return project;
      },
      setArchived: (projectId, archived) =>
        setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, archived } : p))),
      deleteProject: (projectId) => {
        const kept = tasks.filter((t) => t.projectId !== projectId);
        const keptIds = new Set(kept.map((t) => t.id));
        setProjects((prev) => prev.filter((p) => p.id !== projectId));
        setTasks(kept);
        setComments((prev) => prev.filter((c) => keptIds.has(c.taskId)));
      },
      createTask: (draft) => {
        const now = Date.now();
        const task: Task = {
          ...draft,
          id: crypto.randomUUID(),
          status: "Backlog",
          createdAt: now,
          updatedAt: now,
        };
        setTasks((prev) => [...prev, task]);
        return task;
      },
      updateTask,
      advanceTask: (taskId) => {
        const task = tasks.find((t) => t.id === taskId);
        if (task) updateTask(taskId, { status: NEXT_STATUS[task.status] });
      },
      deleteTask: (taskId) => {
        const kept = tasks.filter((t) => t.id !== taskId && t.parentTaskId !== taskId);
        const keptIds = new Set(kept.map((t) => t.id));
        setTasks(kept);
        setComments((prev) => prev.filter((c) => keptIds.has(c.taskId)));
      },
      addComment: (taskId, body) =>
        setComments((prev) => [
          ...prev,
          { id: crypto.randomUUID(), taskId, author: "You", body, createdAt: Date.now() },
        ]),
      deleteComment: (commentId) => setComments((prev) => prev.filter((c) => c.id !== commentId)),
      setFilter: (changes) => setFilterState((prev) => ({ ...prev, ...changes })),
      clearFilter: () => setFilterState(EMPTY_FILTER),
      toggleViewMode: () => setViewMode((prev) => (prev === "list" ? "board" : "list")),
      toggleTheme: () => setTheme((prev) => (prev === "light" ? "dark" : "light")),
    };
  }, [
    projects,
    tasks,
    comments,
    projectsError,
    tasksError,
    commentsError,
    filter,
    viewMode,
    theme,
    setProjects,
    setTasks,
    setComments,
  ]);

  return <StoreContext value={store}>{children}</StoreContext>;
}
