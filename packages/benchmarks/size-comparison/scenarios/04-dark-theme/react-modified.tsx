// React TodoMVC — equivalent feature set to Kumiki examples/02-todomvc.kumiki.
// Single file so the comparison is apples-to-apples with the single .kumiki file.

import { useEffect, useMemo, useRef, useState } from "react";

// ====== Types ======

type TodoId = string;

type Todo = {
  id: TodoId;
  text: string;
  done: boolean;
  createdAt: number;
};

type Filter = "All" | "Active" | "Done";

type Load = { state: "loading" } | { state: "ready" } | { state: "unreadable"; why: string };

type ThemeName = "Light" | "Dark";

type Theme = {
  colors: {
    bg: string; fg: string; muted: string; primary: string;
    surface: string; border: string; danger: string;
  };
  spacing: { xs: string; sm: string; md: string; lg: string; xl: string };
  radius: { sm: string; md: string };
};

// ====== Pure helpers ======

function matchFilter(t: Todo, f: Filter): boolean {
  switch (f) {
    case "All":
      return true;
    case "Active":
      return !t.done;
    case "Done":
      return t.done;
  }
}

function itemsLeft(ts: Record<TodoId, Todo>): number {
  return Object.values(ts).filter((t) => !t.done).length;
}

function sortedIds(ts: Record<TodoId, Todo>): TodoId[] {
  return Object.keys(ts).sort((a, b) => ts[b]!.createdAt - ts[a]!.createdAt);
}

function freshId(): TodoId {
  return crypto.randomUUID();
}

// ====== Persistence ======

const STORAGE_KEY = "todos";

function loadTodos(): Record<TodoId, Todo> {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as Record<TodoId, Todo>) : {};
}

function saveTodos(ts: Record<TodoId, Todo>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ts));
  } catch {
    // ignore
  }
}

// ====== Theme ======

const lightTheme: Theme = {
  colors: {
    bg: "#fafafa", fg: "#1a1a1a", muted: "#888", primary: "#0070f3",
    surface: "#fff", border: "#e0e0e0", danger: "#c4222a",
  },
  spacing: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "40px" },
  radius: { sm: "4px", md: "8px" },
};

const darkTheme: Theme = {
  colors: {
    bg: "#0a0a0a", fg: "#fafafa", muted: "#777", primary: "#3a9efd",
    surface: "#1a1a1a", border: "#2a2a2a", danger: "#f06b6b",
  },
  spacing: { xs: "4px", sm: "8px", md: "16px", lg: "24px", xl: "40px" },
  radius: { sm: "4px", md: "8px" },
};

// ====== Components ======

type FilterTabProps = {
  current: Filter;
  filter: Filter;
  setFilter: (f: Filter) => void;
  theme: Theme;
};

function FilterTab({ current, filter, setFilter, theme }: FilterTabProps) {
  const active = current === filter;
  return (
    <button
      type="button"
      onClick={() => setFilter(filter)}
      style={{
        background: active ? theme.colors.primary : theme.colors.surface,
        color: active ? theme.colors.surface : theme.colors.fg,
        border: `1px solid ${theme.colors.border}`,
        borderRadius: theme.radius.md,
        padding: "6px 12px",
        cursor: "pointer",
      }}
    >
      {filter}
    </button>
  );
}

type TodoRowProps = {
  todo: Todo;
  toggle: (id: TodoId) => void;
  remove: (id: TodoId) => void;
  theme: Theme;
};

function TodoRow({ todo, toggle, remove, theme }: TodoRowProps) {
  return (
    <div style={{ display: "flex", flexDirection: "row", gap: theme.spacing.sm, alignItems: "center" }}>
      <label>
        <input
          type="checkbox"
          checked={todo.done}
          onChange={() => toggle(todo.id)}
        />
      </label>
      <span
        style={{
          textDecoration: todo.done ? "line-through" : "none",
          color: todo.done ? theme.colors.muted : theme.colors.fg,
          flex: 1,
        }}
      >
        {todo.text}
      </span>
      <button
        type="button"
        onClick={() => remove(todo.id)}
        style={{ background: "transparent", border: "none", cursor: "pointer", color: theme.colors.muted }}
      >
        x
      </button>
    </div>
  );
}

