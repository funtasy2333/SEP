#!/usr/bin/env python3
"""Validate and build standalone SES Standard Expert plugin ZIP packages for all hosts."""
import argparse
import json
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PLUGIN_DIR = ROOT / 'plugins' / 'ses-standard-expert'
CODEX_DIR = ROOT / 'plugins' / 'ses-standard-expert-codex'
CODEX_MARKETPLACE = ROOT / '.agents/plugins/marketplace.json'
SERVER_SNAPSHOT = ROOT / 'scripts' / 'mcp' / 'snapshot.json'

TARGETS = ('universal', 'codex', 'claude-code', 'antigravity', 'workbuddy', 'agent-plugin')

AGENT_PLUGIN_ALLOWED_FIELDS = {
    '$schema', 'name', 'version', 'displayName', 'description',
    'author', 'homepage', 'repository', 'license', 'keywords', 'extensions',
}
AGENT_PLUGIN_MCP_ALLOWED_FIELDS = {'$schema', 'mcpServers'}

ANTIGRAVITY_ALLOWED_FIELDS = {
    'name', 'displayName', 'version', 'description', 'logo',
    'suggestedPrompts', 'author', 'homepage', 'repository', 'disabled',
}

FORBIDDEN_PARTS = {'raw', '.git', 'node_modules', '__pycache__'}
FORBIDDEN_SUFFIXES = ('.db', '.sqlite', '.sqlite3', '.pdf', '.docx', '.doc', '.zip')
FORBIDDEN_NAMES = {'.DS_Store', '.codex-marketplace-install.json', '.mcp.json'}

ABS_PATH_PATTERNS = [
    re.compile(r'/Users/[A-Za-z0-9._-]+'),
    re.compile(r'/home/[A-Za-z0-9._-]+'),
    re.compile(r'[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]+', re.IGNORECASE),
]

MD_LINK_RE = re.compile(r'\[[^\]]*\]\(([^)]+)\)')
FENCE_RE = re.compile(r'```[\s\S]*?```')

TEXT_SUFFIXES = {'.md', '.json', '.cjs', '.mjs', '.js', '.ts', '.py', '.sh', '.cmd', '.svg', '.txt', '.yml', '.yaml'}


def read_json(path: Path):
    return json.loads(path.read_text(encoding='utf-8'))


def iter_plugin_files():
    # Antigravity scans the checkout directly and rejects root-level rules in
    # strict mode. Add the entry point only when building other distributions.
    yield Path('AGENTS.md'), ROOT / 'scripts/plugin/agent-entry.md'
    for path in sorted(PLUGIN_DIR.rglob('*')):
        if not path.is_file() and not path.is_symlink():
            continue
        rel = path.relative_to(PLUGIN_DIR)
        yield rel, path


