import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login, register, isAuthenticated, user } = useAuth();
  const navigate = useNavigate();

  const [portal, setPortal] = useState('intern'); // 'intern' | 'admin'
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' (intern only)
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
      navigate(user.role === 'admin' ? '/admin' : '/', { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  function switchPortal(nextPortal) {
    setPortal(nextPortal);
    setAuthMode('login');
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

  function fillDemo(role) {
    setError('');
    setFieldErrors({});
    if (role === 'admin') {
      setPortal('admin');
      setAuthMode('login');
      setForm((prev) => ({
        ...prev,
        email: 'admin@company.com',
        password: 'Admin@123',
      }));
    } else {
      setPortal('intern');
      setAuthMode('login');
      setForm((prev) => ({
        ...prev,
        email: 'aarav@company.com',
        password: 'Intern@123',
      }));
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const errors = {};
    if (portal === 'intern' && authMode === 'register' && !form.name.trim()) {
      errors.name = 'Full name is required.';
    }
    if (!form.email.trim()) {
      errors.email = 'Email is required.';
    }
    if (!form.password) {
      errors.password = 'Password is required.';
    } else if (authMode === 'register' && form.password.length < 6) {
      errors.password = 'Password must be at least 6 characters.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setSubmitting(true);
    try {
      if (portal === 'intern' && authMode === 'register') {
        const createdUser = await register({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          department: form.department.trim() || 'Engineering',
        });
        navigate(createdUser.role === 'admin' ? '/admin' : '/', { replace: true });
      } else {
        const loggedInUser = await login({
          email: form.email.trim(),
          password: form.password,
          portalRole: portal,
        });
        navigate(loggedInUser.role === 'admin' ? '/admin' : '/', { replace: true });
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

          <div className="demo-box">
            <h3>Demo Accounts (Click to autofill)</h3>
            <div className="demo-grid">
              <button
                type="button"
                className="demo-btn"
                onClick={() => fillDemo('intern')}
              >
                <UserCheck size={16} />
                <div>
                  <strong>Intern Portal</strong>
                  <span>aarav@company.com / Intern@123</span>
                </div>
              </button>
              <button
                type="button"
                className="demo-btn"
                onClick={() => fillDemo('admin')}
              >
                <ShieldCheck size={16} />
                <div>
                  <strong>Admin Portal</strong>
                  <span>admin@company.com / Admin@123</span>
                </div>
              </button>
            </div>
          </div>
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
                : authMode === 'register'
                ? 'Create Intern Account'
                : 'Intern Sign In'}
            </h2>
            <p>
              {portal === 'admin'
                ? 'Access analytics, pending submissions, feedback tools, and CSV reports.'
                : authMode === 'register'
                ? 'Register your intern profile to submit daily updates.'
                : 'Log your daily standup update and view team progress.'}
            </p>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              <div className="alert-body">
                <AlertTriangle size={17} className="alert-icon" />
                <span>{error}</span>
              </div>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            {portal === 'intern' && authMode === 'register' && (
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
                placeholder={portal === 'admin' ? 'admin@company.com' : 'you@company.com'}
                value={form.email}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.email)}
                autoComplete="email"
              />
              {fieldErrors.email && <p className="field-error">{fieldErrors.email}</p>}
            </div>

            <div className="field">
              <label htmlFor="auth-password">
                <Lock size={15} />
                <span>Password</span>
                <span className="required-mark">*</span>
              </label>
              <input
                id="auth-password"
                name="password"
                type="password"
                placeholder="Enter your password"
                value={form.password}
                onChange={handleChange}
                aria-invalid={Boolean(fieldErrors.password)}
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
              />
              {fieldErrors.password && <p className="field-error">{fieldErrors.password}</p>}
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              <span>
                {submitting
                  ? 'Authenticating...'
                  : portal === 'admin'
                  ? 'Sign in to Admin Portal'
                  : authMode === 'register'
                  ? 'Create Intern Account'
                  : 'Sign in as Intern'}
              </span>
              <ArrowRight size={16} />
            </button>
          </form>

          {portal === 'intern' && (
            <div className="auth-switch">
              {authMode === 'login' ? (
                <p>
                  New intern joining the team?{' '}
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      setAuthMode('register');
                      setError('');
                      setFieldErrors({});
                    }}
                  >
                    Create an intern account
                  </button>
                </p>
              ) : (
                <p>
                  Already have an intern account?{' '}
                  <button
                    type="button"
                    className="text-link-btn"
                    onClick={() => {
                      setAuthMode('login');
                      setError('');
                      setFieldErrors({});
                    }}
                  >
                    Sign in instead
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
