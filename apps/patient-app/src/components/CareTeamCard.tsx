import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';

interface CareTeamMember {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
  organizationName?: string | null;
  isPrimary?: boolean;
  isPartner?: boolean;
}

interface CareTeam {
  organizationName?: string | null;
  members: CareTeamMember[];
  primary?: CareTeamMember | null;
}

export function CareTeamCard() {
  const navigate = useNavigate();
  const [team, setTeam] = useState<CareTeam | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api
      .get<CareTeam>('/me/care-team')
      .then((result) => {
        if (active) setTeam(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '医护团队加载失败');
      });
    return () => {
      active = false;
    };
  }, []);

  const partners = team?.members.filter((member) => member.isPartner) ?? [];

  if (error) {
    return (
      <section className="card">
        <h2 className="card-title">我的医护团队</h2>
        <p className="muted small">{error}</p>
      </section>
    );
  }

  return (
    <section className="card">
      <div className="row-between">
        <h2 className="card-title">我的医护团队</h2>
        <span className="badge badge-info">负责管理中</span>
      </div>
      {!team ? (
        <p className="muted small">正在加载…</p>
      ) : team.primary ? (
        <>
          <p className="small" style={{ marginBottom: 4 }}>
            <strong>{team.primary.name}</strong>
            <span className="muted"> · {team.primary.roleLabel}</span>
          </p>
          <p className="muted small" style={{ marginTop: 0 }}>
            {team.primary.organizationName ?? team.organizationName ?? '当前管理机构'}
          </p>
          {team.members.some(
            (member) => member.id !== team.primary?.id && !member.isPartner,
          ) ? (
            <p className="muted small">
              团队其他成员：
              {team.members
                .filter((member) => member.id !== team.primary?.id && !member.isPartner)
                .map((member) => `${member.name}（${member.roleLabel}）`)
                .join('、')}
            </p>
          ) : null}
          {team.members.filter((member) => member.isPartner).length ? (
            <p className="muted small">
              合作方健康管理师：
              {team.members
                .filter((member) => member.isPartner)
                .map((member) => member.name)
                .join('、')}
            </p>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-block"
            style={{ marginTop: 8 }}
            onClick={() => navigate('/messages')}
          >
            联系我的医护
          </button>
        </>
      ) : partners.length ? (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>
            暂未分配责任医师；当前由合作方健康管理师协助日常服务。
          </p>
          {partners.map((member) => (
            <p className="small" key={member.id} style={{ margin: '4px 0' }}>
              <strong>{member.name}</strong>
              <span className="muted"> · {member.roleLabel}</span>
            </p>
          ))}
          <button
            type="button"
            className="btn btn-secondary btn-block"
            style={{ marginTop: 8 }}
            onClick={() => navigate('/messages')}
          >
            联系我的医护
          </button>
        </>
      ) : (
        <p className="muted small">
          暂未分配责任医护。如需帮助，请通过消息联系医护团队。
        </p>
      )}
    </section>
  );
}
