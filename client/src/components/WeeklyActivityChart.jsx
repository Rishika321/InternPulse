export default function WeeklyActivityChart({ days = [] }) {
  const maxTotal = Math.max(1, ...days.map((d) => d.total));

  return (
    <div className="chart-wrap">
      <div className="chart-legend" aria-label="Chart legend">
        <span className="legend-item">
          <span className="legend-dot completed" />
          Completed
        </span>
        <span className="legend-item">
          <span className="legend-dot progress" />
          In Progress
        </span>
        <span className="legend-item">
          <span className="legend-dot blocked" />
          Blocked
        </span>
      </div>

      <div className="bar-chart" role="img" aria-label="Weekly intern submissions chart">
        {days.map((day) => {
          const totalHeightPct = day.total > 0 ? Math.max(12, Math.round((day.total / maxTotal) * 100)) : 4;
          const completedPct = day.total > 0 ? (day.completed / day.total) * 100 : 0;
          const progressPct = day.total > 0 ? (day.inProgress / day.total) * 100 : 0;
          const blockedPct = day.total > 0 ? (day.blocked / day.total) * 100 : 0;

          return (
            <div
              key={day.date}
              className="bar-col"
              title={`${day.label}: ${day.total} updates (${day.completed} Completed, ${day.inProgress} In Progress, ${day.blocked} Blocked)`}
            >
              <span className="bar-count">{day.total}</span>
              <div className="bar-track">
                <div
                  className={`bar-stack ${day.total === 0 ? 'empty' : ''}`}
                  style={{ height: `${totalHeightPct}%` }}
                >
                  {day.blocked > 0 && (
                    <div
                      className="bar-segment blocked"
                      style={{ height: `${blockedPct}%` }}
                    />
                  )}
                  {day.inProgress > 0 && (
                    <div
                      className="bar-segment progress"
                      style={{ height: `${progressPct}%` }}
                    />
                  )}
                  {day.completed > 0 && (
                    <div
                      className="bar-segment completed"
                      style={{ height: `${completedPct}%` }}
                    />
                  )}
                </div>
              </div>
              <span className="bar-label">{day.shortLabel}</span>
              <span className="bar-date">{day.date.slice(5)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
