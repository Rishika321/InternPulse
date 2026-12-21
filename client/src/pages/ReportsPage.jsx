import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Filter,
} from 'lucide-react';
import { downloadCsvReport } from '../api/admin';
import { useAuth } from '../context/AuthContext';

function getTodayInputValue() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function ReportsPage() {
  const { isAdmin, isMentor } = useAuth();
  const seesTeam = isAdmin || isMentor;
  const [date, setDate] = useState(getTodayInputValue);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [successFile, setSuccessFile] = useState('');

  async function handleDownload(range) {
    setDownloading(range);
    setError('');
    setSuccessFile('');
    try {
      const filename = await downloadCsvReport({
        range,
        date,
        name: seesTeam ? name : '',
        status,
      });
      setSuccessFile(filename);
    } catch (err) {
      setError(err.message || 'Failed to generate CSV report.');
    } finally {
      setDownloading('');
    }
  }

  return (
    <section className="page-section narrow">
      <div className="page-header">
        <span className="eyebrow">CSV Exports</span>
        <h1>{seesTeam ? 'Daily & Weekly Reports' : 'Export My Updates'}</h1>
        <p className="subtitle">
          {seesTeam
            ? 'Download structured CSV reports of intern daily check-ins, statuses, blockers, and manager feedback.'
            : 'Download a CSV archive of your daily or weekly standup updates.'}
        </p>
      </div>

      {successFile && (
        <div className="alert alert-success" role="status">
          <div className="alert-body">
            <CheckCircle2 size={18} className="alert-icon" />
            <span>
              Exported <strong>{successFile}</strong>
            </span>
          </div>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <div className="alert-body">
            <AlertTriangle size={18} className="alert-icon" />
            <span>{error}</span>
          </div>
        </div>
      )}

      <div className="card form-card">
        <div className="panel-header">
          <div>
            <h2>Report Filters</h2>
            <p>Choose the reference date and optional filters before exporting.</p>
          </div>
        </div>

        <div className="filters-grid">
          <div className="field">
            <label htmlFor="report-date">
              <Calendar size={15} />
              <span>Reference Date</span>
            </label>
            <input
              id="report-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value || getTodayInputValue())}
            />
          </div>

          <div className="field">
            <label htmlFor="report-status">
              <Filter size={15} />
              <span>Status</span>
            </label>
            <select
              id="report-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="Completed">Completed</option>
              <option value="In Progress">In Progress</option>
              <option value="Blocked">Blocked</option>
            </select>
          </div>

          {seesTeam && (
            <div className="field span-2">
              <label htmlFor="report-name">
                <Filter size={15} />
                <span>Intern Name (Optional)</span>
              </label>
              <input
                id="report-name"
                type="text"
                placeholder="Leave blank to include all interns"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="export-cards">
          <div className="export-option">
            <div className="export-option-info">
              <FileSpreadsheet size={20} className="icon-tomorrow" />
              <div>
                <h3>Daily Report (CSV)</h3>
                <p>Includes all updates submitted on {date}.</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleDownload('daily')}
              disabled={Boolean(downloading)}
            >
              <Download size={15} />
              <span>{downloading === 'daily' ? 'Exporting...' : 'Export Daily CSV'}</span>
            </button>
          </div>

          <div className="export-option">
            <div className="export-option-info">
              <FileSpreadsheet size={20} className="icon-today" />
              <div>
                <h3>Weekly Report (CSV)</h3>
                <p>Includes the 7-day rolling window ending on {date}.</p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleDownload('weekly')}
              disabled={Boolean(downloading)}
            >
              <Download size={15} />
              <span>{downloading === 'weekly' ? 'Exporting...' : 'Export Weekly CSV'}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
