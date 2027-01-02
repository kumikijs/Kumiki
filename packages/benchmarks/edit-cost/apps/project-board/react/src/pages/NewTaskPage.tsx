import { Link, useParams, useSearchParams } from "react-router";
import { MissingView } from "../components/MissingView";
import { NewTaskForm } from "../components/NewTaskForm";
import { projectPath } from "../lib/tasks";
import { useStore } from "../store";

export function NewTaskPage() {
  const { id } = useParams();
  const [query] = useSearchParams();
  const { projects, tasks } = useStore();
  const project = projects.find((p) => p.id === id);
  if (!project) return <MissingView />;

  const parent = tasks.find((t) => t.id === query.get("parent"));
  return (
    <main className="stack narrow">
      <Link to={projectPath(project.id)} className="small">
        &lt; Back to {project.name}
      </Link>
      <h1>New task in {project.name}</h1>
      {parent && <p className="tone-muted">Subtask of: {parent.title}</p>}
      <NewTaskForm projectId={project.id} parentTaskId={parent?.id ?? null} />
    </main>
  );
}
