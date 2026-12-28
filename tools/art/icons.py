"""Fetches one simple picture for each game, from game-icons.net."""
import re
from pathlib import Path

from sources import fetch

ICONS = ('https://github.com/game-icons/icons', '82d948812bfe3f269ef8f731dcdb07b08160edc4')
COLOR = '#f4d68d'

# Where each picture goes, and which it is: its artist and its name.
WANTED = {
    'games/werewolf': 'lorc/werewolf',
    'games/potion-panic': 'lorc/cauldron',
    'games/royal-scribbles': 'delapouite/pencil-brush',
    'games/tall-tales': 'delapouite/liar',
    'games/court-of-wits': 'delapouite/jester-hat',
    'games/uninvited-guests': 'lorc/domino-mask',
    'games/kings-ransom': 'lorc/locked-chest',
    'games/reference': 'delapouite/dice-six-faces-one',
    'packages/ui': 'lorc/queen-crown',
}


def all_icons(folder: Path) -> dict[str, str]:
    """The pictures in our color, without their black background."""
    library = fetch(folder, ICONS, [f'/{icon}.svg' for icon in WANTED.values()] + ['/license.txt'])
    pictures = {}
    for place, icon in WANTED.items():
        source = (library / f'{icon}.svg').read_text(encoding='utf-8')
        shapes = re.sub(r'<path d="M0 0h512v512H0z"[^>]*/>', '', source)
        pictures[place] = re.sub(r'fill="#[0-9a-f]+"', f'fill="{COLOR}"', shapes, flags=re.I)
        if pictures[place].count(COLOR) == 0:
            raise SystemExit(f'{icon} was not recolored')
    return pictures


def icon_credits(place: str, file: str) -> str:
    artist, name = WANTED[place].split('/')
    return (
        f'- `{file}`: “{name}” by {artist.capitalize()}, recolored. CC BY 3.0, '
        f'https://creativecommons.org/licenses/by/3.0/\n'
        f'  - https://game-icons.net/1x1/{artist}/{name}.html\n'
    )
