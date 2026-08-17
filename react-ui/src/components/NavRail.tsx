import type { AppView, NavItem } from '../types';

export const NAV_ITEMS: NavItem[] = [
  { id: 'research', icon: 'travel_explore', label: 'Research', hint: 'Sohbet & sorgu' },
  { id: 'network', icon: 'hub', label: 'Network', hint: 'Oturum ağı' },
  { id: 'knowledge', icon: 'account_tree', label: 'Knowledge', hint: 'Neo4j graf' },
  { id: 'arsenal', icon: 'construction', label: 'Arsenal', hint: 'Araç çağrıları' },
  { id: 'signals', icon: 'sensors', label: 'Signals', hint: 'Canlı log' },
  { id: 'ops', icon: 'monitoring', label: 'Ops', hint: 'Telemetri' },
];

interface Props {
  active: AppView;
  onChange: (view: AppView) => void;
  badges?: Partial<Record<AppView, number>>;
  processing?: boolean;
}

export function NavRail({ active, onChange, badges = {}, processing }: Props) {
  return (
    <nav className="nav-rail" aria-label="Ana navigasyon">
      <div className="nav-rail-top">
        {NAV_ITEMS.map((item) => {
          const badge = badges[item.id];
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item${isActive ? ' active' : ''}`}
              onClick={() => onChange(item.id)}
              title={`${item.label} — ${item.hint}`}
              aria-current={isActive ? 'page' : undefined}
            >
              <span className="nav-item-icon">
                <span className="material-symbols-outlined">{item.icon}</span>
                {badge != null && badge > 0 && (
                  <span className="nav-badge">{badge > 99 ? '99+' : badge}</span>
                )}
              </span>
              <span className="nav-item-label">{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="nav-rail-foot">
        {processing && (
          <div className="nav-scan-pulse" title="Tarama devam ediyor">
            <span className="material-symbols-outlined">radar</span>
            <span>SCAN</span>
          </div>
        )}
      </div>
    </nav>
  );
}
