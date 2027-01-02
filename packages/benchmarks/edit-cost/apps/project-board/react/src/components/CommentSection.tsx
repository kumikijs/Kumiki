import { type FormEvent, useState } from "react";
import { formatDateTime } from "../lib/dates";
import { commentsOf } from "../lib/tasks";
import { useStore } from "../store";

export function CommentSection({ taskId }: { taskId: string }) {
  const { comments, addComment, deleteComment } = useStore();
  const [draft, setDraft] = useState("");
  const shown = commentsOf(comments, taskId);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (draft.trim() === "") return;
    addComment(taskId, draft.trim());
    setDraft("");
  }

  return (
    <section className="stack">
      <h3>Comments ({shown.length})</h3>
      {shown.length === 0 && <span className="small tone-muted">No comments yet</span>}
      {shown.map((comment) => (
        <article key={comment.id} className="card">
          <div className="row between">
            <div className="row small">
              <strong>{comment.author}</strong>
              <span className="tone-muted">{formatDateTime(comment.createdAt)}</span>
            </div>
            <button type="button" onClick={() => deleteComment(comment.id)}>
              Delete comment
            </button>
          </div>
          <p>{comment.body}</p>
        </article>
      ))}
      <form className="stack" onSubmit={submit}>
        <input
          id="comment-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a comment..."
          aria-label="Comment"
        />
        <button type="submit" className="primary">
          Add comment
        </button>
      </form>
    </section>
  );
}
