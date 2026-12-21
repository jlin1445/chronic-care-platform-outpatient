import { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { api } from '../api/client';
import { Icon } from './Icon';

export function Layout({ title, children }: { title: string; children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'org_admin';
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) return;
    let active = true;
    async function refreshUnread() {
      try {
        const result = await api.get<{ count: number }>(
          '/notifications/unread-count',
        );
        if (active) setUnread(result.count);
      } catch {
        // Keep the last known count; the notification page handles auth errors.
      }
    }
    void refreshUnread();
    const timer = window.setInterval(refreshUnread, 30000);
    window.addEventListener('notifications-updated', refreshUnread);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('notifications-updated', refreshUnread);
    };
  }, [user]);

  function doLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <img src="/brand-logo.png" alt="" />
          </span>
          <div>
            <strong>顺心健康</strong>
            <span>医护工作台</span>
          </div>
        </div>

        <nav aria-label="主导航">
          {isAdmin ? (
            <NavLink
              to="/maintenance"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="history" />
              数据维护
            </NavLink>
          ) : (
            <>
              <span className="nav-group-label">今日</span>
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon name="dashboard" />
                今日工作
              </NavLink>
              <NavLink
                to="/worklist"
                className={({ isActive }) =>
                  `nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon name="alert" />
                预警工作台
              </NavLink>
              <NavLink
                to="/patients"
                className={({ isActive }) =>
                  `nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon name="users" />
                患者
              </NavLink>
              <NavLink
                to="/referrals"
                className={({ isActive }) =>
                  `nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon name="users" />
                转诊
              </NavLink>
              <NavLink
                to="/notifications"
                className={({ isActive }) =>
                  `nav-item${isActive ? ' active' : ''}`
                }
              >
                <Icon name="alert" />
                通知
                {unread > 0 ? (
                  <span className="nav-badge">{unread > 99 ? '99+' : unread}</span>
                ) : null}
              </NavLink>

              <details className="nav-more">
                <summary className="nav-more-summary">更多工作台</summary>
                <NavLink
                  to="/care-gaps"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="history" />
                  管理缺口
                </NavLink>
                <NavLink
                  to="/handovers"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="refresh" />
                  移交
                </NavLink>
                <NavLink
                  to="/education-feedback"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="alert" />
                  知识反馈
                </NavLink>
                <NavLink
                  to="/partner-suggestions"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="alert" />
                  待审核建议
                </NavLink>
                <NavLink
                  to="/lab-reviews"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="alert" />
                  待录入检验
                </NavLink>
                <NavLink
                  to="/data-import"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="history" />
                  数据导入
                </NavLink>
                <NavLink
                  to="/history"
                  className={({ isActive }) =>
                    `nav-item${isActive ? ' active' : ''}`
                  }
                >
                  <Icon name="history" />
                  历史
                </NavLink>
              </details>
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <span className="avatar">{user?.name?.slice(0, 1) ?? '医'}</span>
            <div>
              <strong>{user?.name ?? '医护'}</strong>
              <span>
                {user?.role === 'org_admin'
                  ? '机构管理员'
                  : user?.role === 'specialist'
                    ? '专科医师'
                    : '全科医师'}
              </span>
              <span className="user-org">
                {user?.organizationName ?? user?.organizationId ?? '未绑定工作单位'}
              </span>
            </div>
          </div>
          <a
            href="/m/"
            target="_blank"
            rel="noreferrer"
            className="nav-item"
          >
            <Icon name="phone" />
            手机端
          </a>
          <NavLink
            to="/account"
            className={({ isActive }) =>
              `nav-item${isActive ? ' active' : ''}`
            }
          >
            <Icon name="lock" />
            修改密码
          </NavLink>
          <button type="button" className="nav-item" onClick={doLogout}>
            <Icon name="logout" />
            退出
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div>
            <h1>{title}</h1>
            <p>临床工作台 · 仅限授权医护 · 不替代医师判断</p>
          </div>
          <span className="live-badge">临床工作台</span>
        </header>
        <main className="main-content">
          {children}
          <footer className="app-footer"><span>© 2026 顺心健康 版权所有</span><span>慢病管理系统基于浙江大学CN112397173 A专利架构进行研发</span></footer>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="移动端主导航">
        {isAdmin ? (
          <>
            <NavLink
              to="/maintenance"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="history" />
              <span>数据维护</span>
            </NavLink>
            <NavLink
              to="/notifications"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="alert" />
              <span>通知</span>
              {unread > 0 ? (
                <span className="nav-badge">
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </NavLink>
            <NavLink
              to="/account"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="lock" />
              <span>我的</span>
            </NavLink>
          </>
        ) : (
          <>
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="dashboard" />
              <span>工作台</span>
            </NavLink>
            <NavLink
              to="/patients"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="users" />
              <span>患者</span>
            </NavLink>
            <NavLink
              to="/handovers"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="refresh" />
              <span>移交</span>
            </NavLink>
            <NavLink
              to="/referrals"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="users" />
              <span>转诊</span>
            </NavLink>
            <NavLink
              to="/notifications"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="alert" />
              <span>通知</span>
              {unread > 0 ? (
                <span className="nav-badge">
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </NavLink>
            <NavLink
              to="/account"
              className={({ isActive }) =>
                `nav-item${isActive ? ' active' : ''}`
              }
            >
              <Icon name="lock" />
              <span>我的</span>
            </NavLink>
          </>
        )}
      </nav>
    </div>
  );
}


