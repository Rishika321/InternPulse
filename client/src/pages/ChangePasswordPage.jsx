import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { changePassword } from '../api/auth';
import { useAuth } from '../context/AuthContext';
import { homePathForRole, ROLE_LABELS } from '../utils/roles';

const INITIAL_FORM = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
};

export default function ChangePasswordPage() {
  const { user } = useAuth();
  const homePath = homePathForRole(user?.role);
  const [form, setForm] = useState(INITIAL_FORM);
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    next: false,
    confirm: false,
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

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
    if (errorMessage) setErrorMessage('');
    if (successMessage) setSuccessMessage('');
  }

  function validateClient() {
    const errors = {};
    if (!form.currentPassword) {
      errors.currentPassword = 'Current password is required.';
    }
    if (!form.newPassword) {
      errors.newPassword = 'New password is required.';
    } else if (form.newPassword.length < 8) {
      errors.newPassword = 'New password must be at least 8 characters long.';
    } else if (!/[A-Za-z]/.test(form.newPassword) || !/\d/.test(form.newPassword)) {
      errors.newPassword = 'New password must include at least one letter and one number.';
    } else if (form.currentPassword && form.newPassword === form.currentPassword) {
      errors.newPassword = 'New password must be different from your current password.';
    }
    if (!form.confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password.';
    } else if (form.newPassword !== form.confirmPassword) {
      errors.confirmPassword = 'New password and confirmation do not match.';
    }
    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    const clientErrors = validateClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setSubmitting(true);
    try {
      const data = await changePassword(form);
      setSuccessMessage(data.message || 'Password changed successfully.');
      setForm(INITIAL_FORM);
      setFieldErrors({});
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length > 0) {
        setFieldErrors(err.fields);
      }
      setErrorMessage(err.message || 'Failed to update password.');
    } finally {
      setSubmitting(false);
    }
  }

  function toggleVisibility(key) {
    setShowPasswords((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <section className="page-section narrow">
      <div className="page-header split">
        <div>
          <span className="eyebrow">Account Security</span>
          <h1>Change Password</h1>
          <p className="subtitle">
            Update the password for your account ({user?.email}).
          </p>
        </div>

        <Link to={homePath} className="btn btn-secondary">
          <ArrowLeft size={15} />
          <span>Back</span>
        </Link>
      </div>

      {successMessage && (
        <div className="alert alert-success" role="status">
          <div className="alert-body">
            <CheckCircle2 size={18} className="alert-icon" />
            <div>
              <strong>{successMessage}</strong>
              <p>Use your new password the next time you sign in to the {ROLE_LABELS[user?.role] || 'Intern'} portal.</p>
            </div>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="alert alert-error" role="alert">
          <div className="alert-body">
            <AlertTriangle size={18} className="alert-icon" />
            <span>{errorMessage}</span>
          </div>
        </div>
      )}

      <form className="card form-card" onSubmit={handleSubmit} noValidate>
        <div className="security-banner">
          <ShieldCheck size={18} />
          <span>
            Passwords require at least 8 characters with a letter and a number, and are verified &amp; hashed securely.
          </span>
        </div>

        <div className="field">
          <label htmlFor="currentPassword">
            <Lock size={15} />
            <span>Current Password</span>
            <span className="required-mark">*</span>
          </label>
          <div className="password-input-wrap">
            <input
              id="currentPassword"
              name="currentPassword"
              type={showPasswords.current ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter current password"
              value={form.currentPassword}
              onChange={handleChange}
              aria-invalid={Boolean(fieldErrors.currentPassword)}
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => toggleVisibility('current')}
              aria-label={showPasswords.current ? 'Hide current password' : 'Show current password'}
            >
              {showPasswords.current ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {fieldErrors.currentPassword && (
            <p className="field-error">{fieldErrors.currentPassword}</p>
          )}
        </div>

        <div className="field">
          <div className="field-label-row">
            <label htmlFor="newPassword">
              <KeyRound size={15} />
              <span>New Password</span>
              <span className="required-mark">*</span>
            </label>
            <span className="char-count">Min 8 characters</span>
          </div>
          <div className="password-input-wrap">
            <input
              id="newPassword"
              name="newPassword"
              type={showPasswords.next ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={form.newPassword}
              onChange={handleChange}
              aria-invalid={Boolean(fieldErrors.newPassword)}
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => toggleVisibility('next')}
              aria-label={showPasswords.next ? 'Hide new password' : 'Show new password'}
            >
              {showPasswords.next ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {fieldErrors.newPassword && <p className="field-error">{fieldErrors.newPassword}</p>}
        </div>

        <div className="field">
          <label htmlFor="confirmPassword">
            <KeyRound size={15} />
            <span>Confirm Password</span>
            <span className="required-mark">*</span>
          </label>
          <div className="password-input-wrap">
            <input
              id="confirmPassword"
              name="confirmPassword"
              type={showPasswords.confirm ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Re-enter new password"
              value={form.confirmPassword}
              onChange={handleChange}
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
            />
            <button
              type="button"
              className="password-toggle-btn"
              onClick={() => toggleVisibility('confirm')}
              aria-label={showPasswords.confirm ? 'Hide confirm password' : 'Show confirm password'}
            >
              {showPasswords.confirm ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {fieldErrors.confirmPassword && (
            <p className="field-error">{fieldErrors.confirmPassword}</p>
          )}
        </div>

        <div className="form-actions">
          <Link to={homePath} className="btn btn-ghost">
            Cancel
          </Link>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <KeyRound size={15} />
            <span>{submitting ? 'Updating...' : 'Update Password'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
