import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  LayoutGrid,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Table2,
  X,
} from 'lucide-react';
import { downloadCsvReport } from '../api/admin';
import { addUpdateFeedback, fetchUpdates } from '../api/updates';
import StatusBadge from '../components/StatusBadge';
import UpdateActions from '../components/UpdateActions';
import { useAuth } from '../context/AuthContext';

function formatTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;

  const diffSeconds = Math.round((Date.now() - date.getTime()) / 1000);
  let relative = '';
  if (diffSeconds < 60) {
    relative = 'Just now';
  } else if (diffSeconds < 3600) {
    relative = `${Math.floor(diffSeconds / 60)}m ago`;
  } else if (diffSeconds < 86400) {
    relative = `${Math.floor(diffSeconds / 3600)}h ago`;
  } else {
    relative = `${Math.floor(diffSeconds / 86400)}d ago`;
  }

  const exact = date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  return { relative, exact };
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getTodayInputValue() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function UpdatesListPage() {
  const { isAdmin, isMentor } = useAuth();
  const isIntern = !isAdmin && !isMentor;
  const canComment = isAdmin || isMentor;
  const [searchParams, setSearchParams] = useSearchParams();

  const activeName = searchParams.get('name') || '';
  const activeDate = searchParams.get('date') || '';
  const activeStatus = searchParams.get('status') || '';

  const [nameInput, setNameInput] = useState(activeName);
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'table'
  const [updates, setUpdates] = useState([]);
  const [names, setNames] = useState([]);
  const [storageMode, setStorageMode] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);

  // Per-update feedback input state (for admins)
  const [commentDrafts, setCommentDrafts] = useState({});
  const [commentBusyId, setCommentBusyId] = useState('');
  const [commentError, setCommentError] = useState({});

  useEffect(() => {
    setNameInput(activeName);
  }, [activeName]);

  const updateFilterParams = useCallback(
    (patch, replace = false) => {
      const next = new URLSearchParams(searchParams);
      for (const [key, val] of Object.entries(patch)) {
        if (val && String(val).trim()) {
          next.set(key, String(val).trim());
        } else {
          next.delete(key);
        }
      }
      setSearchParams(next, { replace });
    },
    [searchParams, setSearchParams]
  );

  // Debounce text input -> URL search param
  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = nameInput.trim();
      if (trimmed !== activeName) {
        updateFilterParams({ name: trimmed }, true);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [nameInput, activeName, updateFilterParams]);

  const loadUpdates = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchUpdates({
        name: activeName,
        date: activeDate,
        status: activeStatus,
      });
      setUpdates(data.updates || []);
      setNames(data.names || []);
      setStorageMode(data.storageMode || '');
    } catch (err) {
      setError(err.message || 'Failed to load updates.');
    } finally {
      setLoading(false);
    }
  }, [activeName, activeDate, activeStatus]);

  useEffect(() => {
    loadUpdates();
  }, [loadUpdates]);

  function clearAllFilters() {
    setNameInput('');
    setSearchParams({});
  }

  async function handleExportFiltered() {
    setExporting(true);
    try {
      await downloadCsvReport({
        range: activeDate ? 'daily' : 'weekly',
        date: activeDate || getTodayInputValue(),
        name: activeName,
        status: activeStatus,
      });
    } catch (err) {
      setError(err.message || 'Failed to export CSV.');
    } finally {
      setExporting(false);
    }
  }

  async function handleFeedbackSubmit(e, updateId) {
    e.preventDefault();
    const text = (commentDrafts[updateId] || '').trim();
    if (!text) {
      setCommentError((prev) => ({
        ...prev,
        [updateId]: 'Please enter a comment before posting.',
      }));
      return;
    }

    setCommentBusyId(updateId);
    setCommentError((prev) => ({ ...prev, [updateId]: '' }));
    try {
      const data = await addUpdateFeedback(updateId, text);
      setUpdates((prev) => prev.map((u) => (u.id === updateId ? data.update : u)));
      setCommentDrafts((prev) => ({ ...prev, [updateId]: '' }));
    } catch (err) {
      setCommentError((prev) => ({
        ...prev,
        [updateId]: err.message || 'Failed to post feedback.',
      }));
    } finally {
      setCommentBusyId('');
    }
  }

  const hasActiveFilters = Boolean(activeName || activeDate || activeStatus);

  return (
    <section className="page-section">
      <div className="page-header split">
        <div>
          <span className="eyebrow">Team Feed · Newest First</span>
          <h1>All intern updates</h1>
          <p className="subtitle">
            {loading
              ? 'Loading updates...'
              : `${updates.length} ${updates.length === 1 ? 'update' : 'updates'}`}
            {activeName ? ` · Name: "${activeName}"` : ''}
            {activeDate ? ` · Date: ${activeDate}` : ''}
            {activeStatus ? ` · Status: ${activeStatus}` : ''}
            {storageMode ? ` · ${storageMode === 'mongodb' ? 'MongoDB' : 'JSON file'}` : ''}
          </p>
        </div>

        <div className="header-actions wrap">
          <div className="view-toggle" role="group" aria-label="View mode">
            <button
              type="button"
              className={`view-btn ${viewMode === 'cards' ? 'active' : ''}`}
              onClick={() => setViewMode('cards')}
              title="Card view"
            >
              <LayoutGrid size={15} />
              <span>Cards</span>
            </button>
            <button
              type="button"
              className={`view-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Table view"
            >
              <Table2 size={15} />
              <span>Table</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportFiltered}
            disabled={exporting}
            title="Export CSV"
          >
            <Download size={15} />
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadUpdates}
            disabled={loading}
            title="Refresh updates"
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>

          {!isAdmin && !isMentor && (
            <Link to="/" className="btn btn-primary">
              <Plus size={16} />
              <span>New Update</span>
            </Link>
          )}
        </div>
      </div>

      <div className="card filter-card">
        <div className="filter-controls-row">
          <div className="search-box flex-grow">
            <Search size={17} className="search-icon" aria-hidden="true" />
            <input
              type="search"
              aria-label="Filter updates by intern name"
              placeholder="Search by intern name..."
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
            />
            {nameInput && (
              <button
                type="button"
                className="clear-btn"
                onClick={() => {
                  setNameInput('');
                  updateFilterParams({ name: '' });
                }}
                aria-label="Clear name filter"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="date-filter-group">
            <label className="date-pill">
              <Calendar size={15} />
              <input
                type="date"
                aria-label="Filter by date"
                value={activeDate}
                onChange={(e) => updateFilterParams({ date: e.target.value })}
              />
            </label>
            <button
              type="button"
              className={`btn btn-sm ${
                activeDate === getTodayInputValue() ? 'btn-primary' : 'btn-secondary'
              }`}
              onClick={() =>
                updateFilterParams({
                  date: activeDate === getTodayInputValue() ? '' : getTodayInputValue(),
                })
              }
            >
              Today
            </button>
          </div>

          <select
            aria-label="Filter by status"
            className="status-select"
            value={activeStatus}
            onChange={(e) => updateFilterParams({ status: e.target.value })}
          >
            <option value="">All statuses</option>
            <option value="Completed">Completed</option>
            <option value="In Progress">In Progress</option>
            <option value="Blocked">Blocked</option>
          </select>

          {hasActiveFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearAllFilters}>
              Reset filters
            </button>
          )}
        </div>

        {names.length > 0 && (
          <div className="filter-pills" role="group" aria-label="Filter by intern">
            <button
              type="button"
              className={`pill ${activeName === '' ? 'active' : ''}`}
              onClick={() => {
                setNameInput('');
                updateFilterParams({ name: '' });
              }}
            >
              All interns
            </button>
            {names.map((intern) => {
              const isSelected = activeName.toLowerCase() === intern.toLowerCase();
              return (
                <button
                  key={intern}
                  type="button"
                  className={`pill ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    const next = isSelected ? '' : intern;
                    setNameInput(next);
                    updateFilterParams({ name: next });
                  }}
                >
                  {intern}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          <div className="alert-body">
            <AlertTriangle size={18} className="alert-icon" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {loading && updates.length === 0 ? (
        <div className="updates-list">
          {[1, 2].map((n) => (
            <div key={n} className="card update-card skeleton-card">
              <div className="skeleton-line short" />
              <div className="skeleton-line" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      ) : !loading && !error && updates.length === 0 ? (
        <div className="card empty-state">
          {hasActiveFilters ? (
            <>
              <h2>No matching updates found</h2>
              <p>Try adjusting the intern name, date, or status filter.</p>
              <button type="button" className="btn btn-secondary" onClick={clearAllFilters}>
                Clear all filters
              </button>
            </>
          ) : (
            <>
              <h2>No daily updates yet</h2>
              {isAdmin || isMentor ? (
                <p>
                  {isMentor
                    ? 'Updates from interns assigned to you will appear here.'
                    : 'Updates will appear here once interns start submitting.'}
                </p>
              ) : (
                <>
                  <p>Log what you worked on today to see it here.</p>
                  <Link to="/" className="btn btn-primary">
                    <Plus size={16} />
                    <span>Submit first update</span>
                  </Link>
                </>
              )}
            </>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="card panel-card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Intern</th>
                  <th>Status</th>
                  <th>Did Today</th>
                  <th>Plan Tomorrow</th>
                  <th>Blockers</th>
                  <th>Feedback</th>
                  <th>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {updates.map((item) => {
                  const time = formatTimestamp(item.createdAt);
                  return (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          className="table-link strong"
                          onClick={() => {
                            setNameInput(item.internName);
                            updateFilterParams({ name: item.internName });
                          }}
                        >
                          {item.internName}
                        </button>
                      </td>
                      <td>
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="table-prose">{item.didToday}</td>
                      <td className="table-prose">{item.planTomorrow}</td>
                      <td className="table-prose">
                        {item.blockers ? (
                          <span className="blocker-inline">{item.blockers}</span>
                        ) : (
                          <span className="muted-text">None</span>
                        )}
                      </td>
                      <td>
                        {item.comments?.length > 0 ? (
                          <div className="table-comments">
                            {item.comments.map((c) => (
                              <div key={c.id} className="mini-comment">
                                <strong>{c.authorName}:</strong> {c.text}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="muted-text">—</span>
                        )}
                      </td>
                      <td className="muted-text">{time ? time.exact : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="updates-list">
          {updates.map((item) => {
            const time = formatTimestamp(item.createdAt);
            const hasBlockers = Boolean(item.blockers && item.blockers.trim());
            const comments = Array.isArray(item.comments) ? item.comments : [];

            return (
              <article key={item.id} className="card update-card">
                <header className="update-card-header">
                  <div className="header-left-group">
                    <button
                      type="button"
                      className="author-chip"
                      onClick={() => {
                        setNameInput(item.internName);
                        updateFilterParams({ name: item.internName });
                      }}
                      title={`Filter updates by ${item.internName}`}
                    >
                      <span className="avatar" aria-hidden="true">
                        {getInitials(item.internName)}
                      </span>
                      <span className="author-name">{item.internName}</span>
                    </button>
                    <StatusBadge status={item.status} />
                  </div>

                  {time && (
                    <time className="timestamp" dateTime={item.createdAt} title={time.exact}>
                      <Clock size={14} />
                      <span>{time.relative}</span>
                      <span className="dot" aria-hidden="true">
                        ·
                      </span>
                      <span>{time.exact}</span>
                    </time>
                  )}
                </header>

                <div className="update-sections">
                  <div className="update-block">
                    <h3>
                      <CheckCircle2 size={15} className="icon-today" />
                      <span>Did Today</span>
                    </h3>
                    <p>{item.didToday}</p>
                  </div>

                  <div className="update-block">
                    <h3>
                      <CalendarClock size={15} className="icon-tomorrow" />
                      <span>Plan for Tomorrow</span>
                    </h3>
                    <p>{item.planTomorrow}</p>
                  </div>

                  <div className={`update-block ${hasBlockers ? 'blocker-active' : 'blocker-none'}`}>
                    <h3>
                      <AlertTriangle
                        size={15}
                        className={hasBlockers ? 'icon-blocker' : 'icon-muted'}
                      />
                      <span>Blockers</span>
                    </h3>
                    <p>{hasBlockers ? item.blockers : 'No blockers reported.'}</p>
                  </div>
                </div>

                {isIntern && (
                  <UpdateActions
                    update={item}
                    onSaved={(saved) => setUpdates((prev) => prev.map((u) => (u.id === saved.id ? saved : u)))}
                    onDeleted={(id) => setUpdates((prev) => prev.filter((u) => u.id !== id))}
                    onRefresh={loadUpdates}
                  />
                )}

                {(comments.length > 0 || canComment) && (
                  <div className="feedback-section">
                    <div className="feedback-heading">
                      <MessageSquare size={14} />
                      <span>Feedback ({comments.length})</span>
                    </div>

                    {comments.length > 0 && (
                      <ul className="comments-list">
                        {comments.map((c) => {
                          const cTime = formatTimestamp(c.createdAt);
                          return (
                            <li key={c.id} className="comment-item">
                              <div className="comment-meta">
                                <strong>{c.authorName}</strong>
                                <span className="role-tag">{c.authorRole === 'mentor' ? 'Mentor' : 'Admin'}</span>
                                {cTime && <span className="comment-time">{cTime.relative}</span>}
                              </div>
                              <p>{c.text}</p>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {canComment && (
                      <form
                        className="feedback-form"
                        onSubmit={(e) => handleFeedbackSubmit(e, item.id)}
                      >
                        <input
                          type="text"
                          maxLength={1000}
                          aria-label={`Add feedback for ${item.internName}`}
                          placeholder="Add feedback or a review comment..."
                          value={commentDrafts[item.id] || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCommentDrafts((prev) => ({ ...prev, [item.id]: val }));
                            if (commentError[item.id]) {
                              setCommentError((prev) => ({ ...prev, [item.id]: '' }));
                            }
                          }}
                        />
                        <button
                          type="submit"
                          className="btn btn-secondary btn-sm"
                          disabled={commentBusyId === item.id}
                        >
                          <Send size={14} />
                          <span>{commentBusyId === item.id ? 'Posting...' : 'Post'}</span>
                        </button>
                      </form>
                    )}

                    {commentError[item.id] && (
                      <p className="field-error">{commentError[item.id]}</p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
