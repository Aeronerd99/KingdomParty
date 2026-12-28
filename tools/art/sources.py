"""Fetches the open art this project is made from, at fixed versions."""
import subprocess
from pathlib import Path

CHARACTERS = (
    'https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator',
    '505d947928f051c420a5e7edd495e7649c21855c',
)
SCENERY = ('https://github.com/ElizaWy/LPC', 'f07f7f5892e67c932c68f70bb04472f2c64e46bc')


def git(folder: Path, *args: str, text: str | None = None) -> str:
    done = subprocess.run(
        ['git', '-C', str(folder), *args], input=text, capture_output=True, text=True, check=True
    )
    return done.stdout


def fetch(folder: Path, source: tuple[str, str], wanted: list[str]) -> Path:
    """Downloads only the files that match these patterns; the libraries are very large."""
    url, commit = source
    if not (folder / '.git').exists():
        folder.mkdir(parents=True, exist_ok=True)
        git(folder, 'init', '-q')
        git(folder, 'remote', 'add', 'origin', url)
        git(folder, 'config', 'core.longpaths', 'true')
        git(folder, 'config', 'core.autocrlf', 'false')
        git(folder, 'fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
    git(folder, 'sparse-checkout', 'set', '--no-cone', '--stdin', text='\n'.join(wanted) + '\n')
    git(folder, 'checkout', '-q', '--detach', commit)
    return folder
