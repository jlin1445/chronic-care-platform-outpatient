import type { PatientDetail } from '../api/types';
import { formatDateTime } from '../core/format';
import { sortAlerts } from '../core/severity';

interface NextActionCardProps {
  patient: PatientDetail;
  onOpenAlerts: () => void;
  onFollowUp: () => void;
  onCarePlan: () => void;
}

export function NextActionCard({
  patient,
  onOpenAlerts,
  onFollowUp,
  onCarePlan,
}: NextActionCardProps) {
  const openAlerts = sortAlerts(
    patient.alerts.filter((alert) => alert.status !== 'closed'),
  );
  const topAlert = openAlerts[0];
  const now = Date.now();
  const overdue = patient.followUps
    .filter(
      (item) =>
        !item.completedAt &&
        item.scheduledAt &&
        new Date(item.scheduledAt).getTime() < now,
    )
    .sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
  const latestMeasurement = [...patient.measurements].sort((a, b) =>
    String(b.measuredAt).localeCompare(String(a.measuredAt)),
  )[0];
  const measurementDays = latestMeasurement
    ? Math.floor((now - new Date(latestMeasurement.measuredAt).getTime()) / 86_400_000)
    : null;
  const activePlan =
    patient.carePlan?.status === 'active' ? patient.carePlan : null;

  let tone = 'info';
  let eyebrow = '下一步';
  let title = '按管理计划继续随访';
  let detail = '当前没有紧急预警或逾期任务，按计划完成随访和健康教育。';
  let action = '记录随访';
  let onAction = onFollowUp;

  if (topAlert?.severity === 'S0') {
    tone = 'danger';
    eyebrow = 'S0 急症优先';
    title = '立即处置急症预警';
    detail = topAlert.message;
    action = '查看并处置';
    onAction = onOpenAlerts;
  } else if (topAlert?.severity === 'S1') {
    tone = 'danger';
    eyebrow = 'S1 当日处理';
    title = '今日必须完成评估';
    detail = topAlert.message;
    action = '查看并处置';
    onAction = onOpenAlerts;
  } else if (overdue.length) {
    tone = 'warn';
    eyebrow = '逾期随访';
    title = `有 ${overdue.length} 条随访已逾期`;
    detail = `最早一条计划于 ${formatDateTime(overdue[0].scheduledAt)} 完成，请先联系患者。`;
    action = '记录随访';
    onAction = onFollowUp;
  } else if (!activePlan) {
    tone = 'warn';
    eyebrow = '计划缺口';
    title = '尚未建立有效管理计划';
    detail = '没有已签名的管理计划，患者的目标、监测和随访节奏不明确。';
    action = '制定计划';
    onAction = onCarePlan;
  } else if (measurementDays === null || measurementDays > 90) {
    tone = 'warn';
    eyebrow = '监测缺口';
    title =
      measurementDays === null
        ? '平台内还没有健康记录'
        : `近 ${measurementDays} 天没有新记录`;
    detail = '建议核对患者是否在外院测量，并安排一次规范复测或随访。';
    action = '记录随访';
    onAction = onFollowUp;
  } else if (topAlert) {
    tone = 'warn';
    eyebrow = `${topAlert.severity} 待处理`;
    title = '有预警需要跟进';
    detail = topAlert.message;
    action = '查看并处置';
    onAction = onOpenAlerts;
  }

  return (
    <section className={`next-action-card next-action-${tone}`} aria-label="下一步行动">
      <div className="next-action-main">
        <span className="next-action-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        <p>{detail}</p>
        <div className="next-action-meta">
          <span>{openAlerts.length} 条待处理预警</span>
          <span>{overdue.length} 条逾期随访</span>
          <span>
            {latestMeasurement
              ? `最近记录 ${formatDateTime(latestMeasurement.measuredAt)}`
              : '暂无健康记录'}
          </span>
        </div>
      </div>
      <div className="next-action-buttons">
        <button type="button" className="button primary" onClick={onAction}>
          {action}
        </button>
        {action !== '查看并处置' && openAlerts.length ? (
          <button type="button" className="button secondary" onClick={onOpenAlerts}>
            查看预警
          </button>
        ) : null}
        {action !== '记录随访' ? (
          <button type="button" className="button ghost" onClick={onFollowUp}>
            记录随访
          </button>
        ) : null}
        {action !== '制定计划' ? (
          <button type="button" className="button ghost" onClick={onCarePlan}>
            管理计划
          </button>
        ) : null}
      </div>
    </section>
  );
}
