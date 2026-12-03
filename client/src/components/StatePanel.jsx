import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';

const STYLES = {
  loading: {
    container: 'border-slate-200 bg-white text-slate-700',
    icon: Loader2,
    iconClass: 'text-teal-600 animate-spin',
  },
  empty: {
    container: 'border-dashed border-slate-300 bg-slate-50/70 text-slate-700',
    icon: Info,
    iconClass: 'text-slate-500',
  },
  error: {
    container: 'border-red-200 bg-red-50 text-red-900',
    icon: AlertCircle,
    iconClass: 'text-red-600',
  },
  success: {
    container: 'border-teal-200 bg-teal-50 text-teal-950',
    icon: CheckCircle2,
    iconClass: 'text-teal-700',
  },
};

export default function StatePanel({
  variant = 'empty',
  title,
  message,
  action = null,
}) {
  const config = STYLES[variant] || STYLES.empty;
  const Icon = config.icon;

  return (
    <div className={`rounded-xl border p-4 sm:p-5 ${config.container}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${config.iconClass}`} aria-hidden="true" />
          <div className="min-w-0">
            {title && <h3 className="text-sm font-semibold wrap-anywhere">{title}</h3>}
            {message && <p className="mt-1 text-sm opacity-90 wrap-anywhere">{message}</p>}
          </div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}
