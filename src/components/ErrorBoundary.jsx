import { Component } from 'react';

function localDateStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildEmergencyBackup() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith('vscript_')) continue;
    const raw = localStorage.getItem(key);
    try {
      const parsed = JSON.parse(raw);
      if (key === 'vscript_settings_v2' && parsed && typeof parsed === 'object') {
        const { geminiApiKey: _omitted, ...safeSettings } = parsed;
        data[key] = safeSettings;
      } else {
        data[key] = parsed;
      }
    } catch {
      data[key] = raw;
    }
  }
  return JSON.stringify(
    {
      app: 'VScript',
      type: 'emergency-localstorage-dump',
      exportedAt: new Date().toISOString(),
      keys: data,
    },
    null,
    2
  );
}

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '', backupStatus: null };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected error occurred in the studio.',
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error('VScript ErrorBoundary caught:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleExportEmergency = () => {
    try {
      const json = buildEmergencyBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vscript-emergency-backup-${localDateStamp()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.setState({
        backupStatus: {
          tone: 'ok',
          text: 'Emergency backup downloaded (all vscript_* keys, API key excluded).',
        },
      });
    } catch (e) {
      this.setState({
        backupStatus: {
          tone: 'error',
          text: `Could not export emergency backup: ${e?.message || 'storage unavailable'}.`,
        },
      });
    }
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const { errorMessage, backupStatus } = this.state;
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] p-4 text-[#FAFAFA]">
        <div
          role="alert"
          className="w-full max-w-lg space-y-4 rounded-xl border border-white/[0.08] bg-[#111114] p-6 shadow-2xl"
        >
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#FB7185]">
              VScript Recovery Mode
            </p>
            <h1 className="text-lg font-semibold text-[#FAFAFA]">
              Something went wrong in the workspace
            </h1>
            <p className="text-sm leading-relaxed text-zinc-400">
              Your local data is still in this browser. Export an emergency backup first if you want a safety copy, then reload the app.
            </p>
          </div>

          <div className="rounded-lg border border-[#FB7185]/35 bg-[#E11D48]/15 px-3 py-2 text-sm text-rose-200">
            {errorMessage}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="vs-spring rounded-lg bg-[#F5A6BA] px-4 py-2 text-sm font-semibold text-[#09090B] hover:bg-[#F9BDD0] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A6BA]/70"
            >
              Reload App
            </button>
            <button
              type="button"
              onClick={this.handleExportEmergency}
              className="vs-spring rounded-lg border border-white/[0.08] bg-[#18181D] px-4 py-2 text-sm font-medium text-zinc-200 hover:border-white/[0.14] hover:bg-[#202027] active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A6BA]/60"
            >
              Export Emergency Backup
            </button>
          </div>

          {backupStatus && (
            <p
              role="status"
              className={`text-[13px] ${backupStatus.tone === 'ok' ? 'text-[#34D399]' : 'text-[#FB7185]'}`}
            >
              {backupStatus.text}
            </p>
          )}
        </div>
      </div>
    );
  }
}
