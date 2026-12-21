export function WaistGuide() {
  return (
    <details className="waist-guide">
      <summary>如何正确测量腰围？</summary>
      <div className="waist-guide-body">
        <svg
          viewBox="0 0 150 120"
          role="img"
          aria-label="腰围测量位置示意：软尺绕肚脐水平一圈"
        >
          <circle cx="75" cy="18" r="11" fill="#e2e8f0" />
          <path
            d="M52 34 Q75 28 98 34 L104 60 Q108 82 99 106 L51 106 Q42 82 46 60 Z"
            fill="#f1f5f9"
            stroke="#94a3b8"
            strokeWidth="1.5"
          />
          <line
            x1="43"
            y1="67"
            x2="107"
            y2="67"
            stroke="#0f766e"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <circle cx="75" cy="67" r="3" fill="#0f766e" />
          <text x="110" y="64" fontSize="8" fill="#0f766e">
            肚脐水平
          </text>
          <text x="110" y="76" fontSize="8" fill="#64748b">
            呼气末
          </text>
          <text x="75" y="116" textAnchor="middle" fontSize="8" fill="#64748b">
            软尺贴合但不勒紧
          </text>
        </svg>
        <ol className="waist-guide-steps">
          <li>早晨空腹、排空膀胱后测量；穿轻薄衣物或裸露腹部。</li>
          <li>自然站立，双脚分开约 25–30 cm，放松腹部，不要收腹或屏气。</li>
          <li>在正常呼气末，把软尺放在肚脐水平绕腹一圈，贴合皮肤但不勒紧。</li>
          <li>读数精确到 0.1 cm；连续测 2 次取平均，差异较大时测第 3 次。</li>
        </ol>
      </div>
      <p className="waist-guide-note">
        不要隔着厚衣物测量。腹胀、近期腹泻或妊娠期测量的数值，请向医护说明。
      </p>
    </details>
  );
}
