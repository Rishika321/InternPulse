import { useState } from 'react';
import { Lock, Pencil, Trash2 } from 'lucide-react';
import { deleteUpdate, editUpdate } from '../api/updates';

const FIELDS = [
  ['didToday', 'Did Today'],
  ['planTomorrow', 'Plan for Tomorrow'],
  ['blockers', 'Blockers'],
];

/**
 * Edit/delete controls for an intern's own update. The server decides what is allowed
 * (`update.permissions`) and enforces it again on every request.
 */
export default function UpdateActions({ update, onSaved, onDeleted, onRefresh }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const { canEdit, canDelete, lockReason } = update.permissions || {};

  function startEditing() {
    const { didToday, planTomorrow, blockers, status } = update;
    setDraft({ didToday, planTomorrow, blockers, status });
    setError('');
    setFieldErrors({});
  }

  async function run(action) {
    setBusy(true);
    setError('');
    setFieldErrors({});
    try {
      await action();
    } catch (err) {
      setError(err.message);
      setFieldErrors(err.fields || {});
      // The lock may have started after the list was loaded (midnight, new mentor comment).
      if (err.status === 403 || err.status === 404) onRefresh();
    } finally {
      setBusy(false);
    }
  }

  const save = (e) => {
    e.preventDefault();
    run(async () => {
      const data = await editUpdate(update.id, draft);
      onSaved(data.update);
      setDraft(null);
    });
  };

  const remove = () => {
    if (!window.confirm('Delete this update? This cannot be undone.')) return;
    run(async () => {
      await deleteUpdate(update.id);
      onDeleted(update.id);
    });
  };

  return (
    <div className="update-actions">
      {error && <p className="field-error" role="alert">{error}</p>}

      {lockReason && (
        <p className="muted-text update-lock">
          <Lock size={13} />
          <span>{lockReason}</span>
        </p>
      )}

      {draft && canEdit ? (
        <form onSubmit={save} noValidate>
          {FIELDS.map(([name, label]) => (
            <div className="field" key={name}>
              <label htmlFor={`${name}-${update.id}`}>{label}</label>
              <textarea
                id={`${name}-${update.id}`}
                rows={3}
                maxLength={2000}
                value={draft[name]}
                onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
                aria-invalid={Boolean(fieldErrors[name])}
              />
              {fieldErrors[name] && <p className="field-error">{fieldErrors[name]}</p>}
            </div>
          ))}
          <div className="field">
            <label htmlFor={`status-${update.id}`}>Status</label>
            <select
              id={`status-${update.id}`}
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            >
              <option value="Completed">Completed</option>
              <option value="In Progress">In Progress</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDraft(null)} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? 'Saving...' : 'Save changes'}
            </button>
          </div>
        </form>
      ) : (
        (canEdit || canDelete) && (
          <div className="form-actions">
            {canEdit && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={startEditing} disabled={busy}>
                <Pencil size={14} />
                <span>Edit</span>
              </button>
            )}
            {canDelete && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={remove} disabled={busy}>
                <Trash2 size={14} />
                <span>{busy ? 'Deleting...' : 'Delete'}</span>
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
