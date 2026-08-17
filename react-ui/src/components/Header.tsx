import type { AgentStatus, AppView, ConnStatus } from '../types';
import { NAV_ITEMS } from './NavRail';

interface Props {
  connectionStatus: ConnStatus;
  isProcessing: boolean;
  agents: AgentStatus[];
  onReset: () => void;
  view: AppView;
}

const CONN_LABEL: Record<ConnStatus, string> = {
  connecting: 'LINKING',
  connected: 'ONLINE',
  disconnected: 'OFFLINE',
};

export function Header({
  connectionStatus,
  isProcessing,
  agents,
  onReset,
  view,
}: Props) {
  const current = NAV_ITEMS.find((n) => n.id === view);

  return (
    <header className="header">
      <div className="header-left">
        <div className="brand">
          <div className="brand-mark">
            <span className="material-symbols-outlined">radar</span>
          </div>
          <div className="brand-text">
            <span className="brand-name">OSINT LENS</span>
            <span className="brand-tag">Command Center</span>
          </div>
        </div>

        <div className="header-divider" />

        <div className="header-view-tag">
          <span className="material-symbols-outlined">{current?.icon ?? 'apps'}</span>
          <span>{current?.label ?? view}</span>
        </div>

        <div className="agent-row">
          {agents.map((a) => (
            <div
              key={a.key}
              className={`agent-chip${a.active ? ' active' : ''}`}
              data-agent={a.key}
              title={a.label}
            >
              <span className="dot" />
              <span>{a.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="header-right">
        <div className={`conn-badge ${connectionStatus}`}>
          <span className="dot" />
          <span>{isProcessing ? 'SCANNING' : CONN_LABEL[connectionStatus]}</span>
        </div>

        <button type="button" className="btn btn-primary" onClick={onReset} title="Yeni oturum">
          <span className="material-symbols-outlined">restart_alt</span>
          New Case
        </button>
      </div>
    </header>
  );
}
