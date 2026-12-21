import { NavLink, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

const navItems: Array<{ to: string; label: string; icon: IconName }> = [
  { to: '/', label: '首页', icon: 'home' },
  { to: '/record', label: '记录', icon: 'plus' },
  { to: '/trends', label: '趋势', icon: 'chart' },
  { to: '/messages', label: '消息', icon: 'bell' },
  { to: '/profile', label: '我的', icon: 'user' },
];

export function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="主导航">
      {navItems.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === '/'}
          className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function AppFrame({
  title,
  children,
  back,
  showNav = true,
  right,
}: {
  title: string;
  children: ReactNode;
  back?: boolean;
  showNav?: boolean;
  right?: ReactNode;
}) {
  const navigate = useNavigate();

  return (
    <div className="app-frame">
      <header className="app-header">
        {back ? (
          <button
            type="button"
            className="icon-button"
            onClick={() => navigate(-1)}
            aria-label="返回"
          >
            <Icon name="back" />
          </button>
        ) : null}
        <img
          className="app-header-logo"
          src="/brand-logo.png"
          alt=""
          aria-hidden="true"
        />
        <h1>{title}</h1>
        {right}
      </header>
      <main className={`app-main${showNav ? '' : ' no-nav'}`}>
        {children}
        <footer className="app-footer"><span>© 2026 顺心健康 版权所有</span><span>慢病管理系统基于浙江大学CN112397173 A专利架构进行研发</span></footer>
      </main>
      {showNav ? <BottomNav /> : null}
    </div>
  );
}
