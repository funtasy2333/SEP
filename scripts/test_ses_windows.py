"""Test PowerShell network fallback and Windows portable upgrades in temporary directories."""
import hashlib
import http.server
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parents[1]
PWSH = os.environ.get('SES_PWSH') or shutil.which('pwsh') or 'pwsh'


class Downloads(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.requests = []
        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                cls.requests.append(self.path)
                self.send_response(200 if self.path == '/ok' else 503)
                self.end_headers()
                self.wfile.write(b'SES download' if self.path == '/ok' else b'unavailable')
            def log_message(self, *args):
                pass
        cls.server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = 'http://127.0.0.1:' + str(cls.server.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def run_ps(self, command):
        script = str(ROOT / 'scripts/ses-windows.ps1').replace("'", "''")
        return subprocess.run([PWSH, '-NoProfile', '-NonInteractive', '-Command',
            f"$ErrorActionPreference='Stop'; . '{script}'; {command}"],
            capture_output=True, text=True, timeout=30)

    def test_official_success_never_contacts_mirror(self):
        self.requests.clear()
        with tempfile.TemporaryDirectory(prefix='SES 中文 ') as temp:
            target = Path(temp) / 'node.zip'
            result = self.run_ps(f"Invoke-SesDownload '{self.base}/ok' '{self.base}/mirror' '{target}'")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(target.read_bytes(), b'SES download')
            self.assertEqual(self.requests, ['/ok'])

    def test_unavailable_official_falls_back_to_mirror(self):
        self.requests.clear()
        with tempfile.TemporaryDirectory(prefix='SES 中文 ') as temp:
            target = Path(temp) / 'node.zip'
            result = self.run_ps(f"Invoke-SesDownload '{self.base}/fail' '{self.base}/ok' '{target}'")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(target.read_bytes(), b'SES download')
            self.assertEqual(self.requests, ['/fail', '/ok'])

    def test_both_unavailable_fail_without_partial_file(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / 'node.zip'
            result = self.run_ps(f"Invoke-SesDownload '{self.base}/fail' '{self.base}/fail2' '{target}'")
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(target.exists())
            self.assertFalse(Path(str(target) + '.partial').exists())

    def test_checksum_rejects_corrupt_download(self):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / 'node.zip'
            target.write_bytes(b'SES download')
            good = hashlib.sha256(target.read_bytes()).hexdigest()
            result = self.run_ps(f"Assert-SesHash '{target}' '{good}'; Assert-SesHash '{target}' '{'0' * 64}'")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('SHA256', result.stderr)

    def test_process_ownership_uses_literal_paths_and_rejects_pid_reuse(self):
        result = self.run_ps(r"""
            $stamp = [datetime]::UtcNow
            $entry = 'C:\SES [preview] 中文\packages\server\dist\main.js'
            $state = [pscustomobject]@{pid=123; created=$stamp.Ticks.ToString(); executable='C:\node.exe'; script=$entry}
            $script:ProcessDetails = [pscustomobject]@{CreationDate=$stamp; ExecutablePath='C:\node.exe'; CommandLine=('node.exe "' + $entry + '"')}
            function Get-CimInstance { return $script:ProcessDetails }
            if (!(Test-SesOwned $state)) { throw 'Literal bracket path rejected' }
            $script:ProcessDetails.CreationDate = $stamp.AddSeconds(1)
            if (Test-SesOwned $state) { throw 'Reused PID accepted' }
        """)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_dependency_key_changes_with_node_abi(self):
        result = self.run_ps(r"""
            $script:SesNode = 'Fake-SesNode'
            $script:NodeAbi = '127'
            function Fake-SesNode { param([string]$p); if ($p -eq 'process.versions.modules') { return $script:NodeAbi }; return 'x64' }
            $before = Get-SesDependencyKey 'lockhash'
            $script:NodeAbi = '137'
            if ($before -eq (Get-SesDependencyKey 'lockhash')) { throw 'Node ABI missing from dependency key' }
        """)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_dependency_install_does_not_install_playwright_browser(self):
        with tempfile.TemporaryDirectory() as temp:
            root = temp.replace("'", "''")
            result = self.run_ps(f"$script:SesRoot = '{root}'; " + r"""
                $script:SesRun = $script:SesRoot
                $script:SesNode = 'node.exe'
                $script:SesPnpm = 'pnpm.cjs'
                $script:InstallCount = 0
                function Get-FileHash { return @{Hash='test lockfile hash'} }
                function Get-SesDependencyKey { return 'test dependency key' }
                function Confirm-SesSqlite {}
                function Invoke-SesCommand([string]$File, [string[]]$Arguments) {
                    if ($File -ne 'node.exe' -or $Arguments[0] -ne 'pnpm.cjs' -or $Arguments[1] -ne 'install') {
                        throw "Unexpected startup install command: $File $Arguments"
                    }
                    if ($env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD -ne '1') {
                        throw 'Playwright browser download was enabled during dependency installation'
                    }
                    $script:InstallCount += 1
                }
                $env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '0'
                Install-SesDependencies
                if ($script:InstallCount -ne 1) { throw 'Expected one dependency installation' }
                if ($env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD -ne '0') { throw 'Download setting was not restored' }
                $marker = Get-Content -LiteralPath (Join-Path $script:SesRun 'dependencies.sha256') -Raw
                if ($marker.Trim() -ne 'test dependency key') { throw 'Dependency marker was not written' }
            """)
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_unsupported_installed_node_selects_portable_runtime(self):
        result = self.run_ps("""
            foreach ($version in @('v21.7.3', 'v22.0.0', 'v22.11.0', 'v26.0.0')) {
                if (Test-SesNodeVersion $version) { throw "Unsupported Node accepted: $version" }
            }
            foreach ($version in @('v20.19.0', 'v22.12.0', 'v22.22.0', 'v24.0.0', 'v24.24.0')) {
                if (!(Test-SesNodeVersion $version)) { throw "Supported Node rejected: $version" }
            }
        """)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_version_floor(self):
        result = self.run_ps("if ((Test-SesVersion 'v20.18.9' '20.19.0') -or !(Test-SesVersion 'v20.19.0' '20.19.0') -or (Test-SesVersion 'invalid' '20.19.0')) { throw 'version floor' }")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_plugin_hint_tracks_moved_install_and_preserves_settings(self):
        with tempfile.TemporaryDirectory(prefix='SES [test] 中文 ') as temp:
            profile = Path(temp)
            folder = profile / '.ses'
            folder.mkdir()
            explicit = folder / 'plugin-config.json'
            explicit.write_bytes(b'{"sesHome":"manual"}')
            root = str(profile).replace("'", "''")
            result = self.run_ps(f"$env:USERPROFILE = '{root}'; " + r"""
                $script:SesRoot = Join-Path $env:USERPROFILE 'old'
                Save-SesInstallPath
                $script:SesRoot = Join-Path $env:USERPROFILE 'new [path]'
                Save-SesInstallPath
                $env:USERPROFILE = Join-Path $env:USERPROFILE '.ses/plugin-config.json'
                Save-SesInstallPath
            """)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads((folder / 'last-install.json').read_text(encoding='utf-8')),
                             {'sesHome': str(profile / 'new [path]')})
            self.assertEqual(explicit.read_bytes(), b'{"sesHome":"manual"}')

    def test_source_mode_clears_inherited_client_dist(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / 'scripts').mkdir()
            (root / 'packages/client/node_modules/vite/bin').mkdir(parents=True)
            (root / 'packages/server/dist').mkdir(parents=True)
            (root / 'ses-build.json').write_text('{"version":"0.3.3-preview","channel":"commit","commit":"abc"}', encoding='utf-8')
            root_ps = str(root).replace("'", "''")
            result = self.run_ps(f"$script:SesRoot = '{root_ps}'; $script:SesRun = Join-Path $script:SesRoot '.ses-run'; " + r"""
                $env:USERPROFILE = $script:SesRoot
                $script:ObservedClientDist = [ordered]@{}
                function Assert-SesPort([int]$Port, [string]$Role) {}
                function Initialize-SesRuntime { $script:SesNode = 'node.exe'; $script:SesPnpm = 'pnpm.cjs' }
                function Install-SesDependencies {}
                function Get-SesListeners([int]$Port) { return @() }
                function Invoke-SesCommand([string]$File, [string[]]$Arguments) {}
                function Start-SesService([string]$Role, [string]$Entry, [string[]]$ExtraArguments, [string]$Url) {
                    $script:ObservedClientDist[$Role] = [Environment]::GetEnvironmentVariable('SES_CLIENT_DIST')
                }
                function Invoke-WebRequest { param($Uri, $TimeoutSec, [switch]$UseBasicParsing) }
                $savedForceBuild = $env:SES_FORCE_BUILD
                $env:SES_CLIENT_DIST = 'C:\stale\.ses-runtime\client'
                $env:SES_FORCE_BUILD = '1'
                $env:SES_NO_OPEN = '1'
                $env:SES_NO_SHORTCUT = '1'
                try {
                    Invoke-SesMain 'start'
                } finally {
                    $env:SES_FORCE_BUILD = $savedForceBuild
                }
                if (!$script:ObservedClientDist.Contains('server') -or !$script:ObservedClientDist.Contains('client')) { throw 'missing Start-SesService call' }
                if ($script:ObservedClientDist['server']) { throw "server saw stale SES_CLIENT_DIST: $($script:ObservedClientDist['server'])" }
                if ($script:ObservedClientDist['client']) { throw "client saw stale SES_CLIENT_DIST: $($script:ObservedClientDist['client'])" }
                if ($env:SES_CLIENT_DIST -ne 'C:\stale\.ses-runtime\client') { throw "SES_CLIENT_DIST was not restored: $env:SES_CLIENT_DIST" }
            """)
            self.assertEqual(result.returncode, 0, result.stderr)


@unittest.skipUnless(os.name == 'nt', 'Requires native Windows executable locking')
class PortableUpgrade(unittest.TestCase):
    def test_held_mcp_client_then_retry_and_rollback(self):
        from test_apply_update import NODE, snapshot, write, write_plan
        from test_mcp_package import MCP, portable, offline_smoke
        with tempfile.TemporaryDirectory(prefix='SES [测试] 中文 ') as tmp:
            base = Path(tmp)
            archive = portable(base, 'windows', native=True)
            root = base / 'SES'
            upd = root / '.ses-update'
            node = root / '.ses-runtime/node.exe'
            node.parent.mkdir(parents=True)
            shutil.copy2(NODE, node)
            for name in MCP | {'ses-mcp.cmd'}:
                write(root / name, (ROOT / name).read_bytes())
            write(root / '.ses-runtime/previous', 'old runtime')
            write(root / 'ses-build.json', '{"version":"0.4.1-preview"}')
            write(root / '.env', 'KEY=unchanged')
            write(root / 'packages/server/data/ses.db', 'documents')
            write(root / '.ses-run/shortcuts-initialized.json', '{}')
            skip = ('.ses-update', '.ses-run', 'output')
            before = snapshot(root, skip=skip)

            def upgrade(expect, fail_after='', start='exit 0'):
                (upd / 'lock').mkdir(parents=True)
                shutil.copy2(archive, upd / 'download.zip')
                shutil.copy2(ROOT / 'scripts/ses-upgrade.ps1', upd)
                # Fail if the executor uses the old copy for apply or rollback.
                previous = (ROOT / 'scripts/apply-update.cjs').read_text(encoding='utf-8')
                write(upd / 'apply-update.cjs', previous.replace("'use strict';",
                      "'use strict'; if (['apply', 'rollback'].includes(process.argv[2])) process.exit(77);"))
                write_plan(root, 'windows', node=str(node), channel='stable', fromVersion='0.4.1-preview')
                result = subprocess.run([PWSH, '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                                         str(upd / 'ses-upgrade.ps1'), '-Root', str(root)],
                                        env={**os.environ, 'SES_UPGRADE_STOP_CMD': 'exit 0', 'SES_UPGRADE_START_CMD': start,
                                             'SES_APPLY_TEST_FAIL_AFTER': fail_after},
                                        capture_output=True, timeout=180)
                status = json.loads((root / '.ses-run/upgrade-status.json').read_text(encoding='utf-8-sig'))
                self.assertEqual(status['state'], expect, result.stdout + result.stderr)
                self.assertEqual(result.returncode == 0, expect == 'succeeded')
                self.assertFalse((upd / 'lock').exists())
                self.assertEqual((root / '.ses-run/shortcuts-initialized.json').read_bytes(), b'{}')
                self.assertTrue(list((root / 'output/upgrade-backups').glob('ses-before-upgrade-*/ses.db')))
                return status

            with subprocess.Popen([str(node), str(root / 'scripts/ses-mcp.cjs')],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE) as host:
                try:
                    host.stdin.write(b'{"jsonrpc":"2.0","id":1,"method":"ping"}\n')
                    host.stdin.flush()
                    self.assertIn('result', json.loads(host.stdout.readline()))
                    self.assertIn('MCP', upgrade('rolled-back')['message'])
                    self.assertIsNone(host.poll())
                    self.assertEqual(before, snapshot(root, skip=skip))
                finally:
                    host.stdin.close()
                    host.wait(timeout=15)
            upgrade('rolled-back', fail_after='5')
            self.assertEqual(before, snapshot(root, skip=skip))
            # Reconnect during validation of the newly installed runtime. Keep
            # stdin open like a real host. The previous version must then restart.
            write(upd / 'detect-node.cjs', "require('node:fs').writeFileSync('.ses-update/node-started', 'yes')")
            upgrade('rolled-back', start=r"""
                $root = $env:SES_UPGRADE_ROOT
                if (Test-Path -LiteralPath (Join-Path $root '.ses-runtime/previous')) { exit 0 }
                if (!(Test-Path -LiteralPath (Join-Path $root '.ses-update/lock'))) { exit 2 }
                if (!(Test-Path -LiteralPath (Join-Path $root '.ses-runtime/server/dist/main.js'))) { exit 3 }
                $psi = New-Object System.Diagnostics.ProcessStartInfo
                $psi.FileName = $env:ComSpec
                $psi.Arguments = '/d /v:off /c ses-mcp.cmd'
                $psi.WorkingDirectory = $root
                $psi.UseShellExecute = $false
                $psi.RedirectStandardInput = $true
                $psi.RedirectStandardOutput = $true
                $psi.RedirectStandardError = $true
                $psi.EnvironmentVariables['NODE_OPTIONS'] = '--require=./.ses-update/detect-node.cjs'
                $client = [Diagnostics.Process]::Start($psi)
                try {
                    if (!$client.WaitForExit(8000)) { throw 'MCP reconnect held the new runtime' }
                    if ($client.ExitCode -ne 1 -or $client.StandardOutput.ReadToEnd() -ne '' -or
                        $client.StandardError.ReadToEnd() -notmatch 'upgrade in progress') { throw 'Unexpected reconnect result' }
                } finally {
                    $client.StandardInput.Close()
                    if (!$client.WaitForExit(5000)) { $client.Kill() }
                    $client.Dispose()
                }
                [IO.File]::WriteAllText((Join-Path $root 'packages/server/data/ses.db'), 'failed migration')
                [IO.File]::WriteAllText((Join-Path $root '.ses-update/reconnect-blocked'), 'yes')
                exit 1
            """)
            self.assertTrue((upd / 'reconnect-blocked').exists())
            self.assertFalse((upd / 'node-started').exists())
            self.assertEqual(before, snapshot(root, skip=skip))
            offline_smoke(root)
            upgrade('succeeded')
            self.assertFalse((root / '.ses-runtime/previous').exists())
            offline_smoke(root)


if __name__ == '__main__':
    unittest.main()
