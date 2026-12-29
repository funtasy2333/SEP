#!/bin/bash
# macOS 启动/退出入口共用逻辑。后台进程不依赖 Terminal 窗口。
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd -P)"
RUN="$ROOT/.ses-run"
LABEL="local.ses.$(printf '%s' "$ROOT" | shasum | cut -c1-12)"
cd "$ROOT"

listener() {
  lsof -nP -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null | sort -u || true
}

xml_escape() {
  local s="$1" out="" i ch sq="'" dq='"'
  for ((i = 0; i < ${#s}; i++)); do
    ch="${s:$i:1}"
    if [ "$ch" = '&' ]; then
      out="${out}&amp;"
    elif [ "$ch" = '<' ]; then
      out="${out}&lt;"
    elif [ "$ch" = '>' ]; then
      out="${out}&gt;"
    elif [ "$ch" = "$dq" ]; then
      out="${out}&quot;"
    elif [ "$ch" = "$sq" ]; then
      out="${out}&apos;"
    else
      out="${out}${ch}"
    fi
  done
  printf '%s' "$out"
}

launch_domain() {
  printf 'gui/%s' "$(id -u)"
}

bootout_service() {
  local domain count
  domain="$(launch_domain)"
  launchctl bootout "$domain/$1" 2>/dev/null || launchctl remove "$1" 2>/dev/null || true
  for count in {1..10}; do
    launchctl print "$domain/$1" >/dev/null 2>&1 || return 0
    sleep 0.1
  done
}

write_service_plist() {
  local plist_path="$1" label="$2" log_file="$3" arg
  shift 3
  local x_label x_log x_path
  x_label="$(xml_escape "$label")"
  x_log="$(xml_escape "$log_file")"
  x_path="$(xml_escape "$PATH")"
  {
    printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>'
    printf '%s\n' '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">'
    printf '%s\n' '<plist version="1.0">'
    printf '%s\n' '<dict>'
    printf '  <key>Label</key>\n  <string>%s</string>\n' "$x_label"
    printf '  <key>ProgramArguments</key>\n  <array>\n'
    for arg in "$@"; do
      printf '    <string>%s</string>\n' "$(xml_escape "$arg")"
    done
    printf '  </array>\n'
    printf '  <key>EnvironmentVariables</key>\n  <dict>\n    <key>PATH</key>\n    <string>%s</string>\n  </dict>\n' "$x_path"
    printf '  <key>RunAtLoad</key>\n  <true/>\n'
    printf '  <key>StandardOutPath</key>\n  <string>%s</string>\n' "$x_log"
    printf '  <key>StandardErrorPath</key>\n  <string>%s</string>\n' "$x_log"
    printf '%s\n' '</dict>'
    printf '%s\n' '</plist>'
  } > "$plist_path"
}

owned() {
  local details job_pid
  job_pid="$(launchctl list "$LABEL.$2" 2>/dev/null | sed -nE 's/^[[:space:]]*"PID" = ([0-9]+);$/\1/p')" || return 1
  [ "$job_pid" = "$1" ] || return 1
  details="$(lsof -a -p "$1" -d cwd -Fcn 2>/dev/null)" || return 1
  [[ "$details" == *$'\ncnode\n'* && "$details" == *$'\nn'"$ROOT/packages/$2" ]]
}

check_port() {
  local pid
  for pid in $(listener "$1"); do
    if ! owned "$pid" "$2"; then
      echo "端口 $1 被其他进程（PID ${pid}）占用，请先释放端口。"
      echo "如已通过 pnpm dev 启动 SES，请先在原终端按 Ctrl+C，再运行本脚本。"
      return 1
    fi
  done
}

wait_ready() {
  local count job_info
  for count in {1..60}; do
    if curl --fail --silent --max-time 2 "$2" >/dev/null; then
      return 0
    fi
    job_info="$(launchctl list "$1" 2>/dev/null)" || break
    if (( count >= 2 )) && [[ "$job_info" == *'"LastExitStatus"'* ]] && [[ "$job_info" != *'"PID"'* ]]; then
      break
    fi
    sleep 1
  done
  echo "服务启动失败，日志：$3"
  tail -n 25 "$3"
  return 1
}

require_runtime() {
  local tool="$1" name="$2" minimum="$3" detected i
  local -a actual required
  command -v "$tool" >/dev/null || {
    echo "请先安装 ${name}（>=${minimum}）。"
    return 1
  }
  detected="$("$tool" --version 2>/dev/null)" || detected="无法读取"
  if [[ "$detected" =~ ^v?([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
    actual=("${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "${BASH_REMATCH[3]}")
    IFS=. read -r -a required <<< "$minimum"
    for i in 0 1 2; do
      if (( 10#${actual[$i]} > 10#${required[$i]} )); then return 0; fi
      if (( 10#${actual[$i]} < 10#${required[$i]} )); then break; fi
      if [ "$i" = 2 ]; then return 0; fi
    done
  fi
  echo "${name} 版本不符合要求（检测到：${detected}；需要 >=${minimum}）。请安装符合要求的正式版本后重试。"
  return 1
}

# Keep the last successful install separate from explicit plugin settings.
save_install_path() {
  "$1" - "$ROOT" "$HOME" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [, , sesHome, home] = process.argv;
const dir = path.join(home, '.ses');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const tmp = path.join(dir, 'last-install.' + process.pid + '.tmp');
fs.writeFileSync(tmp, JSON.stringify({ sesHome }), { flag: 'wx', mode: 0o600 });
try {
  fs.renameSync(tmp, path.join(dir, 'last-install.json'));
} finally {
  fs.rmSync(tmp, { force: true });
}
NODE
}

start() {
  local runtime="" node_exe entry="dist/main.js" client_dist="" frontend_role=client
  local ready_url=http://127.0.0.1:3000/api/documents
  unset SES_CLIENT_DIST
  if [ -f ses-build.json ]; then
    runtime="$(sed -nE 's/^[[:space:]]*"runtime"[[:space:]]*:[[:space:]]*"([^"]*)"[[:space:]]*,?[[:space:]]*$/\1/p' ses-build.json)"
  fi
  if [ "$runtime" = macos-arm64 ]; then
    if [ "$(uname -m)" != arm64 ]; then
      echo '这个压缩包适用于 Apple Silicon（arm64），请在原生终端中启动。' >&2
      return 1
    fi
    node_exe="$ROOT/.ses-runtime/node"
    entry="$ROOT/.ses-runtime/server/dist/main.js"
    client_dist="$ROOT/.ses-runtime/client"
    if [ ! -x "$node_exe" ] || [ ! -f "$entry" ] || [ ! -f "$client_dist/index.html" ]; then
      echo '启动文件或运行依赖缺失，请完整解压 SES 压缩包后重试。' >&2
      return 1
    fi
    frontend_role=server
    ready_url=http://localhost:5173/
    mkdir -p "$ROOT/packages/server"
  else
    export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
    require_runtime node Node.js 20.19.0
    require_runtime pnpm pnpm 9.0.0
    node_exe="$(command -v node)"
  fi
  check_port 3000 server
  check_port 5173 "$frontend_role"
  mkdir -p "$RUN"
  if ! mkdir "$RUN/start.lock" 2>/dev/null; then
    echo "另一次启动尚未结束。如上次被强制中断，可删除 $RUN/start.lock 后重试。"
    return 1
  fi
  server_job=""
  client_job=""
  success=0
  # 失败时只回收本次新启动的进程，保留原来已经运行的服务。
  trap 'if [ "$success" != 1 ]; then
    if [ -n "$server_job" ]; then
      bootout_service "$server_job"
      rm -f "$RUN/server.plist"
    fi
    if [ -n "$client_job" ]; then
      bootout_service "$client_job"
      rm -f "$RUN/client.plist"
    fi
  fi
  rmdir "$RUN/start.lock" 2>/dev/null || true' EXIT

  if [ -z "$client_dist" ] && { ! cmp -s pnpm-lock.yaml node_modules/.pnpm/lock.yaml ||
     [ ! -e packages/server/node_modules/@modelcontextprotocol/sdk/package.json ] ||
     [ ! -e packages/io/node_modules/typescript/package.json ]; }; then
    echo "正在按锁文件补齐依赖……"
    local store=""
    local -a install_args=(install --frozen-lockfile)
    if [ -f node_modules/.modules.yaml ]; then
      store="$(sed -nE 's/^[[:space:]]*"?storeDir"?:[[:space:]]*"?([^",]+)"?,?$/\1/p' node_modules/.modules.yaml)"
    fi
    if [ -n "$store" ]; then
      install_args+=(--store-dir "$store")
    fi
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm "${install_args[@]}"
  fi
  if [ -z "$client_dist" ] && ! "$node_exe" scripts/check-sqlite.cjs >/dev/null 2>&1; then
    echo "正在修复 SQLite 原生模块……"
    pnpm --filter @ses/server rebuild better-sqlite3
    "$node_exe" scripts/check-sqlite.cjs
  fi

  if [ -z "$(listener 3000)" ]; then
    if [ -z "$client_dist" ]; then
      if [ "${SES_FORCE_BUILD:-0}" = 1 ] || ! "$node_exe" scripts/build-state.cjs check; then
        echo "正在构建 SES 后端……"
        pnpm --filter @ses/server build
        "$node_exe" scripts/build-state.cjs record
      else
        echo "代码未变化，跳过构建。"
      fi
    fi
    # 启动会同步数据库表结构，因此在启动前保存 SQLite 一致性备份，并自动裁剪旧的启动/升级备份。
    "$node_exe" scripts/backup-db.cjs
    echo "正在启动后端……"
    server_job="$LABEL.server"
    bootout_service "$server_job"
    write_service_plist "$RUN/server.plist" "$server_job" "$RUN/server.log" \
      /bin/bash -c 'cd "$1" && exec env PORT=3000 SES_LISTEN_HOST=127.0.0.1 SES_LAUNCHER=macos "SES_CLIENT_DIST=$4" "SES_MCP_INSTANCE_FILE=$5" "SES_MCP_APPS=$6" "$2" "$3"' \
      ses-server "$ROOT/packages/server" "$node_exe" "$entry" "$client_dist" "$RUN/mcp-instance" "${SES_MCP_APPS:-}"
    launchctl bootstrap "$(launch_domain)" "$RUN/server.plist"
    wait_ready "$server_job" "$ready_url" "$RUN/server.log"
  fi
  if [ -z "$client_dist" ] && [ -z "$(listener 5173)" ]; then
    echo "正在启动前端……"
    client_job="$LABEL.client"
    bootout_service "$client_job"
    write_service_plist "$RUN/client.plist" "$client_job" "$RUN/client.log" \
      /bin/bash -c 'cd "$1" && exec "$2" node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort' \
      ses-client "$ROOT/packages/client" "$node_exe"
    launchctl bootstrap "$(launch_domain)" "$RUN/client.plist"
    wait_ready "$client_job" http://localhost:5173/ "$RUN/client.log"
  fi
  curl --fail --silent --max-time 5 http://localhost:5173/api/documents >/dev/null
  success=1
  save_install_path "$node_exe" || echo "提示：无法记录 SES 目录，插件可通过 SES_HOME 手动指定位置。" >&2
  echo "SES 已启动：http://localhost:5173/"
  echo "日志目录：$RUN"
  if [ "${SES_NO_SHORTCUT:-0}" != 1 ] && [ "${SES_NO_OPEN:-0}" != 1 ] && [ -f "$ROOT/scripts/ses-desktop.sh" ]; then
    /bin/bash "$ROOT/scripts/ses-desktop.sh" ensure-first-shortcuts >/dev/null || echo "提示：未能自动创建快捷方式，可稍后在网页设置中创建。"
  fi
  if [ "${SES_NO_OPEN:-0}" != 1 ]; then
    open http://localhost:5173/ || true
  fi
}

stop() {
  if [ -d "$RUN/start.lock" ]; then
    echo "SES 正在启动，请等待启动完成后再退出。"
    return 1
  fi
  local port package pid count failed=0
  # The bundled server owns both ports, so stop it before checking the source launcher’s separate client.
  for port in 3000 5173; do
    if [ "$port" = 5173 ]; then package=client; else package=server; fi
    for pid in $(listener "$port"); do
      if owned "$pid" "$package"; then
        echo "正在停止 ${package}（PID ${pid}）……"
        kill -TERM "$pid"
        for count in {1..30}; do
          owned "$pid" "$package" || break
          sleep 0.2
        done
        if owned "$pid" "$package"; then
          echo "进程 $pid 尚未退出，请检查。"
          failed=1
        fi
      else
        echo "跳过端口 $port 的其他进程（PID ${pid}）。"
      fi
    done
  done
  bootout_service "$LABEL.client"
  bootout_service "$LABEL.server"
  rm -f "$RUN/client.plist" "$RUN/server.plist" "$RUN/client.pid" "$RUN/server.pid"
  [ "$failed" = 0 ] || return 1
  echo "本脚本管理的 SES 已退出，文档数据保留。"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  *) echo "用法：$0 start|stop"; exit 1 ;;
esac