export function App() {
  const [todos, setTodos] = useState<Record<TodoId, Todo>>({});
  const [filter, setFilter] = useState<Filter>("All");
  const [draft, setDraft] = useState<string>("");
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [themeName, setThemeName] = useState<ThemeName>("Light");

  const theme = themeName === "Light" ? lightTheme : darkTheme;

  // Load once on mount.
  useEffect(() => {
    try {
      setTodos(loadTodos());
      setLoad({ state: "ready" });
    } catch (e) {
      setLoad({ state: "unreadable", why: String(e) });
    }
  }, []);

  // Debounced persist on todos change. A save replaces everything stored, so none runs over todos
  // that could not be read until the user gives them up.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (load.state !== "ready") return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveTodos(todos), 300);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [todos, load]);

  const addTodo = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = draft.trim();
    if (draft.length >= 280 || text.length === 0) return;
    const id = freshId();
    setTodos((prev) => ({
      ...prev,
      [id]: { id, text, done: false, createdAt: Date.now() },
    }));
    setDraft("");
  };

  const toggle = (id: TodoId) => {
    setTodos((prev) => ({
      ...prev,
      [id]: { ...prev[id]!, done: !prev[id]!.done },
    }));
  };

  const remove = (id: TodoId) => {
    setTodos((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const clearDone = () => {
    setTodos((prev) => {
      const next: Record<TodoId, Todo> = {};
      for (const [k, v] of Object.entries(prev)) if (!v.done) next[k] = v;
      return next;
    });
  };

  const toggleTheme = () => {
    setThemeName((prev) => (prev === "Light" ? "Dark" : "Light"));
  };

  const visibleIds = useMemo(() => sortedIds(todos), [todos]);

  return (
    <div
      style={{
        padding: theme.spacing.lg,
        display: "flex",
        flexDirection: "column",
        gap: theme.spacing.md,
        maxWidth: 640,
        fontFamily: "system-ui, sans-serif",
        background: theme.colors.bg,
        color: theme.colors.fg,
      }}
    >
      <h1 style={{ margin: 0, fontSize: "32px" }}>Todos</h1>
      {load.state === "loading" && <span>…</span>}
      {load.state === "unreadable" && (
        <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.sm }}>
          <span role="alert" style={{ color: theme.colors.danger }}>
            The saved todos could not be read. They are still stored.
          </span>
          <span style={{ color: theme.colors.muted, fontSize: "14px" }}>{load.why}</span>
          <button type="button" onClick={() => setLoad({ state: "ready" })}>
            Start with an empty list
          </button>
        </div>
      )}
      {load.state === "ready" && (
        <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.md }}>
          <form onSubmit={addTodo}>
            <div style={{ display: "flex", flexDirection: "row", gap: theme.spacing.sm }}>
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.currentTarget.value)}
                placeholder="What needs to be done?"
                autoFocus
                style={{
                  width: "100%",
                  padding: "6px 10px",
                  border: `1px solid ${theme.colors.border}`,
                  borderRadius: theme.radius.sm,
                  background: theme.colors.surface,
                  color: theme.colors.fg,
                  fontSize: "16px",
                  boxSizing: "border-box",
                }}
              />
              <button
                type="submit"
                style={{
                  background: theme.colors.primary,
                  color: theme.colors.surface,
                  border: "none",
                  borderRadius: theme.radius.sm,
                  padding: "6px 12px",
                  cursor: "pointer",
                }}
              >
                Add
              </button>
            </div>
            {draft.length >= 280 && (
              <p style={{ margin: 0, color: theme.colors.danger }}>Must be less than 280 characters</p>
            )}
          </form>
          <div style={{ display: "flex", flexDirection: "column", gap: theme.spacing.xs }}>
            {visibleIds
              .filter((id) => matchFilter(todos[id]!, filter))
              .map((id) => (
                <TodoRow key={id} todo={todos[id]!} toggle={toggle} remove={remove} theme={theme} />
              ))}
          </div>
          <div style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: theme.colors.muted }}>{itemsLeft(todos)} items left</span>
            <div style={{ display: "flex", flexDirection: "row", gap: theme.spacing.xs }}>
              {(["All", "Active", "Done"] as const).map((f) => (
                <FilterTab key={f} current={filter} filter={f} setFilter={setFilter} theme={theme} />
              ))}
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              style={{
                background: "transparent",
                border: "none",
                color: theme.colors.muted,
                cursor: "pointer",
              }}
            >
              theme
            </button>
            <button
              type="button"
              onClick={clearDone}
              style={{
                background: "transparent",
                border: "none",
                color: theme.colors.muted,
                cursor: "pointer",
              }}
            >
              Clear completed
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
