import type { ReactNode } from 'react';

export function Loading({ label = '加载中…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      {label}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="alert alert-error" role="alert">
      {message}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function SeverityBadge({ severity }: { severity: string }) {
  return <span className={`severity severity-${severity}`}>{severity}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const label =
    status === 'open'
      ? '待认领'
      : status === 'acknowledged'
        ? '已认领'
        : status === 'closed'
          ? '已关闭'
          : status;
  return <span className={`status status-${status}`}>{label}</span>;
}
