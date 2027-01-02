import { Link } from "react-router";
import { activeCount, projectPath, projectTasks } from "../lib/tasks";
import { useStore } from "../store";
import type { Project } from "../types";

export function ProjectCard({ project }: { project: Project }) {
  const { tasks, setArchived, deleteProject } = useStore();
  return (
    <article className="card">
      <div className="row">
        <span className="dot" style={{ background: project.color }} />
        <Link to={projectPath(project.id)} className="title">
          {project.name}
        </Link>
        {project.archived && <span className="small tone-muted">Archived</span>}
      </div>
      <p className="small tone-muted">{project.description || "No description"}</p>
      <div className="row between">
        <span className="small">
          {activeCount(tasks, project.id)} active / {projectTasks(tasks, project.id).length} total
        </span>
        <div className="row">
          <button type="button" onClick={() => setArchived(project.id, !project.archived)}>
            {project.archived ? "Unarchive" : "Archive"}
          </button>
          <button type="button" className="danger" onClick={() => deleteProject(project.id)}>
            Delete project
          </button>
        </div>
      </div>
    </article>
  );
}
