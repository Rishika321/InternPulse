import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  Users,
} from 'lucide-react';
import { validateInviteToken } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import { homePathForRole } from '../utils/roles';

export default function LoginPage() {
  const { login, register, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const inviteToken = (searchParams.get('invite') || '').trim();

  const [portal, setPortal] = useState('intern'); // 'intern' | 'mentor' | 'admin'
  const [inviteState, setInviteState] = useState({
    loading: Boolean(inviteToken),
    valid: false,
    error: '',
    expiresAt: '',
    role: 'intern',
  });
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    department: 'Engineering',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(homePathForRole(user.role), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  useEffect(() => {
    let active = true;
    if (!inviteToken) {
      setInviteState({ loading: false, valid: false, error: '', expiresAt: '', role: 'intern' });
      return () => {
        active = false;
      };
    }

    setPortal('intern');
    setError('');
    setFieldErrors({});
    setInviteState({ loading: true, valid: false, error: '', expiresAt: '', role: 'intern' });

    validateInviteToken(inviteToken)
      .then((data) => {
        if (!active) return;
        const inv = data.invite;
        setPortal(inv.role === 'mentor' ? 'mentor' : 'intern');
        setForm((prev) => ({
          ...prev,
          email: inv.email || '',
          name: inv.name || '',
          department: inv.department || 'Engineering',
          password: '',
        }));
        setInviteState({
          loading: false,
          valid: true,
          error: '',
          expiresAt: inv.expiresAt || '',
          role: inv.role === 'mentor' ? 'mentor' : 'intern',
        });
      })
      .catch((err) => {
        if (!active) return;
        setInviteState({
          loading: false,
          valid: false,
          error: err.message || 'This invitation link is invalid or has expired.',
          expiresAt: '',
          role: 'intern',
        });
      });

    return () => {
      active = false;
    };
  }, [inviteToken]);

  function clearInviteMode() {
    setSearchParams({}, { replace: true });
    setFieldErrors({});
    setError('');
    setForm((prev) => ({ ...prev, name: '', password: '' }));
  }

  function switchPortal(nextPortal) {
    if (inviteToken) {
      clearInviteMode();
    }
    setPortal(nextPortal);
    setFieldErrors({});
    setError('');
  }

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

    const isAcceptingInvite = Boolean(inviteToken && inviteState.valid);
    const errors = {};
    if (isAcceptingInvite && !form.name.trim()) {
      errors.name = 'Full name is required.';
    }
    if (!form.email.trim()) {
      errors.email = 'Email is required.';
    }
    if (!form.password) {
      errors.password = 'Password is required.';
    } else if (isAcceptingInvite && form.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      if (isAcceptingInvite) {
        const createdUser = await register({
          inviteToken,
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          department: form.department.trim() || 'Engineering',
        });
        navigate(homePathForRole(createdUser.role), { replace: true });
      } else {
        const loggedInUser = await login({
          email: form.email.trim(),
          password: form.password,
          portalRole: portal,
        });
        navigate(homePathForRole(loggedInUser.role), { replace: true });
      }
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length > 0) {
        setFieldErrors(err.fields);
      }
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const isInviteFlow = Boolean(inviteToken);
  const showInviteRegistrationForm = isInviteFlow && inviteState.valid;
  const inviteRoleLabel = inviteState.role === 'mentor' ? 'Mentor' : 'Intern';

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <div className="auth-hero">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <Sparkles size={19} />
            </span>
            <span className="brand-text">
              <strong>InternPulse</strong>
              <span>Company Standup &amp; Ops Dashboard</span>
            </span>
          </div>

          <h1>Track daily intern progress with clarity.</h1>
          <p>
            Role-based standup workspace for engineering interns and team leads. Log daily work,
            flag blockers early, leave manager feedback, and export reports.
          </p>
        </div>

        <div className="card auth-card">
          <div className="portal-switcher" role="tablist" aria-label="Login portal selection">
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'intern'}
              className={`portal-tab ${portal === 'intern' ? 'active' : ''}`}
              onClick={() => switchPortal('intern')}
            >
              <UserCheck size={16} />
              <span>Intern Login</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'mentor'}
              className={`portal-tab ${portal === 'mentor' ? 'active' : ''}`}
              onClick={() => switchPortal('mentor')}
            >
              <Users size={16} />
              <span>Mentor Login</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'admin'}
              className={`portal-tab ${portal === 'admin' ? 'active' : ''}`}
              onClick={() => switchPortal('admin')}
            >
              <ShieldCheck size={16} />
              <span>Admin Login</span>
            </button>
          </div>

          <div className="auth-card-head">
            <h2>
              {portal === 'admin'
                ? 'Admin & Manager Sign In'
                : showInviteRegistrationForm
                ? `Accept ${inviteRoleLabel} Invitation`
                : portal === 'mentor'
                ? 'Mentor Sign In'
                : 'Intern Sign In'}
            </h2>
            <p>
              {portal === 'admin'
                ? 'Access analytics, pending submissions, feedback tools, and CSV reports.'
                : showInviteRegistrationForm
                ? `Set your password to activate your invited ${inviteRoleLabel.toLowerCase()} account.`
                : portal === 'mentor'
                ? 'Review updates and progress for the interns assigned to you.'
                : 'Log your daily standup update and view your own progress.'}
            </p>
          </div>

          {isInviteFlow && inviteState.loading ? (
            <div className="invite-status-box" role="status">
              <div className="spinner" />
              <p>Verifying invitation link...</p>
            </div>
          ) : isInviteFlow && inviteState.error ? (
            <div className="invite-error-panel">
              <div className="alert alert-error" role="alert">
                <div className="alert-body">
                  <AlertTriangle size={17} className="alert-icon" />
                  <span>{inviteState.error}</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={clearInviteMode}
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="alert alert-error" role="alert">
                  <div className="alert-body">
                    <AlertTriangle size={17} className="alert-icon" />
                    <span>{error}</span>
                  </div>
                </div>
              )}

              <form className="auth-form" onSubmit={handleSubmit} noValidate>
                {showInviteRegistrationForm && (
                  <>
                    <div className="field">
                      <label htmlFor="auth-name">
                        <User size={15} />
                        <span>Full Name</span>
                        <span className="required-mark">*</span>
                      </label>
                      <input
                        id="auth-name"
                        name="name"
                        type="text"
                        placeholder="e.g. Priya Sharma"
                        value={form.name}
                        onChange={handleChange}
                        aria-invalid={Boolean(fieldErrors.name)}
                      />
                      {fieldErrors.name && <p className="field-error">{fieldErrors.name}</p>}
                    </div>

                    <div className="field">
                      <label htmlFor="auth-dept">
                        <Building2 size={15} />
                        <span>Team / Department</span>
                      </label>
                      <input
                        id="auth-dept"
                        name="department"
                        type="text"
                        placeholder="e.g. Frontend, Backend, Platform"
                        value={form.department}
                        onChange={handleChange}
                      />
                    </div>
                  </>
                )}

                <div className="field">
                  <label htmlFor="auth-email">
                    <Mail size={15} />
                    <span>Work Email</span>
                    <span className="required-mark">*</span>
                  </label>
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    placeholder="you@company.com"
                    value={form.email}
                    onChange={handleChange}
                    readOnly={showInviteRegistrationForm}
                    aria-invalid={Boolean(fieldErrors.email)}
                    autoComplete="email"
                  />
                  {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}
                </div>

                <div className="field">
                  <label htmlFor="auth-password">
                    <Lock size={15} />
                    <span>{showInviteRegistrationForm ? 'Create Password' : 'Password'}</span>
                    <span className="required-mark">*</span>
                  </label>
                  <input
                    id="auth-password"
                    name="password"
                    type="password"
                    placeholder={
                      showInviteRegistrationForm ? 'At least 6 characters' : 'Enter your password'
                    }
                    value={form.password}
                    onChange={handleChange}
                    aria-invalid={Boolean(fieldErrors.password)}
                    autoComplete={showInviteRegistrationForm ? 'new-password' : 'current-password'}
                  />
                  {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}
                </div>

                <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
                  <span>
                    {submitting
                      ? 'Authenticating...'
                      : portal === 'admin'
                      ? 'Sign in to Admin Portal'
                      : showInviteRegistrationForm
                      ? `Activate ${inviteRoleLabel} Account`
                      : portal === 'mentor'
                      ? 'Sign in as Mentor'
                      : 'Sign in as Intern'}
                  </span>
                  <ArrowRight size={16} />
                </button>
              </form>

              {portal !== 'admin' && (
                <div className="auth-switch">
                  {showInviteRegistrationForm ? (
                    <p>
                      Already activated your account?{' '}
                      <button type="button" className="text-link-btn" onClick={clearInviteMode}>
                        Sign in instead
                      </button>
                    </p>
                  ) : (
                    <p>
                      Accounts are invite-only. Contact your admin for an invitation link.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
