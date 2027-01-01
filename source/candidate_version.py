"""Developer-only candidate version checks shared by the builders and verifier."""
import argparse
import json
import re
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FIELDS = (
    ('PocketDesktop.cs', rb'AssemblyInformationalVersion\("([^"\r\n]+)"\)'),
    ('PocketDesktop.cs', rb'AssemblyFileVersion\("([^"\r\n]+)"\)'),
    ('server.cjs', rb"build:'([^'\r\n]+)'"),
)


def _fields(root):
    found = []
    for name, pattern in FIELDS:
        data = (root / name).read_bytes()
        matches = list(re.finditer(pattern, data))
        if len(matches) != 1:
            raise ValueError(f'{name}: expected one build version field')
        found.append(matches[0].group(1).decode('ascii'))
    return found


def current_version(root=ROOT, candidate=None):
    base = json.loads((root / 'package.json').read_text(encoding='utf-8'))['version']
    locked = json.loads((root / 'package-lock.json').read_text(encoding='utf-8'))['packages']['']['version']
    version, file_version, server_version = _fields(root)
    if version == base:
        if base != locked or server_version != base or file_version != base + '.0' or candidate is not None:
            raise ValueError('Stable versions disagree or candidate requested')
        return version
    match = re.fullmatch(re.escape(base) + r'-rc\.([1-9][0-9]*)', version)
    if base != locked or not match or version != server_version or file_version != base + '.' + match[1] or int(match[1]) > 65534:
        raise ValueError('Candidate versions disagree (package, desktop, server or file version)')
    if candidate is not None and candidate != 'rc.' + match[1]:
        raise ValueError(f'Requested {candidate}, source is {version}')
    return version


def package_dir(version, root=ROOT):
    """Opt-in absolute package staging root; old repo-relative default stays intact."""
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[1-9][0-9]*)?', version):
        raise ValueError("Invalid candidate package directory version")
    configured = os.environ.get("POCKET_PACKAGE_ROOT")
    if configured:
        base = Path(configured)
        if not base.is_absolute():
            raise ValueError("POCKET_PACKAGE_ROOT must be an absolute directory")
    else:
        base = Path(root) / "output" / "packages"
    return base / version


def advance(root=ROOT):
    old = current_version(root)
    if '-rc.' not in old:
        raise ValueError('Stable version: start a new candidate series explicitly')
    base, counter = old.rsplit('-rc.', 1)
    if int(counter) >= 65534:
        raise ValueError('Candidate counter exceeds Windows file version range')
    new = f'{base}-rc.{int(counter)+1}'
    changes = {}
    for (name, pattern), replacement in zip(FIELDS, (new, base + '.' + str(int(counter)+1), new)):
        data = changes[name] if name in changes else (root / name).read_bytes()
        match = re.search(pattern, data)
        changes[name] = data[:match.start(1)] + replacement.encode('ascii') + data[match.end(1):]
    for name, data in changes.items():
        (root / name).write_bytes(data)
    return current_version(root)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--next', action='store_true', help='advance the source candidate by one')
    args = parser.parse_args()
    print(advance() if args.next else current_version())