def validate_plugin(check_sync: bool = True) -> list[str]:
    errors: list[str] = []

    if not PLUGIN_DIR.is_dir():
        return [f'Plugin directory missing: {PLUGIN_DIR}']

    # 1. Forbidden files, paths, and suffixes
    for rel, path in iter_plugin_files():
        rel_posix = rel.as_posix()
        if path.is_symlink():
            errors.append(f'Symlink cannot be packaged: {rel_posix}')
            continue
        if rel.name in FORBIDDEN_NAMES and rel_posix != '.mcp.json':
            errors.append(f'Forbidden file present: {rel_posix}')
        if any(part.casefold() in FORBIDDEN_PARTS for part in rel.parts):
            errors.append(f'Forbidden directory/part present: {rel_posix}')
        if path.suffix.lower() in FORBIDDEN_SUFFIXES:
            errors.append(f'Forbidden binary/document suffix present: {rel_posix}')

        # 2. Absolute local path leak scan
        if path.suffix.lower() in TEXT_SUFFIXES or rel.parent.name == 'bin':
            try:
                text = path.read_text(encoding='utf-8')
            except UnicodeDecodeError:
                continue
            for pat in ABS_PATH_PATTERNS:
                m = pat.search(text)
                if m:
                    errors.append(f'Absolute local path found in {rel_posix}: {m.group(0)}')

            # 3. Relative markdown link check
            if path.suffix.lower() == '.md':
                cleaned = FENCE_RE.sub('', text)
                for match in MD_LINK_RE.finditer(cleaned):
                    target = match.group(1).strip().split('#')[0].split('?')[0]
                    if not target or target.startswith(('http://', 'https://', 'mailto:', 'tel:', '<')):
                        continue
                    if target.startswith('file://'):
                        errors.append(f'file:// link in {rel_posix}: {target}')
                        continue
                    resolved = (PLUGIN_DIR / rel.parent / target).resolve()
                    if not resolved.exists():
                        errors.append(f'Broken relative link in {rel_posix}: {target}')

    if (PLUGIN_DIR / 'AGENTS.md').exists():
        errors.append('Keep source rules in rules/AGENTS.md so Antigravity loads them')
    for skill in (PLUGIN_DIR / 'skills').glob('*/SKILL.md'):
        # Antigravity CLI 1.6.4 truncates the UTF-8 body after 24,000 bytes.
        content = skill.read_text(encoding='utf-8')
        body = re.sub(r'\A---\n.*?\n---\n', '', content, count=1, flags=re.S)
        if len(body.encode('utf-8')) > 24000:
            errors.append(f'{skill.parent.name}: move long instructions into references/ (24000-byte limit)')

    # 4. Validate snapshot consistency
    plugin_snapshot = PLUGIN_DIR / 'scripts' / 'snapshot.json'
    if not plugin_snapshot.is_file():
        errors.append('Missing scripts/snapshot.json in plugin')
    elif SERVER_SNAPSHOT.is_file() and plugin_snapshot.read_bytes() != SERVER_SNAPSHOT.read_bytes():
        errors.append('scripts/snapshot.json is out of sync with repo scripts/mcp/snapshot.json')

    # 5. Validate 5-spec JSON manifests & single `ses` MCP server per host
    root_manifest = read_json(PLUGIN_DIR / 'plugin.json')
    extra_keys = set(root_manifest) - AGENT_PLUGIN_ALLOWED_FIELDS
    if extra_keys:
        errors.append(f'Open Agent Plugins plugin.json has unknown top-level fields: {sorted(extra_keys)}')
    if root_manifest.get('$schema') != 'https://agent-plugins.org/schemas/1.1.0/plugin.schema.json':
        errors.append('plugin.json $schema must be v1.1.0')

    root_mcp = read_json(PLUGIN_DIR / 'mcp.json')
    mcp_extra = set(root_mcp) - AGENT_PLUGIN_MCP_ALLOWED_FIELDS
    if mcp_extra:
        errors.append(f'Open Agent Plugins mcp.json has unknown top-level fields: {sorted(mcp_extra)}')
    if root_mcp.get('$schema') != 'https://agent-plugins.org/schemas/1.1.0/mcp.schema.json':
        errors.append('mcp.json $schema must be v1.1.0')
    if list(root_mcp.get('mcpServers', {}).keys()) != ['ses']:
        errors.append('mcp.json must register exactly one MCP server named "ses"')

    host_mcp_files = [
        'mcp.json',
        'mcp_config.json',
        '.codex-plugin/mcp.json',
        '.claude-plugin/mcp.json',
        '.codebuddy-plugin/mcp.json',
        '.mcp.json',
    ]
    for rel in host_mcp_files:
        fp = PLUGIN_DIR / rel
        if not fp.is_file():
            errors.append(f'Missing host MCP file: {rel}')
            continue
        data = read_json(fp)
        servers = list(data.get('mcpServers', {}).keys())
        if servers != ['ses']:
            errors.append(f'{rel} must register exactly one MCP server named "ses", got {servers}')

    workbuddy = PLUGIN_DIR / '.mcp.json'
    codebuddy = PLUGIN_DIR / '.codebuddy-plugin/mcp.json'
    if workbuddy.is_file() and codebuddy.is_file() and read_json(workbuddy) != read_json(codebuddy):
        errors.append('WorkBuddy .mcp.json must match .codebuddy-plugin/mcp.json')

    for rel in ('.codex-plugin/plugin.json', '.claude-plugin/plugin.json', '.codebuddy-plugin/plugin.json'):
        fp = PLUGIN_DIR / rel
        if not fp.is_file():
            errors.append(f'Missing host manifest: {rel}')
            continue
        data = read_json(fp)
        if data.get('name') != root_manifest.get('name') or data.get('version') != root_manifest.get('version'):
            errors.append(f'{rel} name/version does not match root plugin.json')

    # 6. Validate bin scripts permissions & CRLF
    for posix_bin in ('bin/ses-plugin-mcp', 'bin/ses-batch'):
        fp = PLUGIN_DIR / posix_bin
        if not fp.is_file():
            errors.append(f'Missing POSIX entrypoint: {posix_bin}')
        elif sys.platform != 'win32' and not (fp.stat().st_mode & stat.S_IXUSR):
            errors.append(f'POSIX entrypoint not executable: {posix_bin}')

    for cmd_bin in ('bin/ses-plugin-mcp.cmd', 'bin/ses-batch.cmd'):
        fp = PLUGIN_DIR / cmd_bin
        if not fp.is_file():
            errors.append(f'Missing Windows entrypoint: {cmd_bin}')
        else:
            raw = fp.read_bytes()
            if b'\n' in raw.replace(b'\r\n', b''):
                errors.append(f'Windows entrypoint must use strict CRLF: {cmd_bin}')

    # 7. Validate authoring reference sync
    if check_sync:
        res = subprocess.run(
            ['node', str(ROOT / 'scripts/plugin/sync-authoring-refs.mjs'), '--check'],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            errors.append(f'Authoring reference sync drift:\n{res.stderr.strip()}')

    return errors


def build_antigravity_manifest(base_manifest: dict) -> dict:
    agy_ext = base_manifest.get('extensions', {}).get('dev.antigravity', {})
    manifest = {
        k: base_manifest[k]
        for k in ('name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository')
        if k in base_manifest
    }
    if 'logo' in agy_ext:
        manifest['logo'] = agy_ext['logo']
    if 'suggestedPrompts' in agy_ext:
        manifest['suggestedPrompts'] = agy_ext['suggestedPrompts']
    extra = set(manifest) - ANTIGRAVITY_ALLOWED_FIELDS
    if extra:
        raise ValueError(f'Unexpected Antigravity manifest fields: {sorted(extra)}')
    return manifest


def should_include_for_target(rel_posix: str, target: str) -> bool:
    if rel_posix == '.mcp.json':
        return target in ('workbuddy', 'universal')
    if rel_posix == 'AGENTS.md':
        return target != 'antigravity'
    if rel_posix == 'rules/AGENTS.md':
        return True
    if target == 'universal':
        return True
    if target == 'codex':
        return not rel_posix.startswith(('.claude-plugin/', '.codebuddy-plugin/', 'rules/')) and rel_posix not in ('plugin.json', 'mcp.json', 'mcp_config.json', 'CLAUDE.md')
    if target == 'claude-code':
        return not rel_posix.startswith(('.codex-plugin/', '.codebuddy-plugin/', 'rules/')) and rel_posix not in ('plugin.json', 'mcp.json', 'mcp_config.json')
    if target == 'workbuddy':
        return not rel_posix.startswith(('.codex-plugin/', '.claude-plugin/', 'rules/')) and rel_posix not in ('plugin.json', 'mcp.json', 'mcp_config.json', 'CLAUDE.md')
    if target == 'antigravity':
        return not rel_posix.startswith(('.codex-plugin/', '.claude-plugin/', '.codebuddy-plugin/')) and rel_posix not in ('mcp.json', 'CLAUDE.md')
    if target == 'agent-plugin':
        return not rel_posix.startswith(('.codex-plugin/', '.claude-plugin/', '.codebuddy-plugin/', 'rules/')) and rel_posix not in ('mcp_config.json', 'CLAUDE.md')
    raise ValueError(f'Unknown target: {target}')


def check_codex_marketplace(sync: bool = False) -> list[str]:
    """GitHub installs copy the plugin directory alone, without a build step."""
    entry = next((p for p in read_json(CODEX_MARKETPLACE)['plugins'] if p['name'] == PLUGIN_DIR.name), None)
    if not entry or entry['source'] != {'source': 'local', 'path': './' + CODEX_DIR.relative_to(ROOT).as_posix()}:
        return ['Codex marketplace must point to the standalone Codex directory']

    expected = {rel: src for rel, src in iter_plugin_files() if should_include_for_target(rel.as_posix(), 'codex')}
    actual = set()
    for dst in [CODEX_DIR, *CODEX_DIR.rglob('*')]:
        if dst.is_symlink():
            return [f'Symlink in Codex directory: {dst}']
        if dst.is_file():
            actual.add(dst.relative_to(CODEX_DIR))

    # Never delete unexpected files (e.g. local notes) when refreshing the mirror.
    errors = [f'Unexpected Codex file, remove manually: {rel}' for rel in sorted(actual - expected.keys())]
    for rel, src in expected.items():
        dst = CODEX_DIR / rel
        if rel in actual and dst.read_bytes() == src.read_bytes() and (
            sys.platform == 'win32' or not ((src.stat().st_mode ^ dst.stat().st_mode) & stat.S_IXUSR)
        ):
            continue
        if sync:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(src, dst)
        else:
            errors.append(f'Codex copy missing or stale: {rel}. Run pnpm plugin:sync-codex')
    return errors


def build_zip(target: str, output_dir: Path, version: str) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    archive_path = output_dir / f'ses-standard-expert-{version}-{target}.zip'
    base_manifest = read_json(PLUGIN_DIR / 'plugin.json')
    archive_root = 'ses-standard-expert'

    with zipfile.ZipFile(archive_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel, path in iter_plugin_files():
            rel_posix = rel.as_posix()
            if path.is_symlink():
                raise ValueError(f'Symlink cannot be packaged: {rel_posix}')
            if not should_include_for_target(rel_posix, target):
                continue
            if target == 'antigravity' and rel_posix == 'plugin.json':
                data = (json.dumps(build_antigravity_manifest(base_manifest), ensure_ascii=False, indent=2) + '\n').encode('utf-8')
            else:
                data = path.read_bytes()
            is_exec = rel.parent.name == 'bin' and not rel.name.endswith('.cmd')
            is_exec = is_exec or (rel.suffix in ('.cjs', '.sh') and rel.parent.name == 'scripts' and (path.stat().st_mode & stat.S_IXUSR))
            info = zipfile.ZipInfo(f'{archive_root}/{rel_posix}')
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | (0o755 if is_exec else 0o644)) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            zf.writestr(info, data)

        # Include single-host marketplace descriptor pointing at `./` inside standalone package
        if target == 'codex':
            mp = read_json(CODEX_MARKETPLACE)
            mp['plugins'] = [p for p in mp['plugins'] if p['name'] == archive_root]
            mp['plugins'][0]['source']['path'] = './'
            zf.writestr(f'{archive_root}/.agents/plugins/marketplace.json', json.dumps(mp, ensure_ascii=False, indent=2) + '\n')
        elif target == 'claude-code':
            mp = {
                'name': 'ses-plugin-marketplace',
                'owner': {'name': 'funtasy2333'},
                'plugins': [{
                    'name': 'ses-standard-expert',
                    'source': './',
                    'version': version,
                    'description': base_manifest['description'],
                }],
            }
            zf.writestr(f'{archive_root}/.claude-plugin/marketplace.json', json.dumps(mp, ensure_ascii=False, indent=2) + '\n')
        elif target == 'workbuddy':
            mp = {
                'name': 'ses-plugin-marketplace',
                'version': version,
                'owner': {'name': 'funtasy2333'},
                'plugins': [{
                    'name': 'ses-standard-expert',
                    'source': './',
                    'version': version,
                }],
            }
            zf.writestr(f'{archive_root}/.codebuddy-plugin/marketplace.json', json.dumps(mp, ensure_ascii=False, indent=2) + '\n')

    return archive_path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'release' / 'plugin')
    parser.add_argument('--target', choices=TARGETS, help='Build only one host package (default: all 6)')
    parser.add_argument('--check-only', action='store_true', help='Run validation checks without building archives')
    parser.add_argument('--sync-codex', action='store_true', help='Update the checked-in Codex marketplace copy')
    parser.add_argument('--skip-sync-check', action='store_true')
    args = parser.parse_args()

    errors = validate_plugin(check_sync=not args.skip_sync_check)
    if not errors:
        errors.extend(check_codex_marketplace(sync=args.sync_codex))
    if errors:
        print('Plugin validation FAILED:', file=sys.stderr)
        for err in errors:
            print(f'  - {err}', file=sys.stderr)
        sys.exit(1)

    version = read_json(PLUGIN_DIR / 'plugin.json')['version']
    print(f'OK: plugin v{version} passed all validation checks.')
    if args.check_only:
        return

    targets = (args.target,) if args.target else TARGETS
    for target in targets:
        out = build_zip(target, args.output, version)
        print(f'Built {out} ({out.stat().st_size:,} bytes)')


if __name__ == '__main__':
    main()
