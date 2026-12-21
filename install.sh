#!/usr/bin/env sh
# 顺心健康慢病管理平台 · 可移植安装脚本
# 用法：sh install.sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$ROOT_DIR"

if ! command -v docker >/dev/null 2>&1; then
  echo "错误：未找到 docker。请先安装 Docker Desktop 或 Docker Engine + Compose v2。" >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "错误：需要 Docker Compose v2（docker compose 命令）。" >&2
  exit 1
fi
if ! command -v curl >/dev/null 2>&1; then
  echo "错误：需要 curl 用于健康检查和首次管理员设置。" >&2
  exit 1
fi

random_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
  fi
}

if [ ! -f .env ]; then
  echo "未发现 .env，正在生成随机密钥和演示配置..."
  POSTGRES_PASSWORD=$(random_hex)
  JWT_ACCESS_SECRET=$(random_hex)
  JWT_REFRESH_SECRET=$(random_hex)
  ADMIN_SETUP_TOKEN=$(random_hex)
  ADMIN_PHONE=13900000002
  ADMIN_INITIAL_PASSWORD="Admin-$(random_hex | cut -c1-12)"
  cat > .env <<EOF
POSTGRES_PASSWORD=${POSTGRES_PASSWORD}
JWT_ACCESS_SECRET=${JWT_ACCESS_SECRET}
JWT_REFRESH_SECRET=${JWT_REFRESH_SECRET}
ADMIN_SETUP_TOKEN=${ADMIN_SETUP_TOKEN}
INSTALL_DEMO_DATA=1
ADMIN_PHONE=${ADMIN_PHONE}
ADMIN_INITIAL_PASSWORD=${ADMIN_INITIAL_PASSWORD}
ADMIN_NAME=机构管理员
BOOTSTRAP_ADMIN=1
OTP_MODE=dev
DEV_OTP=123456
OTP_DEV_ALLOWLIST=13800000001,13800000002,13900000001,13900000002
API_PORT=3000
S0_NOTIFICATION_MODE=console
S0_WEBHOOK_URL=
# 可选开发者诊断模式；留空禁用。填入随机密钥后重启 API。
DEVELOPER_ACCESS_KEY=
DEVELOPER_TOKEN_SECRET=
DEVELOPER_TOKEN_TTL_SECONDS=900
EOF
  chmod 600 .env
  NEW_ENV=1
else
  echo "使用现有 .env（不会覆盖）。"
  NEW_ENV=0
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

API_PORT=${API_PORT:-3000}
INSTALL_DEMO_DATA=${INSTALL_DEMO_DATA:-0}
BOOTSTRAP_ADMIN=${BOOTSTRAP_ADMIN:-0}

compose() {
  docker compose -f docker-compose.portable.yml --env-file .env "$@"
}

echo "1/5 构建镜像..."
compose build

echo "2/5 启动数据库并执行迁移..."
compose up -d db
compose run --rm api sh -c 'cd /app/apps/api && npx prisma migrate deploy'

if [ "$INSTALL_DEMO_DATA" = "1" ]; then
  echo "3/5 写入合成演示数据（仅适用于新库）..."
  compose run --rm api sh -c 'cd /app/apps/api && node dist/seed.js'
else
  echo "3/5 跳过演示数据（INSTALL_DEMO_DATA=${INSTALL_DEMO_DATA}）。"
fi

if [ "$NEW_ENV" = "1" ] || [ "$BOOTSTRAP_ADMIN" = "1" ]; then
  echo "4/5 初始化首个机构管理员..."
  compose run --rm api sh -c 'cd /app/apps/api && node dist/bootstrap-admin.js'
else
  echo "4/5 保留现有管理员（BOOTSTRAP_ADMIN=${BOOTSTRAP_ADMIN}）。"
fi

echo "5/5 启动服务..."
compose up -d

echo "等待 API 健康检查..."
i=0
while [ "$i" -lt 60 ]; do
  if curl -fsS "http://127.0.0.1:${API_PORT}/v1/health" >/dev/null 2>&1; then
    break
  fi
  i=$((i + 1))
  sleep 2
done
if [ "$i" -ge 60 ]; then
  echo "API 未在 120 秒内就绪，请运行：docker compose -f docker-compose.portable.yml logs api" >&2
  exit 1
fi

echo ""
echo "安装完成。入口："
echo "  患者端    http://localhost:8080"
echo "  医护端    http://localhost:8081"
echo "  医护手机  http://localhost:8081/m/"
echo "  管理后台  http://localhost:8082"
echo "  合作方    http://localhost:8083"
echo "  合作方手机 http://localhost:8083/m/"
echo "  API 健康  http://127.0.0.1:${API_PORT}/v1/health"
echo ""
if [ "$INSTALL_DEMO_DATA" = "1" ]; then
  echo "演示管理员：${ADMIN_PHONE}"
  if [ "$NEW_ENV" = "1" ]; then
    echo "演示管理员密码：${ADMIN_INITIAL_PASSWORD}"
  else
    echo "演示管理员密码：请查看现有 .env 的 ADMIN_INITIAL_PASSWORD"
  fi
  echo "演示患者验证码：123456（仅本地演示，生产请关闭 OTP_MODE=dev）"
fi
echo ""
echo "数据卷：chronic-care-portable_chronic_pgdata"
echo "停止：docker compose -f docker-compose.portable.yml down"
echo "删除数据：docker compose -f docker-compose.portable.yml down -v"
