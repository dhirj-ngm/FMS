import type { DashboardBelt } from "../shared/types";

export function BeltBoard({ belts }: { belts: DashboardBelt[] }) {
  if (!belts.length) return <div className="dash-center">No belts configured</div>;
  return (
    <div className="hall-board">
      <table aria-label="Live production by belt">
        <thead>
          <tr>
            <th>Belt</th><th>Machine</th><th>Model</th><th>Status</th><th>Built today</th>
          </tr>
        </thead>
        <tbody>
          {belts.map(({ id, name, currentBuild, shelvedBuilds, buildsCompletedToday }) => {
            const count = shelvedBuilds.length;
            const model = currentBuild?.model ?? (count === 1 ? shelvedBuilds[0]?.model : null);
            const status = currentBuild ? "running" : count ? "paused" : "idle";
            return (
              <tr key={id}>
                <th scope="row">{name}</th>
                <td>{model?.name ?? "—"}</td>
                <td>{model?.code ?? "—"}</td>
                <td className={status}>
                  {currentBuild ? "Running" : count ? "" : "Idle"}
                  {count > 0 && (currentBuild ? " · " : "") + count + " shelved"}
                </td>
                <td>{buildsCompletedToday}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
