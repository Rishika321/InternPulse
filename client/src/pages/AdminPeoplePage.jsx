import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, RefreshCw, UserPlus } from 'lucide-react';
import {
  assignIntern,
  fetchInterns,
  fetchMentors,
  setUserDisabled,
  unassignIntern,
} from '../api/admin';

export default function AdminPeoplePage() {
  const [mentors, setMentors] = useState([]);
  const [interns, setInterns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [m, i] = await Promise.all([fetchMentors(), fetchInterns()]);
      setMentors(m.mentors || []);
      setInterns(i.interns || []);
    } catch (err) {
      setError(err.message || 'Failed to load mentors and interns.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(id, action) {
    setBusyId(id);
    setError('');
    try {
      await action();
      await load();
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setBusyId('');
    }
  }

  function handleAssign(intern, mentorId) {
    return run(intern.id, () =>
      mentorId ? assignIntern(intern.id, mentorId) : unassignIntern(intern.id)
    );
  }

  const activeMentors = mentors.filter((m) => !m.disabled);

  return (
    <section className="page-section">
      <div className="page-header split">
        <div>
          <span className="eyebrow">Team Management</span>
          <h1>Mentors &amp; Interns</h1>
          <p className="subtitle">
            Assign, reassign, or unassign interns. Each intern has at most one mentor, and mentors
            only see the interns assigned to them.
          </p>
        </div>
        <div className="header-actions wrap">
          <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
          <Link to="/admin/invites" className="btn btn-secondary">
            <UserPlus size={15} />
            <span>Invite Users</span>
          </Link>
          <Link to="/admin" className="btn btn-secondary">
            <ArrowLeft size={15} />
            <span>Dashboard</span>
          </Link>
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

      <div className="card panel-card">
        <div className="panel-header">
          <div>
            <h2>Mentors ({mentors.length})</h2>
            <p>Invite mentors from the Invite Users page.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mentor</th>
                <th>Department</th>
                <th>Assigned Interns</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {mentors.length === 0 ? (
                <tr>
                  <td colSpan={5} className="table-empty">
                    {loading ? 'Loading mentors...' : 'No mentors yet. Invite one to get started.'}
                  </td>
                </tr>
              ) : (
                mentors.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="table-user">
                        <strong>{m.name}</strong>
                        <span>{m.email}</span>
                      </div>
                    </td>
                    <td>{m.department}</td>
                    <td>{m.internCount}</td>
                    <td>
                      <span className={`pill-badge ${m.disabled ? 'revoked' : 'submitted'}`}>
                        {m.disabled ? 'Disabled' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyId === m.id}
                        onClick={() => run(m.id, () => setUserDisabled(m.id, !m.disabled))}
                      >
                        {m.disabled ? 'Enable' : 'Disable'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card panel-card">
        <div className="panel-header">
          <div>
            <h2>Interns ({interns.length})</h2>
            <p>Choose a mentor to assign or reassign; choose “Unassigned” to remove the assignment.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Intern</th>
                <th>Department</th>
                <th>Mentor</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {interns.length === 0 ? (
                <tr>
                  <td colSpan={5} className="table-empty">
                    {loading ? 'Loading interns...' : 'No interns yet.'}
                  </td>
                </tr>
              ) : (
                interns.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <div className="table-user">
                        <strong>{i.name}</strong>
                        <span>{i.email}</span>
                      </div>
                    </td>
                    <td>{i.department}</td>
                    <td>
                      <select
                        className="assign-select"
                        aria-label={`Mentor for ${i.name}`}
                        value={i.mentorId || ''}
                        disabled={busyId === i.id}
                        onChange={(e) => handleAssign(i, e.target.value)}
                      >
                        <option value="">Unassigned</option>
                        {mentors
                          .filter((m) => !m.disabled || m.id === i.mentorId)
                          .map((m) => (
                            <option key={m.id} value={m.id} disabled={m.disabled}>
                              {m.name}
                              {m.disabled ? ' (disabled)' : ''}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td>
                      <span className={`pill-badge ${i.disabled ? 'revoked' : 'submitted'}`}>
                        {i.disabled ? 'Disabled' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyId === i.id}
                        onClick={() => run(i.id, () => setUserDisabled(i.id, !i.disabled))}
                      >
                        {i.disabled ? 'Enable' : 'Disable'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {activeMentors.length === 0 && interns.length > 0 && (
          <p className="muted-text">No active mentors available. Invite a mentor to assign interns.</p>
        )}
      </div>
    </section>
  );
}
