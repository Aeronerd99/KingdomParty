"""
Rebuilds packages/ui/assets/sounds from open music and sound effects. See README.md here.

    python tools/art/sounds.py <folder for downloads>
"""
import hashlib
import io
import json
import sys
import urllib.request
import zipfile
from pathlib import Path
from typing import NamedTuple

import numpy as np
import soundfile

SOUNDS = Path(__file__).parents[2] / 'packages/ui/assets/sounds'
SITE = 'https://opengameart.org'
LICENSES = {
    'CC0': 'CC0',
    'CC-BY 3.0': 'CC-BY 3.0, https://creativecommons.org/licenses/by/3.0/',
}


class Piece(NamedTuple):
    title: str
    author: str
    license: str
    page: str
    file: str
    sha256: str


MUSIC = {
    'market-day': Piece(
        'Medieval: Market Day', 'RandomMind', 'CC0', 'medieval-market-day',
        'Loop_Market_Day.wav',
        '6962bd27f75ebfdf773e3d541e7f21faa6de8974432ced2cd49c2594f7504f36',
    ),
    'bards-tale': Piece(
        'Medieval: The Bard’s Tale', 'RandomMind', 'CC0', 'medieval-the-bards-tale',
        'Loop_The_Bards_Tale.wav',
        '6d0852a758dc41a763cd33b0693fa878e36d7f1d0149f7674bc82241a7a90de1',
    ),
    'kings-feast': Piece(
        'Medieval: King’s Feast', 'RandomMind', 'CC0', 'medieval-kings-feast',
        'Loop_Kings_Feast_0.wav',
        '2a37227a3d454b92168a3a633b8af8dd07af135bffb9094a05d4df1fb203a8e5',
    ),
    'rejoicing': Piece(
        'Medieval: Rejoicing', 'RandomMind', 'CC0', 'medieval-rejoicing',
        'Loop_Rejoicing.wav',
        '15bc2e9dc3c9a1b6a3c7348342a77866262ad8096e76db47ee31c518a5978136',
    ),
    'old-tower-inn': Piece(
        'Medieval: The Old Tower Inn', 'RandomMind', 'CC0', 'medieval-the-old-tower-inn',
        'Loop_The_Old_Tower_Inn.wav',
        'e18b497fb0edde74a745c4b5a0b90b3fc346c44555f33e3a1485411bbcc171bc',
    ),
    'minstrel-dance': Piece(
        'Medieval: Minstrel Dance', 'RandomMind', 'CC0', 'medieval-minstrel-dance',
        'Loop_Minstrel_Dance_0.wav',
        '0b6d0447f4cd8c5023fee0f24b77b0d5a5ff53f9f9da13f0905783d82c84ccee',
    ),
    'lonely-witch': Piece(
        'Loop: Lonely Witch', 'HorrorPen', 'CC-BY 3.0', 'loop-lonely-witch',
        'Lonely%20Witch_0.ogg',
        'ca41598366a65b531ca476c75e66c83c53049392f8dc92b1f04ebf4523bb16c7',
    ),
    'spooky-enchantment': Piece(
        'Spooky Enchantment', 'Eric Matyas, www.soundimage.org', 'CC-BY 3.0', 'spooky-enchantment-looping',
        'spooky_enchantment.ogg',
        '4fac0f0e66a40a088d7a83fa378b65d013a4f41da9dc84b1243fac91d21fc6ef',
    ),
}
VICTORY = Piece(
    'Medieval: Victory Theme', 'RandomMind', 'CC0', 'medieval-victory-theme',
    'victory.mp3',
    '2d9efe57361c016ee8c86853abb8a5f58ba30d59dbae222537165c000eb080c4',
)
RPG = Piece(
    '50 RPG sound effects', 'Kenney', 'CC0', '50-rpg-sound-effects',
    'RPGsounds_Kenney.zip',
    '3ae398ad63e293f9c450bda22d5d81c3af69c74df66fc1400f33c012c0bbc231',
)
INTERFACE = Piece(
    'Interface Sounds', 'Kenney', 'CC0', 'interface-sounds',
    'kenney_interfaceSounds.zip',
    'f2193d072726d6758a5f7871b2dcc54dcce0d5c35c6f0a62f92549b327c81232',
)
JINGLES = Piece(
    '85 Short music jingles', 'Kenney', 'CC0', '85-short-music-jingles',
    'jingleSounds_Kenney.zip',
    'be324b6cf26e35c95c2a344569a2470512819d0246cc81328bef3499de3682e5',
)

