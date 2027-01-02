import { Link, useParams } from "react-router";
import { FilterBar } from "../components/FilterBar";
import { MissingView } from "../components/MissingView";
import { TaskBoard } from "../components/TaskBoard";
import { TaskList } from "../components/TaskList";
import { filteredTasks, projectPath, projectTasks } from "../lib/tasks";
import { useStore } from "../store";

export function ProjectPage() {
  const { id } = useParams();
  const { projects, tasks, filter, viewMode, toggleViewMode, lastDeletion, undoDeleteTask } =
    useStore();
  const project = projects.find((p) => p.id === id);
  if (!project) return <MissingView />;

  const shown = filteredTasks(tasks, project.id, filter);
  return (
    <main className="stack">
      <Link to="/" className="small">
        &lt; All projects
      </Link>
      <div className="row between wrap">
        <div>
          <div className="row">
            <span className="dot" style={{ background: project.color }} />
            <h1>{project.name}</h1>
          </div>
          <p className="tone-muted">{project.description}</p>
          {project.archived && <p className="small tone-warning">This project is archived.</p>}
        </div>
        <div className="row">
          <button type="button" onClick={toggleViewMode}>
            {viewMode === "list" ? "Board view" : "List view"}
          </button>
          <Link to={`${projectPath(project.id)}/new-task`} className="button primary">
            + New task
          </Link>
        </div>
      </div>
      {lastDeletion?.projectId === project.id && (
        <div className="panel row between">
          <span>Task deleted</span>
          <button type="button" onClick={undoDeleteTask}>
            Undo
          </button>
        </div>
      )}
      <FilterBar />
      <p className="small tone-muted">
        {shown.length} of {projectTasks(tasks, project.id).length} tasks shown
      </p>
      {viewMode === "board" ? <TaskBoard tasks={shown} /> : <TaskList tasks={shown} />}
    </main>
  );
}
