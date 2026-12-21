export function Icon({
  name,
  size = 20,
}: {
  name:
    | 'dashboard'
    | 'users'
    | 'alert'
    | 'history'
    | 'back'
    | 'refresh'
    | 'logout'
    | 'phone'
    | 'lock';
  size?: number;
}) {
  const paths: Record<string, string> = {
    dashboard: 'M3 13h8V3H3z M13 21h8V11h-8z M13 9h8V3h-8z M3 21h8v-6H3z',
    users: 'M17 21a5 5 0 0 0-10 0 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M21 21a4 4 0 0 0-3-3.87',
    alert: 'M12 3 2 21h20z M12 9v5 M12 18h.01',
    history: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5 M12 7v5l3 2',
    back: 'M15 18l-6-6 6-6',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
    logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
    phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z',
    lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
