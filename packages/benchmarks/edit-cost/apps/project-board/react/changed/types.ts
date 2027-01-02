export type Status = "Backlog" | "InProgress" | "Blocked" | "Review" | "Done";
export type Priority = "Low" | "Med" | "High" | "Critical";

export type Project = {
  id: string;
  name: string;
  description: string;
  color: string;
  archived: boolean;
  createdAt: number;
};

export type Task = {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: Status;
  priority: Priority;
  assignee: string;
  /** `yyyy-MM-dd`, or null for a task with no due date. */
  dueDate: string | null;
  tags: string[];
  parentTaskId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type Comment = {
  id: string;
  taskId: string;
  author: string;
  body: string;
  createdAt: number;
};

export type Filter = {
  status: Status | "all";
  priority: Priority | "all";
  assignee: string;
  search: string;
};

export type ViewMode = "list" | "board";
export type ThemeName = "light" | "dark";
