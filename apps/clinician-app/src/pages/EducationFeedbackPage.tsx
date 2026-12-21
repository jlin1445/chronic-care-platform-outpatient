import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Layout } from '../components/Layout';
import { Empty, ErrorBanner, Loading } from '../components/ui';
import { formatDateTime } from '../core/format';

interface FeedbackSummaryItem {
  cardId: string;
  diseaseId: string;
  sectionKey: string;
  helpful: number;
  notHelpful: number;
  lastNote: string;
  lastAt: string;
  patients: Array<{
    patientId: string;
    name: string;
    note: string;
    helpful: boolean;
    at: string;
  }>;
}

interface FeedbackSummary {
  items: FeedbackSummaryItem[];
  summary: { cards: number; notHelpful: number };
}

const diseaseLabels: Record<string, string> = {
  hypertension: '高血压',
  t2dm: '2 型糖尿病',
  dyslipidemia: '血脂异常',
  'chronic-kidney-disease': '慢性肾脏病',
  cad: '冠心病',
  'ischemic-stroke': '缺血性卒中',
  copd: '慢性阻塞性肺疾病',
  'heart-failure': '心力衰竭',
  'atrial-fibrillation': '心房颤动',
  gout: '高尿酸血症/痛风',
  osteoporosis: '骨质疏松症',
  asthma: '支气管哮喘',
  hypothyroidism: '甲状腺功能减退',
  depression: '抑郁障碍',
  'rheumatoid-arthritis': '类风湿关节炎',
  obesity: '肥胖症',
  osa: '睡眠呼吸暂停',
};

function sectionLabel(item: FeedbackSummaryItem): string {
  if (item.sectionKey === 'red_flags') return '危险信号';
  if (item.sectionKey === 'education') return '健康教育';
  return item.sectionKey;
}

export function EducationFeedbackPage() {
  const [data, setData] = useState<FeedbackSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<FeedbackSummary>('/clinician/knowledge/education-feedback/summary')
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '反馈加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Layout title="知识反馈">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>教育反馈改进清单</h2>
            <p>
              汇总本人负责/共管患者的“没看懂”反馈，用于优先改进健康教育内容。
            </p>
          </div>
          <span className="badge badge-warning">
            没看懂 {data?.summary.notHelpful ?? 0}
          </span>
        </div>

        {loading ? <Loading /> : null}
        {error ? <ErrorBanner message={error} /> : null}
        {!loading && !error && !data?.items.length ? (
          <Empty>暂无患者教育反馈。</Empty>
        ) : null}

        {!loading && data?.items.length ? (
          <div className="stack" style={{ marginTop: 12 }}>
            {data.items.map((item) => (
              <article
                key={item.cardId}
                className="card"
                style={{ margin: 0, padding: '12px 14px' }}
              >
                <div className="row-between">
                  <div>
                    <strong>
                      {diseaseLabels[item.diseaseId] ?? item.diseaseId} ·{' '}
                      {sectionLabel(item)}
                    </strong>
                    <p className="muted small" style={{ margin: '4px 0 0' }}>
                      没看懂 {item.notHelpful} · 有帮助 {item.helpful}
                      {item.lastAt ? ` · 最近 ${formatDateTime(item.lastAt)}` : ''}
                    </p>
                  </div>
                  <span className="badge badge-warning">
                    没看懂 {item.notHelpful}
                  </span>
                </div>
                {item.lastNote ? (
                  <p className="small" style={{ margin: '8px 0 0' }}>
                    最近说明：{item.lastNote}
                  </p>
                ) : null}
                {item.patients.length ? (
                  <div className="muted small" style={{ marginTop: 8 }}>
                    涉及患者：
                    {item.patients.map((patient, index) => (
                      <span key={patient.patientId}>
                        {index ? '、' : ''}
                        <Link to={`/patients/${patient.patientId}`}>
                          {patient.name}
                        </Link>
                        {patient.note ? `（${patient.note}）` : ''}
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </section>
    </Layout>
  );
}
