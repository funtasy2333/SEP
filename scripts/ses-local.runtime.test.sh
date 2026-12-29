#!/bin/bash
# 用受控命令输出验证真实启动入口，在构建及服务启停前结束。
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd -P)"

if grep -q 'launchctl submit' "$ROOT/scripts/ses-local.sh"; then
  echo 'FAIL: ses-local.sh must not use deprecated launchctl submit' >&2
  exit 1
fi

# Run the version guards in a disposable source tree as well.
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
mkdir -p "$fixture/scripts" "$fixture/node_modules"
cp "$ROOT/scripts/ses-local.sh" "$fixture/scripts/"
cp "$ROOT/ses-mcp.command" "$fixture/"
mkdir "$fixture/.ses-runtime"
cat > "$fixture/.ses-runtime/node" <<'SH'
#!/bin/bash
[ "$#" = 1 ] && [ "$1" = "$EXPECTED_ENTRY" ]
SH
chmod +x "$fixture/.ses-runtime/node"
EXPECTED_ENTRY="$(cd "$fixture" && pwd -P)/scripts/ses-mcp.cjs" "$fixture/ses-mcp.command" ignored
rm "$fixture/.ses-runtime/node"
rmdir "$fixture/.ses-runtime"

node() {
  if [ "$1" = --version ]; then
    printf '%s\n' "$SES_TEST_NODE_VERSION"
    return
  fi
  if [ "${SES_TEST_REBUILD_SQLITE:-0}" = 1 ]; then
    if [ "$1" = scripts/check-sqlite.cjs ]; then
      if [ "${SES_TEST_SQLITE_FAIL_ALWAYS:-0}" != 1 ] && [ -n "${SES_TEST_SQLITE_MARKER:-}" ] && [ -f "$SES_TEST_SQLITE_MARKER" ]; then
        echo SQLITE_CHECK_PASSED
        return 0
      fi
      return 1
    fi
    if [ "$1" = scripts/build-state.cjs ] && [ "${2:-}" = check ]; then
      return 1
    fi
  fi
  echo UNEXPECTED_NODE_CALL; return 91
}
pnpm() {
  if [ "$1" = --version ]; then
    printf '%s\n' "$SES_TEST_PNPM_VERSION"
    return
  fi
  if [ "${SES_TEST_REBUILD_SQLITE:-0}" = 1 ]; then
    if [ "$1" = --filter ] && [ "${2:-}" = @ses/server ] && [ "${3:-}" = rebuild ] && [ "${4:-}" = better-sqlite3 ] && [ "$#" = 4 ]; then
      : > "$SES_TEST_SQLITE_MARKER"
      echo PNPM_REBUILD_SQLITE
      return 0
    fi
    if [ "$1" = --filter ] && [ "${2:-}" = @ses/server ] && [ "${3:-}" = build ] && [ "$#" = 3 ]; then
      echo REACHED_BUILD_AFTER_SQLITE_REPAIR
      return 94
    fi
    echo UNEXPECTED_PNPM_CALL; return 92
  fi
  [ "${SES_TEST_INSTALL:-0}" = 1 ] && [ "$1" = install ] && [ "$2" = --frozen-lockfile ] || {
    echo UNEXPECTED_PNPM_CALL; return 92;
  }
  if [ -n "${SES_CLIENT_DIST:-}" ]; then
    echo "UNEXPECTED_CLIENT_DIST:${SES_CLIENT_DIST}"; return 92;
  fi
  if [ -n "$SES_TEST_EXPECTED_STORE" ]; then
    [ "$#" = 4 ] && [ "$3" = --store-dir ] && [ "$4" = "$SES_TEST_EXPECTED_STORE" ] || {
      echo UNEXPECTED_PNPM_STORE; return 92;
    }
  else
    [ "$#" = 2 ] || { echo UNEXPECTED_PNPM_STORE; return 92; }
  fi
  [ "${PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:-}" = 1 ] || { echo UNEXPECTED_BROWSER_DOWNLOAD; return 92; }
  echo PNPM_INSTALL_SKIP_BROWSER
  return 93
}
lsof() { [ "${SES_TEST_INSTALL:-0}" = 1 ] || [ "${SES_TEST_REBUILD_SQLITE:-0}" = 1 ] || printf '789999\n'; }
launchctl() { return 1; }
export -f node pnpm lsof launchctl

check() {
  local output status=0
  output="$(SES_TEST_NODE_VERSION="$1" SES_TEST_PNPM_VERSION="$2" \
    /bin/bash "$fixture/scripts/ses-local.sh" start 2>&1)" || status=$?
  if [ "$status" = 0 ] || [[ "$output" != *"$3"* ]] ||
     [[ "$output" == *UNEXPECTED_* ]]; then
    printf 'FAIL: Node=%s pnpm=%s exit=%s\n%s\n' "$1" "$2" "$status" "$output"
    return 1
  fi
  printf 'PASS: Node=%s pnpm=%s -> %s\n' "$1" "$2" "$3"
}

check v18.20.8 10.33.0 'Node.js 版本不符合要求'
check v20.18.9 10.33.0 'Node.js 版本不符合要求'
check v20.19.0 8.15.9 'pnpm 版本不符合要求'
check v22.22.3 8.99.0 'pnpm 版本不符合要求'
check v20.19.0 9.0.0 '端口 3000 被其他进程'
check v20.19.1 9.1.0 '端口 3000 被其他进程'
check v20.20.0 10.0.0 '端口 3000 被其他进程'
check v22.0.0 10.33.0 '端口 3000 被其他进程'
check v24.24.0 10.33.0 '端口 3000 被其他进程'
check invalid 10.33.0 'Node.js 版本不符合要求'
check v22.22.3 invalid 'pnpm 版本不符合要求'

