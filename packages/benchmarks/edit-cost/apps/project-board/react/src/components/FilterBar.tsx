import { PRIORITIES, STATUS_LABELS, STATUSES } from "../lib/labels";
import { useStore } from "../store";
import type { Filter } from "../types";

export function FilterBar() {
  const { filter, setFilter, clearFilter } = useStore();
  return (
    <div className="panel row wrap">
      <select
        id="filter-status"
        aria-label="Status"
        value={filter.status}
        onChange={(e) => setFilter({ status: e.target.value as Filter["status"] })}
      >
        <option value="all">All</option>
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABELS[status]}
          </option>
        ))}
      </select>
      <select
        id="filter-priority"
        aria-label="Priority"
        value={filter.priority}
        onChange={(e) => setFilter({ priority: e.target.value as Filter["priority"] })}
      >
        <option value="all">All</option>
        {PRIORITIES.map((priority) => (
          <option key={priority} value={priority}>
            {priority}
          </option>
        ))}
      </select>
      <input
        id="filter-assignee"
        value={filter.assignee}
        onChange={(e) => setFilter({ assignee: e.target.value })}
        placeholder="Filter by assignee"
        aria-label="Filter by assignee"
      />
      <input
        id="filter-search"
        type="search"
        value={filter.search}
        onChange={(e) => setFilter({ search: e.target.value })}
        placeholder="Search tasks"
        aria-label="Search tasks"
      />
      <button type="button" onClick={clearFilter}>
        Clear filters
      </button>
    </div>
  );
}
