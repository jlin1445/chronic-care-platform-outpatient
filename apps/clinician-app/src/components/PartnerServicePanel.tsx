import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { Empty, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

type Appointment = {
  id: string;
  title: string;
  note: string;
  channel?: string;
  dueAt: string;
  status: string;
  patientResponse?: string;
  patientPreferredAt?: string;
  partnerOrgName?: string;
  memberName?: string;
  serviceSummary?: string;
  nextContactAt?: string;
  completedAt?: string;
  patientRating?: number;
  patientFeedback?: string;
  clinicianAttention?: string;
  clinicianNote?: string;
};

const CHANNEL: Record<string, string> = {
  phone: '电话',
  message: '消息',
  visit: '上门',
  video: '视频',
};

const RESPONSE: Record<string, string> = {
  confirmed: '患者已确认',
  reschedule: '患者申请改约',
  declined: '患者暂不方便',
};

export function PartnerServicePanel({ patientId }: { patientId: string }) {
  const [items, setItems] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [attentionSaving, setAttentionSaving] = useState('');

  async function loadData() {
    setLoading(true);
    try {
      setItems(
        await api.get<Appointment[]>(
          `/clinician/patients/${encodeURIComponent(patientId)}/service-appointments`,
        ),
      );
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  async function attention(id: string, action: 'request_follow_up' | 'acknowledge') {
    const note = window.prompt(
      action === 'request_follow_up'
        ? '给合作方的回访要求（可选）'
        : '关注说明（可选）',
      '',
    );
    if (note === null) return;
    setAttentionSaving(id);
    try {
      await api.post(
        `/clinician/patients/${encodeURIComponent(patientId)}/service-appointments/${id}/attention`,
        { action, note: note || undefined },
      );
      await loadData();
    } finally {
      setAttentionSaving('');
    }
  }

  return (
    <section className="panel">
      <div className="row-between">
        <div>
          <h2>合作方服务安排</h2>
          <p className="muted small">
            患者可见的服务预约、确认/改约、服务小结和评价；不替代临床判断。
          </p>
        </div>
        <span className="badge badge-info">{items.length} 条</span>
      </div>
      {loading ? <Loading /> : null}
      {!loading && !items.length ? (
        <Empty>暂无患者可见的合作方服务安排。</Empty>
      ) : null}
      <div className="stack">
        {items.slice(0, 8).map((item) => (
          <div key={item.id} className="card" style={{ padding: 10 }}>
            <div className="row-between">
              <strong>{item.title}</strong>
              <span
                className={`badge ${
                  item.patientRating && item.patientRating <= 2
                    ? 'badge-warning'
                    : 'badge-info'
                }`}
              >
                {item.status === 'completed' ? '已完成' : '待服务'}
                {item.patientRating ? ` · ${item.patientRating} 星` : ''}
              </span>
            </div>
            <p className="muted small" style={{ margin: '4px 0' }}>
              {formatDateTime(item.dueAt)} · {CHANNEL[item.channel ?? 'phone'] ?? item.channel}
              {item.memberName ? ` · ${item.memberName}` : ''}
              {item.partnerOrgName ? ` · ${item.partnerOrgName}` : ''}
            </p>
            {item.patientResponse ? (
              <p className="small">
                {RESPONSE[item.patientResponse] ?? item.patientResponse}
                {item.patientPreferredAt
                  ? `（希望改到 ${formatDateTime(item.patientPreferredAt)}）`
                  : ''}
              </p>
            ) : null}
            {item.serviceSummary ? (
              <p className="small">
                <strong>服务小结：</strong>
                {item.serviceSummary}
              </p>
            ) : null}
            {item.patientFeedback ? (
              <p className="small">
                <strong>患者反馈：</strong>
                {item.patientFeedback}
              </p>
            ) : null}
            {item.patientRating && item.patientRating <= 2 ? (
              <p className="small" style={{ color: '#b45309' }}>
                低评分，已生成合作方回访任务。
              </p>
            ) : null}
            {item.clinicianAttention ? (
              <p className="small">
                <strong>医护处理：</strong>
                {item.clinicianAttention === 'requested'
                  ? '已要求合作方回访'
                  : item.clinicianAttention === 'resolved'
                    ? '合作方已回访，闭环完成'
                    : '已关注'}
                {item.clinicianNote ? `（${item.clinicianNote}）` : ''}
              </p>
            ) : item.status === 'completed' ? (
              <div className="row-actions" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="button secondary small-button"
                  disabled={attentionSaving === item.id}
                  onClick={() => void attention(item.id, 'request_follow_up')}
                >
                  要求合作方回访
                </button>
                <button
                  type="button"
                  className="button ghost small-button"
                  disabled={attentionSaving === item.id}
                  onClick={() => void attention(item.id, 'acknowledge')}
                >
                  标记已关注
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