# From a pack: which pack, and the file in it.
EFFECTS = {
    'travel': (RPG, 'doorOpen_2'),
    'phase': (RPG, 'bookFlip1'),
    'reveal': (JINGLES, 'jingles_PIZZA10'),
    'defeat': (JINGLES, 'jingles_PIZZA01'),
    'tick': (INTERFACE, 'tick_002'),
    'join': (JINGLES, 'jingles_PIZZA04'),
    'success': (INTERFACE, 'confirmation_001'),
    'mistake': (RPG, 'metalPot1'),
}
VICTORY_SECONDS = 9
# How much of its own end and start surrounds each loop, so that the player may jump anywhere
# in there. MP3 adds a little silence at both ends, and how much depends on the browser.
MARGIN_SECONDS = 0.25


def fetch(folder: Path, piece: Piece) -> bytes:
    file = folder / piece.file.replace('%20', ' ')
    if not file.exists():
        folder.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(f'{SITE}/sites/default/files/{piece.file}') as reply:
            file.write_bytes(reply.read())
    data = file.read_bytes()
    if hashlib.sha256(data).hexdigest() != piece.sha256:
        sys.exit(f'{file} is not the file this was made with. Delete it to download it again.')
    return data


def read(data: bytes):
    return soundfile.read(io.BytesIO(data), always_2d=True)


def write(name: str, samples, rate: int, quality: float) -> None:
    soundfile.write(
        SOUNDS / f'{name}.mp3', samples, rate, format='MP3', subtype='MPEG_LAYER_III',
        bitrate_mode='VARIABLE', compression_level=quality,
    )


def leveled(samples, loudness: float):
    """As loud as the others, without clipping."""
    gain = loudness / np.sqrt((samples**2).mean())
    return samples * min(gain, 0.9 / np.abs(samples).max())


def make_music(folder: Path) -> None:
    loops = {}
    for name, piece in MUSIC.items():
        samples, rate = read(fetch(folder, piece))
        # Too short to notice, but without it some click where they start over.
        soft = np.linspace(0, 1, int(0.004 * rate))[:, None]
        samples[:len(soft)] *= soft
        samples[-len(soft):] *= soft[::-1]
        margin = int(MARGIN_SECONDS * rate)
        around = np.concatenate([samples[-margin:], samples, samples[:margin]])
        write(name, leveled(around, 0.12), rate, 0.6)
        loops[name] = round(len(samples) / rate, 5)
    text = json.dumps({'margin': MARGIN_SECONDS, 'loops': loops}, indent=2)
    (SOUNDS / 'music.json').write_text(text + '\n', encoding='utf-8', newline='\n')


def make_effects(folder: Path) -> None:
    for name, (pack, wanted) in EFFECTS.items():
        with zipfile.ZipFile(io.BytesIO(fetch(folder, pack))) as files:
            inside = next(each for each in files.namelist() if Path(each).stem == wanted)
            samples, rate = read(files.read(inside))
        write(name, leveled(samples, 0.15), rate, 0.4)
    samples, rate = read(fetch(folder, VICTORY))
    samples = samples[:VICTORY_SECONDS * rate]
    fade = 2 * rate
    samples[-fade:] *= np.linspace(1, 0, fade)[:, None]
    write('celebrate', leveled(samples, 0.15), rate, 0.6)


def credit(names: list[str], piece: Piece) -> str:
    files = ', '.join(f'`{name}.mp3`' for name in names)
    return (f'- {files}: “{piece.title}” by {piece.author}. {LICENSES[piece.license]}\n'
            f'  - {SITE}/content/{piece.page}\n')


def credits() -> str:
    packs = {pack: [name for name, (each, _) in EFFECTS.items() if each == pack]
             for pack in (RPG, INTERFACE, JINGLES)}
    return ''.join([
        '# Sound credits\n\nGenerated by `tools/art/sounds.py`. Shortened, made equally loud and '
        'converted.\n\n## Music\n\n',
        *(credit([name], piece) for name, piece in MUSIC.items()),
        '\n## Sounds\n\n',
        credit(['celebrate'], VICTORY),
        *(credit(names, pack) for pack, names in packs.items()),
    ])


def main(downloads: Path) -> None:
    SOUNDS.mkdir(parents=True, exist_ok=True)
    make_music(downloads / 'sounds')
    make_effects(downloads / 'sounds')
    (SOUNDS / 'CREDITS.md').write_text(credits(), encoding='utf-8', newline='\n')


main(Path(sys.argv[1]).resolve())
