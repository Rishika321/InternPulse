import { AlertTriangle, CheckCircle2, Clock3 } from 'lucide-react';

const STATUS_META = {
  Completed: {
    className: 'status-badge status-completed',
    Icon: CheckCircle2,
  },
  'In Progress': {
    className: 'status-badge status-progress',
    Icon: Clock3,
  },
  Blocked: {
    className: 'status-badge status-blocked',
    Icon: AlertTriangle,
  },
};

export default function StatusBadge({ status }) {
  const normalized = STATUS_META[status] ? status : 'In Progress';
  const { className, Icon } = STATUS_META[normalized];

  return (
    <span className={className}>
      <Icon size={13} aria-hidden="true" />
      <span>{normalized}</span>
    </span>
  );
}
