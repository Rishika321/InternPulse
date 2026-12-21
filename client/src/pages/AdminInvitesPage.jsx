import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Mail,
  RefreshCw,
  Trash2,
  User,
  UserPlus,
} from 'lucide-react';
import { createInvite, fetchInvites, revokeInvite } from '../api/admin';

const INITIAL_FORM = {
  role: 'intern',
  email: '',
  name: '',
  department: 'Engineering',
  expiresInHours: '72',
};

const INVITE_STATUS_LABELS = {
  pending: { label: 'Pending', cls: 'pending' },
  used: { label: 'Accepted', cls: 'submitted' },
  expired: { label: 'Expired', cls: 'expired' },
  revoked: { label: 'Revoked', cls: 'revoked' },
};

export default function AdminInvitesPage() {
  const [form, setForm] = useState(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState('');
  const [error, setError] = useState('');
  const [createdLink, setCreatedLink] = useState(null);
  const [copied, setCopied] = useState(false);

  const loadInvites = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchInvites();
      setInvites(data.invites || []);
    } catch (err) {
      setError(err.message || 'Failed to load invitations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvites();
  }, [loadInvites]);

  function handleChange(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
    if (error) setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setCreatedLink(null);
    setCopied(false);

    const errors = {};
    if (!form.email.trim()) {
      errors.email = 'Email is required.';
    }
    const hours = Number(form.expiresInHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
      errors.expiresInHours = 'Expiry must be between 1 and 720 hours.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      const data = await createInvite({
        role: form.role,
        email: form.email.trim(),
        name: form.name.trim(),
        department: form.department.trim() || 'Engineering',
        expiresInHours: hours,
      });

      const fullUrl = `${window.location.origin}${data.invitePath}`;
      setCreatedLink({
        email: data.invite.email,
        role: data.invite.role,
        url: fullUrl,
        expiresAt: data.invite.expiresAt,
      });
      setForm(INITIAL_FORM);
      setFieldErrors({});
      await loadInvites();
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length > 0) {
        setFieldErrors(err.fields);
      }
      setError(err.message || 'Failed to create invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!createdLink?.url) return;
    try {
      await navigator.clipboard.writeText(createdLink.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Please copy the link manually.');
    }
  }

  async function handleRevoke(id) {
    setRevokingId(id);
    setError('');
    try {
      await revokeInvite(id);
      await loadInvites();
    } catch (err) {
      setError(err.message || 'Failed to revoke invitation.');
    } finally {
      setRevokingId('');
    }
  }

  return (
    <section className="page-section">
      <div className="page-header split">
        <div>
          <span className="eyebrow">Invite-Only Onboarding</span>
          <h1>User Invitations</h1>
          <p className="subtitle">
            Generate single-use, expiring invitation links so only approved mentors and interns can register.
          </p>
        </div>

        <div className="header-actions wrap">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadInvites}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
          <Link to="/admin" className="btn btn-secondary">
            <ArrowLeft size={15} />
            <span>Back to Dashboard</span>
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

      {createdLink && (
        <div className="alert alert-success invite-created-alert" role="status">
          <div className="invite-link-content">
            <div className="alert-body">
              <CheckCircle2 size={19} className="alert-icon" />
              <div>
                <strong>Invitation created for {createdLink.email}</strong>
                <p>
                  Share this single-use link (expires{' '}
                  {new Date(createdLink.expiresAt).toLocaleString()}). It will not be shown again.
                </p>
              </div>
            </div>
            <div className="invite-copy-row">
              <input
                type="text"
                readOnly
                aria-label="Generated invitation link"
                value={createdLink.url}
                onFocus={(e) => e.target.select()}
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="invites-layout">
        <form className="card form-card" onSubmit={handleSubmit} noValidate>
          <div className="panel-header">
            <div>
              <h2>Send New Invitation</h2>
              <p>Invited users set their own password. The role is fixed by the invitation you choose here.</p>
            </div>
          </div>

          <div className="filters-grid">
            <div className="field">
              <label htmlFor="invite-role">
                <UserPlus size={15} />
                <span>Invite As</span>
                <span className="required-mark">*</span>
              </label>
              <select id="invite-role" name="role" value={form.role} onChange={handleChange}>
                <option value="intern">Intern</option>
                <option value="mentor">Mentor</option>
              </select>
              {fieldErrors.role && <p className="field-error">{fieldErrors.role}</p>}
            </div>

            <div className="field">
              <label htmlFor="invite-email">
                <Mail size={15} />
                <span>Email</span>
                <span className="required-mark">*</span>
              </label>
              <input
                id="invite-email"
                name="email"
                type="email"
                placeholder="name@company.com"
                value={form.email}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.email)}
              />
              {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}
            </div>

            <div className="field">
              <label htmlFor="invite-name">
                <User size={15} />
                <span>Full Name</span>
                <span className="optional-tag">Optional</span>
              </label>
              <input
                id="invite-name"
                name="name"
                type="text"
                maxLength={80}
                placeholder="e.g. Priya Sharma"
                value={form.name}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}
            </div>

            <div className="field">
              <label htmlFor="invite-dept">
                <Building2 size={15} />
                <span>Department</span>
              </label>
              <input
                id="invite-dept"
                name="department"
                type="text"
                maxLength={60}
                placeholder="e.g. Frontend, Backend, Platform"
                value={form.department}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.department)}
              />
              {fieldErrors.department && <p className="field-error">{fieldErrors.department}</p>}
            </div>

            <div className="field">
              <label htmlFor="invite-expiry">
                <Clock size={15} />
                <span>Expires In</span>
              </label>
              <select
                id="invite-expiry"
                name="expiresInHours"
                value={form.expiresInHours}
                onChange={handleChange}
              >
                <option value="24">24 hours (1 day)</option>
                <option value="72">72 hours (3 days)</option>
                <option value="168">168 hours (7 days)</option>
                <option value="336">336 hours (14 days)</option>
              </select>
              {fieldErrors.expiresInHours && (
                <p className="field-error">{fieldErrors.expiresInHours}</p>
              )}
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <UserPlus size={15} />
              <span>{submitting ? 'Generating...' : 'Generate Invite Link'}</span>
            </button>
          </div>
        </form>

        <div className="card panel-card">
          <div className="panel-header">
            <div>
              <h2>Invitation History ({invites.length})</h2>
              <p>Track pending, accepted, expired, and revoked invitations</p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invitee</th>
                  <th>Department</th>
                  <th>Status</th>
                  <th>Expires</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {loading && invites.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="table-empty">
                      Loading invitations...
                    </td>
                  </tr>
                ) : invites.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="table-empty">
                      No invitations created yet.
                    </td>
                  </tr>
                ) : (
                  invites.map((inv) => {
                    const meta = INVITE_STATUS_LABELS[inv.status] || INVITE_STATUS_LABELS.pending;
                    return (
                      <tr key={inv.id}>
                        <td>
                          <div className="table-user">
                            <strong>{inv.name || inv.email}</strong>
                            <span>
                              {inv.email} · {inv.role === 'mentor' ? 'Mentor' : 'Intern'}
                            </span>
                          </div>
                        </td>
                        <td>{inv.department || 'Engineering'}</td>
                        <td>
                          <span className={`pill-badge ${meta.cls}`}>{meta.label}</span>
                        </td>
                        <td className="muted-text">
                          {inv.usedAt
                            ? `Accepted ${new Date(inv.usedAt).toLocaleDateString()}`
                            : new Date(inv.expiresAt).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                              })}
                        </td>
                        <td>
                          {inv.status === 'pending' ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={revokingId === inv.id}
                              onClick={() => handleRevoke(inv.id)}
                            >
                              <Trash2 size={14} />
                              <span>{revokingId === inv.id ? 'Revoking...' : 'Revoke'}</span>
                            </button>
                          ) : (
                            <span className="muted-text">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
