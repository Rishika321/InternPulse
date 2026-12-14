import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Send,
  User,
} from 'lucide-react';
import { createUpdate } from '../api/updates';
import { useAuth } from '../context/AuthContext';

const STATUS_OPTIONS = [
  {
    value: 'Completed',
    label: 'Completed',
    description: 'Finished planned tasks',
    Icon: CheckCircle2,
    tone: 'completed',
  },
  {
    value: 'In Progress',
    label: 'In Progress',
    description: 'Actively working on goals',
    Icon: Clock3,
    tone: 'progress',
  },
  {
    value: 'Blocked',
    label: 'Blocked',
    description: 'Need help or unblocking',
    Icon: AlertTriangle,
    tone: 'blocked',
  },
];

export default function SubmitUpdatePage() {
  const { user } = useAuth();
  const [form, setForm] = useState({
    internName: user?.name || '',
    status: 'In Progress',
    didToday: '',
    planTomorrow: '',
    blockers: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedUpdate, setSubmittedUpdate] = useState(null);

  useEffect(() => {
    if (user?.name && !form.internName) {
      setForm((prev) => ({ ...prev, internName: user.name }));
    }
  }, [user, form.internName]);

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
    if (submitError) setSubmitError('');
  }

  function validateClient() {
    const errors = {};
    if (!form.internName.trim()) {
      errors.internName = 'Please enter your name.';
    }
    if (!form.didToday.trim()) {
      errors.didToday = 'Please share what you worked on today.';
    }
    if (!form.planTomorrow.trim()) {
      errors.planTomorrow = 'Please share what you plan to do tomorrow.';
    }
    if (form.status === 'Blocked' && !form.blockers.trim()) {
      errors.blockers = 'Please describe what is blocking you when status is Blocked.';
    }
    return errors;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmittedUpdate(null);
    setSubmitError('');

    const clientErrors = validateClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createUpdate({
        internName: form.internName.trim(),
        status: form.status,
        didToday: form.didToday.trim(),
        planTomorrow: form.planTomorrow.trim(),
        blockers: form.blockers.trim(),
      });
      setSubmittedUpdate(result.update);
      setForm({
        internName: user?.name || '',
        status: 'In Progress',
        didToday: '',
        planTomorrow: '',
        blockers: '',
      });
      setFieldErrors({});
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length > 0) {
        setFieldErrors(err.fields);
      }
      setSubmitError(err.message || 'Unable to submit your update.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="page-section narrow">
      <div className="page-header">
        <span className="eyebrow">Daily Check-in</span>
        <h1>Log your daily update</h1>
        <p className="subtitle">
          Share today&apos;s progress, current status, tomorrow&apos;s focus, and any blockers.
        </p>
      </div>

      {submittedUpdate && (
        <div className="alert alert-success" role="status">
          <div className="alert-body">
            <CheckCircle2 size={20} className="alert-icon" />
            <div>
              <strong>
                Update saved for {submittedUpdate.internName} ({submittedUpdate.status})
              </strong>
              <p>Your daily standup note is now live in the team feed.</p>
            </div>
          </div>
          <Link to="/updates" className="btn btn-secondary btn-sm">
            View updates
            <ArrowRight size={15} />
          </Link>
        </div>
      )}

      {submitError && (
        <div className="alert alert-error" role="alert">
          <div className="alert-body">
            <AlertTriangle size={18} className="alert-icon" />
            <span>{submitError}</span>
          </div>
        </div>
      )}

      <form className="card form-card" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="internName">
            <User size={15} />
            <span>Intern Name</span>
            <span className="required-mark">*</span>
          </label>
          <input
            id="internName"
            name="internName"
            type="text"
            maxLength={80}
            placeholder="e.g. Aarav Patel"
            value={form.internName}
            onChange={handleChange}
            aria-invalid={Boolean(fieldErrors.internName)}
            autoComplete="name"
          />
          {fieldErrors.internName && <p className="field-error">{fieldErrors.internName}</p>}
        </div>

        <div className="field">
          <label>
            <Clock3 size={15} />
            <span>Update Status</span>
            <span className="required-mark">*</span>
          </label>
          <div className="status-selector" role="radiogroup" aria-label="Update status">
            {STATUS_OPTIONS.map((opt) => {
              const Icon = opt.Icon;
              const selected = form.status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`status-option ${opt.tone} ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    setForm((prev) => ({ ...prev, status: opt.value }));
                    if (fieldErrors.blockers && opt.value !== 'Blocked') {
                      setFieldErrors((prev) => {
                        const next = { ...prev };
                        delete next.blockers;
                        return next;
                      });
                    }
                  }}
                >
                  <Icon size={16} />
                  <div>
                    <strong>{opt.label}</strong>
                    <span>{opt.description}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field">
          <div className="field-label-row">
            <label htmlFor="didToday">
              <CheckCircle2 size={15} />
              <span>What did you do today?</span>
              <span className="required-mark">*</span>
            </label>
            <span className="char-count">{form.didToday.length}/2000</span>
          </div>
          <textarea
            id="didToday"
            name="didToday"
            rows={4}
            maxLength={2000}
            placeholder="Completed API endpoint for user profiles, paired on PR #42, fixed validation edge cases..."
            value={form.didToday}
            onChange={handleChange}
            aria-invalid={Boolean(fieldErrors.didToday)}
          />
          {fieldErrors.didToday && <p className="field-error">{fieldErrors.didToday}</p>}
        </div>

        <div className="field">
          <div className="field-label-row">
            <label htmlFor="planTomorrow">
              <CalendarClock size={15} />
              <span>What do you plan for tomorrow?</span>
              <span className="required-mark">*</span>
            </label>
            <span className="char-count">{form.planTomorrow.length}/2000</span>
          </div>
          <textarea
            id="planTomorrow"
            name="planTomorrow"
            rows={3}
            maxLength={2000}
            placeholder="Write integration tests for profile updates and start building the filter bar..."
            value={form.planTomorrow}
            onChange={handleChange}
            aria-invalid={Boolean(fieldErrors.planTomorrow)}
          />
          {fieldErrors.planTomorrow && <p className="field-error">{fieldErrors.planTomorrow}</p>}
        </div>

        <div className="field">
          <div className="field-label-row">
            <label htmlFor="blockers">
              <AlertTriangle size={15} />
              <span>Any blockers?</span>
              {form.status === 'Blocked' ? (
                <span className="required-mark">*</span>
              ) : (
                <span className="optional-tag">Optional</span>
              )}
            </label>
            <span className="char-count">{form.blockers.length}/2000</span>
          </div>
          <textarea
            id="blockers"
            name="blockers"
            rows={2}
            maxLength={2000}
            placeholder="Leave blank if none, or note any dependencies, access requests, or questions..."
            value={form.blockers}
            onChange={handleChange}
            aria-invalid={Boolean(fieldErrors.blockers)}
          />
          {fieldErrors.blockers && <p className="field-error">{fieldErrors.blockers}</p>}
        </div>

        <div className="form-actions">
          <Link to="/updates" className="btn btn-ghost">
            Browse all updates
          </Link>
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            <Send size={15} />
            <span>{isSubmitting ? 'Submitting...' : 'Submit Update'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
