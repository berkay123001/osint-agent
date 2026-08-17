import type { ReactNode } from 'react';

interface Props {
  title: string;
  subtitle?: string;
  icon?: string;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  bare?: boolean;
}

export function ViewShell({ title, subtitle, icon, actions, children, wide, bare }: Props) {
  if (bare) {
    return <div className={`view-shell bare${wide ? ' wide' : ''}`}>{children}</div>;
  }

  return (
    <div className={`view-shell${wide ? ' wide' : ''}`}>
      <div className="view-head">
        <div className="view-head-left">
          {icon && (
            <div className="view-head-icon">
              <span className="material-symbols-outlined">{icon}</span>
            </div>
          )}
          <div>
            <h1 className="view-title">{title}</h1>
            {subtitle && <p className="view-sub">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="view-head-actions">{actions}</div>}
      </div>
      <div className="view-body">{children}</div>
    </div>
  );
}