check_install() {
  local output status=0
  output="$(SES_TEST_INSTALL=1 SES_TEST_EXPECTED_STORE="$1" PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=0 \
    SES_CLIENT_DIST=/stale/.ses-runtime/client \
    SES_TEST_NODE_VERSION=v24.24.0 SES_TEST_PNPM_VERSION=10.33.0 \
    /bin/bash "$fixture/scripts/ses-local.sh" start 2>&1)" || status=$?
  if [ "$status" != 93 ] || [[ "$output" != *PNPM_INSTALL_SKIP_BROWSER* ]]; then
    printf 'FAIL: pnpm install exit=%s\n%s\n' "$status" "$output"
    return 1
  fi
  printf 'PASS: pnpm install skips Playwright browser download and clears SES_CLIENT_DIST (store: %s)\n' "${1:-default}"
}

check_install ''
store="$fixture/existing store/v10"
printf '  "storeDir": "%s",\n' "$store" > "$fixture/node_modules/.modules.yaml"
check_install "$store"

mkdir -p "$fixture/node_modules/.pnpm" \
  "$fixture/packages/server/node_modules/@modelcontextprotocol/sdk" \
  "$fixture/packages/io/node_modules/typescript"
printf 'lockfileVersion: 9.0\n' > "$fixture/pnpm-lock.yaml"
cp "$fixture/pnpm-lock.yaml" "$fixture/node_modules/.pnpm/lock.yaml"
printf '{}' > "$fixture/packages/server/node_modules/@modelcontextprotocol/sdk/package.json"
printf '{}' > "$fixture/packages/io/node_modules/typescript/package.json"

marker="$fixture/sqlite-rebuilt"
output="$(SES_TEST_REBUILD_SQLITE=1 SES_TEST_SQLITE_MARKER="$marker" \
  SES_TEST_NODE_VERSION=v24.24.0 SES_TEST_PNPM_VERSION=10.33.0 \
  /bin/bash "$fixture/scripts/ses-local.sh" start 2>&1)" || status=$?
if [ "${status:-0}" != 94 ] ||
   [[ "$output" != *'正在修复 SQLite 原生模块'* ]] ||
   [[ "$output" != *PNPM_REBUILD_SQLITE* ]] ||
   [[ "$output" != *SQLITE_CHECK_PASSED* ]] ||
   [[ "$output" != *REACHED_BUILD_AFTER_SQLITE_REPAIR* ]] ||
   [[ "$output" == *UNEXPECTED_* ]] ||
   [[ "$output" == *PNPM_INSTALL_SKIP_BROWSER* ]]; then
  printf 'FAIL: sqlite ABI rebuild exit=%s\n%s\n' "${status:-0}" "$output"
  exit 1
fi
printf 'PASS: SQLite ABI mismatch triggers better-sqlite3 rebuild and re-check\n'

status=0
output="$(SES_TEST_REBUILD_SQLITE=1 SES_TEST_SQLITE_FAIL_ALWAYS=1 SES_TEST_SQLITE_MARKER="$marker" \
  SES_TEST_NODE_VERSION=v24.24.0 SES_TEST_PNPM_VERSION=10.33.0 \
  /bin/bash "$fixture/scripts/ses-local.sh" start 2>&1)" || status=$?
if [ "$status" = 0 ] || [ "$status" = 94 ] ||
   [[ "$output" != *PNPM_REBUILD_SQLITE* ]] ||
   [[ "$output" == *REACHED_BUILD_AFTER_SQLITE_REPAIR* ]]; then
  printf 'FAIL: persistent SQLite failure must abort before build (exit=%s)\n%s\n' "$status" "$output"
  exit 1
fi
printf 'PASS: persistent SQLite failure aborts before build\n'

# Exercise the full registration path with only launchd, readiness and build steps stubbed.
(
  export HOME="$fixture/profile" SES_NO_SHORTCUT=1 SES_NO_OPEN=1 SES_TEST_PNPM_VERSION=10.33.0
  mkdir -p "$HOME/.ses"
  printf '%s' '{"sesHome":"manual"}' > "$HOME/.ses/plugin-config.json"
  node() {
    case "$1" in
      --version) echo v24.24.0 ;;
      -) command node "$@" ;;
      scripts/check-sqlite.cjs|scripts/build-state.cjs|scripts/backup-db.cjs) return 0 ;;
      *) return 91 ;;
    esac
  }
  lsof() { return 0; }
  launchctl() { [ "$1" != print ]; }
  curl() { [[ "$*" != *5173/api/documents* || "$READY" = 1 ]]; }
  export -f node lsof launchctl curl
  app="$fixture/项目 [SES] 1"
  mkdir -p "$app"
  cp -R "$fixture/scripts" "$fixture/node_modules" "$fixture/packages" "$fixture/pnpm-lock.yaml" "$app/"
  READY=1 /bin/bash "$app/scripts/ses-local.sh" start
  record="$HOME/.ses/last-install.json"
  check_record() {
    command node -e 'const assert = require("node:assert/strict");
      assert.equal(require(process.argv[1]).sesHome, process.argv[2]);
      assert.equal(require(process.argv[3]).sesHome, "manual")' \
      "$record" "$1" "$HOME/.ses/plugin-config.json"
  }
  before="$(cd "$app" && pwd -P)"
  check_record "$before"
  moved="$fixture/new SES"
  mv "$app" "$moved"
  if READY=0 /bin/bash "$moved/scripts/ses-local.sh" start; then exit 1; fi
  check_record "$before"
  READY=1 /bin/bash "$moved/scripts/ses-local.sh" start
  check_record "$(cd "$moved" && pwd -P)"
  echo 'PASS: only successful starts update the plugin location, manual configuration preserved'
)
