#!/usr/bin/env node
/**
 * 患者端功能回归门禁。
 *
 * 校验此前已经在使用的关键患者功能在构建产物中仍然存在；防止某次
 * 只带新功能、却从旧分支构建的 dist 覆盖线上后悄悄丢失既有功能。
 *
 * 用法：
 *   node scripts/check-feature-regression.mjs                 # 检查本地 dist
 *   node scripts/check-feature-regression.mjs --live [url]    # 检查生产资源
 *
 * 默认 live URL 为 https://care.jlin10254.ccwu.cc/，也可用环境变量
 * PATIENT_LIVE_URL 覆盖。此脚本只读取页面/静态资源，不发送健康数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const isLive = args.includes('--live');
const liveArg = args.find((arg) => /^https?:\/\//.test(arg));
const liveUrl = liveArg || process.env.PATIENT_LIVE_URL || 'https://care.jlin10254.ccwu.cc/';

const failures = [];
const passed = [];

function check(condition, label) {
  if (condition) passed.push(label);
  else failures.push(label);
}

function checkText(text, markers, scope) {
  for (const marker of markers) {
    check(text.includes(marker), `${scope}: ${marker}`);
  }
}

// 这些是用户已经在使用、不得在后续调整中丢失的关键路径。
const jsMarkers = [
  // 用药：三类慢病常用药下拉 + 自定义输入
  '常用药快捷选择',
  '糖尿病',
  '高血压',
  '高脂血症',
  '二甲双胍片',
  '氨氯地平',
  '阿托伐他汀',
  '自定义药物（手动填写）',
  '药品名称（可修改）',
  '选择上方常用药，或填写自定义药物',
  // 糖尿病 12 期互动学习入口与本地阅读进度
  '继续互动学习',
  '开始互动学习',
  '糖尿病防控 12 期',
  // 高血压 12 期互动学习入口与独立微站
  '高血压防控 12 期',
  '从家庭测压、减盐餐盘、运动睡眠到用药安全和急症识别',
  'hypertension-science',
  // 家庭健康血糖柱状图
  'family-glucose-chart',
  '显示最近 7 次血糖记录',
  // 膳食处方最新 PDF 入口
  '下载最新个性化 PDF',
];

const cssMarkers = [
  'family-glucose-chart',
  'bar-label',
  'flex:0 0 32px',
];

const staticLearningFiles = [
  'dist/diabetes-science/index.html',
  'dist/diabetes-science/app.js',
  'dist/diabetes-science/data.js',
  'dist/diabetes-science/styles.css',
  'dist/hypertension-science/index.html',
  'dist/hypertension-science/app.js',
  'dist/hypertension-science/data.js',
  'dist/hypertension-science/styles.css',
  'dist/hypertension-science/hypertension.css',
  'dist/hypertension-science/favicon.svg',
];

function checkLocal() {
  const dist = path.join(root, 'dist');
  const assetDir = path.join(dist, 'assets');
  if (!fs.existsSync(assetDir)) {
    failures.push('dist/assets: 不存在（请先运行 npm run build）');
    return;
  }
  const jsFiles = fs.readdirSync(assetDir).filter((name) => /^index-.*\.js$/.test(name));
  const cssFiles = fs.readdirSync(assetDir).filter((name) => /^index-.*\.css$/.test(name));
  check(jsFiles.length > 0, 'dist/assets/index-*.js 存在');
  check(cssFiles.length > 0, 'dist/assets/index-*.css 存在');
  const js = jsFiles.map((name) => fs.readFileSync(path.join(assetDir, name), 'utf8')).join('\n');
  const css = cssFiles.map((name) => fs.readFileSync(path.join(assetDir, name), 'utf8')).join('\n');
  checkText(js, jsMarkers, '患者 JS');
  checkText(css, cssMarkers, '患者 CSS');
  for (const rel of staticLearningFiles) {
    check(fs.existsSync(path.join(root, rel)), rel);
  }
  const sw = path.join(dist, 'sw.js');
  check(fs.existsSync(sw) && fs.readFileSync(sw, 'utf8').includes('diabetes-science'), 'sw.js 预缓存 diabetes-science');
  check(fs.existsSync(sw) && fs.readFileSync(sw, 'utf8').includes('hypertension-science'), 'sw.js 预缓存 hypertension-science');
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'patient-feature-regression-check' } });
  if (!response.ok) throw new Error(`GET ${url} -> ${response.status}`);
  return response.text();
}

async function checkLive() {
  const base = liveUrl.endsWith('/') ? liveUrl : `${liveUrl}/`;
  const html = await fetchText(base);
  const jsMatch = html.match(/src="([^"]*\/assets\/index-[^"]+\.js)"/);
  const cssMatch = html.match(/href="([^"]*\/assets\/index-[^"]+\.css)"/);
  check(Boolean(jsMatch), '生产首页含 index-*.js');
  check(Boolean(cssMatch), '生产首页含 index-*.css');
  if (jsMatch) {
    const jsUrl = new URL(jsMatch[1], base).toString();
    checkText(await fetchText(jsUrl), jsMarkers, '生产 JS');
    console.log(`生产 JS: ${jsUrl}`);
  }
  if (cssMatch) {
    const cssUrl = new URL(cssMatch[1], base).toString();
    checkText(await fetchText(cssUrl), cssMarkers, '生产 CSS');
    console.log(`生产 CSS: ${cssUrl}`);
  }
  const learningHtml = await fetchText(new URL('diabetes-science/', base).toString());
  check(learningHtml.includes('控糖有方'), '生产 /diabetes-science/：控糖有方');
  check(learningHtml.includes('12 期'), '生产 /diabetes-science/：12 期');
  const hypertensionHtml = await fetchText(new URL('hypertension-science/', base).toString());
  check(hypertensionHtml.includes('稳压有方'), '生产 /hypertension-science/：稳压有方');
  check(hypertensionHtml.includes('高血压防控 12 期'), '生产 /hypertension-science/：高血压防控 12 期');
}

try {
  if (isLive) await checkLive();
  else checkLocal();
} catch (error) {
  failures.push(`检查执行失败: ${error instanceof Error ? error.message : String(error)}`);
}

for (const item of passed) console.log(`PASS  ${item}`);
for (const item of failures) console.error(`FAIL  ${item}`);
console.log(`\n${isLive ? '生产资源' : '本地构建'}功能回归：${passed.length} 通过，${failures.length} 失败`);
if (failures.length > 0) process.exitCode = 1;
