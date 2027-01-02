import { type FormEvent, useState } from "react";
import { parseTags } from "../lib/tasks";
import { useStore } from "../store";
import type { Task } from "../types";

export function TagSection({ task }: { task: Task }) {
  const { updateTask } = useStore();
  const [draft, setDraft] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    const added = parseTags(draft);
    setDraft("");
    if (added.length > 0) updateTask(task.id, { tags: [...new Set([...task.tags, ...added])] });
  }

  return (
    <section className="stack">
      <h3>Tags</h3>
      {task.tags.length === 0 && <span className="small tone-muted">No tags yet</span>}
      <div className="row wrap">
        {task.tags.map((tag) => (
          <span key={tag} className="chip row">
            #{tag}
            <button
              type="button"
              aria-label={`Remove tag ${tag}`}
              onClick={() => updateTask(task.id, { tags: task.tags.filter((t) => t !== tag) })}
            >
              Remove tag
            </button>
          </span>
        ))}
      </div>
      <form className="row" onSubmit={submit}>
        <input
          id="tag-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add tags, comma separated"
          aria-label="Tags to add"
        />
        <button type="submit">Add tag</button>
      </form>
    </section>
  );
}
