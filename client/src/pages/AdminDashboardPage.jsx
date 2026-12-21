import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  RefreshCw,
  UserPlus,
  Users,
  ArrowRight,
} from 'lucide-react';
import { downloadCsvReport, fetchAdminStats } from '../api/admin';
import { fetchMyStats } from '../api/stats';
import StatusBadge from '../components/StatusBadge';
import WeeklyActivityChart from '../components/WeeklyActivityChart';

function getTodayInputValue() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const SCOPE_COPY = {
  admin: {
    eyebrow: 'Executive Overview',
    title: 'Admin Dashboard',
    subtitle: 'Monitor intern check-ins, pending updates, weekly velocity, and blockers.',
    emptyInterns: 'No registered interns yet.',
  },
  mentor: {
    eyebrow: 'Mentor Overview',
    title: 'Mentor Dashboard',
    subtitle: 'Track check-ins, progress, and blockers for the interns assigned to you.',
    emptyInterns: 'No interns are assigned to you yet. Ask an admin to assign interns.',
  },
  intern: {
    eyebrow: 'My Progress',
    title: 'My Progress',
    subtitle: 'Your own check-ins, statuses, and weekly activity.',
    emptyInterns: 'No data yet.',
  },
};

export default function AdminDashboardPage({ scope = 'admin' }) {
  const copy = SCOPE_COPY[scope] || SCOPE_COPY.admin;
  const isAdminScope = scope === 'admin';
  const [selectedDate, setSelectedDate] = useState(getTodayInputValue);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');

  async function loadDashboard(targetDate) {
    setLoading(true);
    setError('');
    try {
      const data = isAdminScope
        ? await fetchAdminStats({ date: targetDate })
        : await fetchMyStats({ date: targetDate });
      setStats(data);
    } catch (err) {
      setError(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard(selectedDate);
  }, [selectedDate, scope]);

  async function handleExport(range) {
    setExporting(range);
    try {
      await downloadCsvReport({ range, date: selectedDate });
    } catch (err) {
      setError(err.message || 'Failed to export CSV report.');
    } finally {
      setExporting('');
    }
  }

  const totalStatuses = stats
    ? stats.statusBreakdown.Completed +
      stats.statusBreakdown['In Progress'] +
      stats.statusBreakdown.Blocked
    : 0;

  return (
    <section className="page-section">
      <div className="page-header split">
        <div>
          <span className="eyebrow">{copy.eyebrow}</span>
          <h1>{copy.title}</h1>
          <p className="subtitle">
            {copy.subtitle}
            {stats?.storageMode
              ? ` · Storage: ${stats.storageMode === 'mongodb' ? 'MongoDB' : 'JSON file'}`
              : ''}
          </p>
        </div>

        <div className="header-actions wrap">
          <label className="date-pill">
            <Calendar size={15} />
            <input
              type="date"
              aria-label="Dashboard date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getTodayInputValue())}
            />
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleExport('daily')}
            disabled={Boolean(exporting)}
          >
            <Download size={15} />
            <span>{exporting === 'daily' ? 'Exporting...' : 'Daily CSV'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => handleExport('weekly')}
            disabled={Boolean(exporting)}
          >
            <Download size={15} />
            <span>{exporting === 'weekly' ? 'Exporting...' : 'Weekly CSV'}</span>
          </button>
          {isAdminScope && (
            <>
              <Link to="/admin/people" className="btn btn-secondary">
                <Users size={15} />
                <span>Mentors &amp; Interns</span>
              </Link>
              <Link to="/admin/invites" className="btn btn-secondary">
                <UserPlus size={15} />
                <span>Invite Users</span>
              </Link>
              <Link to="/admin/change-password" className="btn btn-secondary">
                <KeyRound size={15} />
                <span>Change Password</span>
              </Link>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => loadDashboard(selectedDate)}
            disabled={loading}
            aria-label="Refresh dashboard"
            title="Refresh metrics"
          >
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <div className="alert-body">
            <AlertTriangle size={18} className="alert-icon" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {loading && !stats ? (
        <div className="kpi-grid">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="card kpi-card skeleton-card">
              <div className="skeleton-line short" />
              <div className="skeleton-line big" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      ) : (
        stats && (
          <>
            <div className="kpi-grid">
              <div className="card kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Total Interns</span>
                  <span className="kpi-icon indigo">
                    <Users size={18} />
                  </span>
                </div>
                <strong className="kpi-value">{stats.totalInterns}</strong>
                <span className="kpi-meta">Registered team interns</span>
              </div>

              <div className="card kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Daily Submissions</span>
                  <span className="kpi-icon teal">
                    <CheckCircle2 size={18} />
                  </span>
                </div>
                <strong className="kpi-value">{stats.dailySubmissions}</strong>
                <span className="kpi-meta">
                  {stats.submittedInternsToday} of {stats.totalInterns} interns checked in on{' '}
                  {stats.date}
                </span>
              </div>

              <div className="card kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Pending Updates</span>
                  <span className="kpi-icon amber">
                    <Clock size={18} />
                  </span>
                </div>
                <strong className="kpi-value">{stats.pendingUpdates}</strong>
                <span className="kpi-meta">
                  {stats.pendingUpdates === 0
                    ? 'All interns submitted!'
                    : 'Interns yet to submit for selected date'}
                </span>
              </div>

              <div className="card kpi-card">
                <div className="kpi-top">
                  <span className="kpi-label">Weekly Activity</span>
                  <span className="kpi-icon slate">
                    <Activity size={18} />
                  </span>
                </div>
                <strong className="kpi-value">{stats.weeklySubmissions}</strong>
                <span className="kpi-meta">
                  Submissions in 7-day window · {stats.statusBreakdown.Blocked} blocked overall
                </span>
              </div>
            </div>

            <div className="dashboard-grid">
              <div className="card panel-card span-2">
                <div className="panel-header">
                  <div>
                    <h2>Weekly Activity</h2>
                    <p>Daily submissions over the 7 days ending {stats.date}</p>
                  </div>
                </div>
                <WeeklyActivityChart days={stats.weeklyActivity} />
              </div>

              <div className="card panel-card">
                <div className="panel-header">
                  <div>
                    <h2>Status Breakdown</h2>
                    <p>All {stats.totalUpdates} recorded updates</p>
                  </div>
                </div>

                <div className="breakdown-list">
                  {[
                    {
                      label: 'Completed',
                      count: stats.statusBreakdown.Completed,
                      cls: 'completed',
                    },
                    {
                      label: 'In Progress',
                      count: stats.statusBreakdown['In Progress'],
                      cls: 'progress',
                    },
                    {
                      label: 'Blocked',
                      count: stats.statusBreakdown.Blocked,
                      cls: 'blocked',
                    },
                  ].map((row) => {
                    const pct =
                      totalStatuses > 0 ? Math.round((row.count / totalStatuses) * 100) : 0;
                    return (
                      <div key={row.label} className="breakdown-item">
                        <div className="breakdown-row">
                          <span>{row.label}</span>
                          <strong>
                            {row.count} ({pct}%)
                          </strong>
                        </div>
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${row.cls}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="card panel-card table-section">
              <div className="panel-header">
                <div>
                  <h2>Intern Submission Status ({stats.date})</h2>
                  <p>Track daily compliance and pending check-ins per intern</p>
                </div>
                <Link to="/updates" className="btn btn-secondary btn-sm">
                  <span>Review all updates</span>
                  <ArrowRight size={14} />
                </Link>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Intern</th>
                      <th>Department</th>
                      <th>Check-in ({stats.date})</th>
                      <th>Latest Status</th>
                      <th>Total Updates</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.interns.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="table-empty">
                          {copy.emptyInterns}
                        </td>
                      </tr>
                    ) : (
                      stats.interns.map((intern) => (
                        <tr key={intern.id}>
                          <td>
                            <div className="table-user">
                              <strong>{intern.name}</strong>
                              <span>{intern.email}</span>
                            </div>
                          </td>
                          <td>{intern.department}</td>
                          <td>
                            {intern.submittedToday ? (
                              <span className="pill-badge submitted">Submitted</span>
                            ) : (
                              <span className="pill-badge pending">Pending</span>
                            )}
                          </td>
                          <td>
                            {intern.todayStatus ? (
                              <StatusBadge status={intern.todayStatus} />
                            ) : (
                              <span className="muted-text">—</span>
                            )}
                          </td>
                          <td>{intern.totalUpdates}</td>
                          <td>
                            <Link
                              to={`/updates?name=${encodeURIComponent(intern.name)}`}
                              className="table-link"
                            >
                              View history
                            </Link>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card panel-card table-section">
              <div className="panel-header">
                <div>
                  <h2>Recent Updates</h2>
                  <p>Latest submissions requiring review or feedback</p>
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Intern</th>
                      <th>Did Today</th>
                      <th>Status</th>
                      <th>Feedback</th>
                      <th>Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.recentUpdates.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="table-empty">
                          No updates submitted yet.
                        </td>
                      </tr>
                    ) : (
                      stats.recentUpdates.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <Link
                              to={`/updates?name=${encodeURIComponent(item.internName)}`}
                              className="table-link strong"
                            >
                              {item.internName}
                            </Link>
                          </td>
                          <td className="truncate-cell">{item.didToday}</td>
                          <td>
                            <StatusBadge status={item.status} />
                          </td>
                          <td>
                            {item.comments?.length > 0 ? (
                              <span className="pill-badge submitted">
                                {item.comments.length}{' '}
                                {item.comments.length === 1 ? 'comment' : 'comments'}
                              </span>
                            ) : (
                              <span className="muted-text">No feedback</span>
                            )}
                          </td>
                          <td className="muted-text">
                            {new Date(item.createdAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )
      )}
    </section>
  );
}
