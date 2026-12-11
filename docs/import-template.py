"""Run in CreatorWeave Act mode with run_python, never on the developer machine.
Fill archive_path from the actual read_path and download_plan from the tool result.
Only source import: no dependency installation, compilation, or deployment.
Preserve entry names literally after removing exactly one top-level directory.
"""
from pathlib import Path, PurePosixPath
import hashlib
import json
import stat
import zipfile

archive_path = Path('/mnt_assets/app-release/REPLACE_WITH_ACTUAL_DOWNLOADED_PATH.zip')
destination = Path('/mnt/REPLACE_WITH_AUTHORIZED_ROOT/REPLACE_WITH_NEW_PROJECT_DIRECTORY')
download_plan = {
    'projectId': 'REPLACE_WITH_PROJECT_ID',
    'sourceVersion': 'REPLACE_WITH_SOURCE_VERSION',
    'snapshotHash': 'REPLACE_WITH_SNAPSHOT_HASH',
    'files': [],  # Copy the complete files list from app_release_download_source.
}
context_path = destination.with_name(destination.name + '.app-release.json')
if destination.exists() or destination.is_symlink():
    raise ValueError('Use a new, non-existent directory; do not merge a partial extraction')
if context_path.exists():
    raise ValueError('Existing workspace context: compare application/version and use a new directory')
manifest = download_plan['files']
if not manifest or len(manifest) > 256:
    raise ValueError('Copy the complete source manifest (1–256 files)')
canonical = [dict(path=item['path'], size=item['size'], mode=item['mode'], blobSha=item['blobSha'])
             for item in sorted(manifest, key=lambda item: item['path'].encode('utf-16-be'))]
if hashlib.sha256(json.dumps(canonical, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest() != download_plan['snapshotHash']:
    raise ValueError('Source manifest hash mismatch')
expected = {item['path']: item for item in canonical}
if len(expected) != len(manifest):
    raise ValueError('Duplicate manifest paths')
for name in expected:
    if any('/'.join(name.split('/')[:i]) in expected for i in range(1, len(name.split('/')))):
        raise ValueError('Manifest contains a file/directory collision')

with zipfile.ZipFile(archive_path) as archive:
    entries = archive.infolist()
    if len(entries) > 500 or sum(entry.file_size for entry in entries) > 5 * 1024 * 1024:
        raise ValueError('Source archive exceeds the 256-file / 5 MiB source limit')
    roots = {PurePosixPath(entry.filename).parts[0] for entry in entries if entry.filename}
    if len(roots) != 1:
        raise ValueError('Expected exactly one archive top-level directory')
    planned = []
    seen = set()
    entry_names = set()
    for entry in entries:
        if any(ord(character) < 32 or ord(character) == 127 for character in entry.orig_filename):
            raise ValueError('Control characters in archive paths are not supported')
        if '\\' in entry.filename or PurePosixPath(entry.filename).is_absolute():
            raise ValueError('Invalid archive path')
        # %5Frelease is physical App Router syntax; never unquote filenames.
        raw_parts = entry.filename.rstrip('/').split('/')
        if any(part in ('.', '..', '') for part in raw_parts):
            raise ValueError('Unsafe archive path')
        clean_name = '/'.join(raw_parts)
        if clean_name in entry_names:
            raise ValueError('Duplicate archive entry')
        entry_names.add(clean_name)
        kind = stat.S_IFMT(entry.external_attr >> 16)
        if kind not in (0, stat.S_IFDIR if entry.is_dir() else stat.S_IFREG):
            raise ValueError('Symlink or special-file entries are not supported')
        parts = raw_parts[1:]
        if not parts or entry.is_dir():
            continue
        if any(part in ('.git', 'node_modules', '.next', '.cloudflare', '.wrangler', 'dist', 'build', 'coverage')
               or part.startswith(('.env', '.dev.vars')) or part in ('.npmrc', '.netrc') for part in parts):
            raise ValueError('Unexpected private or generated entry')
        relative = '/'.join(parts)
        if relative in seen or relative not in expected:
            raise ValueError('Duplicate or unexpected archive file')
        seen.add(relative)
        item = expected[relative]
        if item['mode'] not in ('100644', '100755'):
            raise ValueError('Unsupported source file mode')
        target = destination.joinpath(*parts)
        if any(parent.is_symlink() for parent in (target, *target.parents)):
            raise ValueError('Destination must not traverse a symlink')
        if target.exists():
            raise ValueError('Refusing to overwrite existing workspace files; use a new directory')
        content = archive.read(entry)  # zipfile also checks CRC.
        blob_id = hashlib.sha1(b'blob ' + str(len(content)).encode() + b'\0' + content).hexdigest()
        if len(content) != item['size'] or blob_id != item['blobSha']:
            raise ValueError('Archive content does not match the source manifest')
        planned.append((target, content, item['mode']))
    if seen != set(expected):
        raise ValueError('Source archive is incomplete')
    # Validate every file before creating any output.
    for target, content, mode in planned:
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('xb') as output:
            output.write(content)
        target.chmod(int(mode, 8) & 0o777)
with context_path.open('x', encoding='utf-8') as output:
    json.dump({
        'projectId': download_plan['projectId'], 'sourceVersion': download_plan['sourceVersion'],
        'snapshotHash': download_plan['snapshotHash'], 'files': canonical,
    }, output, ensure_ascii=False, indent=2)
print(f'Imported {len(planned)} source files; workspace context saved beside the project')
