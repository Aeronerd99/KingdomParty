"""Dresses the player characters from layers of the LPC character library."""
import json
from pathlib import Path

from PIL import Image

from sources import CHARACTERS, fetch

SIZE = 64
# Rows of every sheet in the library, except "hurt", which has only one.
FACING_US, FACING_RIGHT = 2, 3

# Each frame of a finished sheet: the animation, its frame, and the face to wear.
FRAMES = [
    ('idle', 0, None),
    ('idle', 1, None),
    ('spellcast', 4, 'face_happy'),
    ('spellcast', 5, 'face_happy'),
    ('sit', 2, 'face_sad'),
    ('slash', 4, 'face_angry'),
    ('hurt', 5, None),
]
# Idle, idle, cheer, cheer, sad, act, out: packages/ui/src/components.css counts on this order.
# Walking has a sheet of its own: eight steps towards us, and below them eight to the right.
STEPS = [('walk', step, None) for step in range(1, 9)]

M, F = 'male', 'female'
# Body, skin, and what they wear: the name of the piece in the library, and its color.
# A piece that is a head takes the place of the human one, and of its changing faces.
CAST: dict[str, tuple[str, str, list[tuple[str, str]]]] = {
    'knight': (M, 'light', [
        ('legs_armour', 'steel'), ('feet_armour', 'steel'),
        ('torso_armour_plate', 'steel'), ('arms_armour', 'steel'),
        ('shoulders_pauldrons', 'red'), ('hat_helmet_armet', 'steel'),
        ('hat_accessory_plumage', 'red'),
    ]),
    'mage': (M, 'light', [
        ('legs_skirts_plain', 'blue'), ('feet_shoes_revised', 'brown'),
        ('torso_clothes_longsleeve2', 'blue'), ('cape_solid', 'navy'),
        ('beards_winter', 'white'), ('hat_magic_celestial', 'blue'),
        ('hat_magic_celestial_trim', 'yellow'),
    ]),
    'bard': (F, 'bronze', [
        ('legs_hose', 'forest'), ('feet_boots_fold', 'brown'),
        ('torso_clothes_longsleeve2', 'forest'), ('neck_jabot', 'white'),
        ('hair_long_messy', 'chestnut'), ('hat_cap_cavalier', 'green'),
        ('hat_cap_cavalier_feather', 'yellow'),
    ]),
    'rogue': (F, 'olive', [
        ('legs_pants', 'charcoal'), ('feet_boots_basic', 'black'),
        ('torso_clothes_longsleeve2', 'charcoal'), ('torso_armour_leather', 'leather'),
        ('cape_solid', 'maroon'), ('hat_hood_cloth', 'maroon'),
    ]),
    'blacksmith': (M, 'brown', [
        ('legs_pants', 'charcoal'), ('feet_boots_basic', 'black'),
        ('torso_clothes_shortsleeve', 'tan'), ('torso_aprons_overalls', 'charcoal'), ('arms_gloves', 'brown'),
        ('beards_medium', 'black'), ('hair_balding', 'black'),
    ]),
    'jester': (M, 'light', [
        ('legs_pantaloons', 'purple'), ('feet_shoes_revised', 'yellow'),
        ('torso_clothes_longsleeve2', 'yellow'), ('torso_aprons_suspenders', 'purple'),
        ('neck_jabot', 'white'), ('hat_holiday_christmas', 'purple'),
        ('hat_holiday_elf', 'yellow'),
    ]),
    'squire': (M, 'amber', [
        ('legs_hose', 'brown'), ('feet_boots_basic', 'leather'),
        ('torso_clothes_longsleeve2', 'tan'), ('torso_chainmail', 'steel'),
        ('hair_page', 'blonde'),
    ]),
    'monk': (M, 'light', [
        ('legs_skirts_plain', 'brown'), ('feet_sandals', 'leather'),
        ('torso_clothes_longsleeve2', 'brown'), ('shoulders_mantal', 'brown'),
        ('neck_amulet_cross', 'gold_red'), ('hair_balding', 'gray'),
    ]),
    'orc': (M, 'green', [
        ('heads_orc_male', 'green'), ('legs_pants', 'brown'), ('feet_boots_basic', 'black'),
        ('torso_armour_leather', 'leather'), ('shoulders_pauldrons', 'iron'),
        ('arms_bracers', 'iron'), ('hair_topknot_long', 'black'),
    ]),
    'elf': (F, 'light', [
        ('head_ears_long', 'light'), ('legs_hose', 'walnut'), ('feet_boots_fold', 'brown'),
        ('torso_clothes_longsleeve2', 'green'), ('torso_armour_leather', 'leather'),
        ('cape_solid', 'forest'), ('hair_long_straight', 'platinum'),
    ]),
    'assassin': (M, 'light', [
        ('legs_pants', 'white'), ('feet_boots_basic', 'brown'),
        ('torso_clothes_longsleeve2', 'white'), ('belt_obi', 'red'), ('arms_bracers', 'iron'),
        ('cape_solid', 'white'), ('facial_mask_plain', 'charcoal'), ('hat_hood_cloth', 'white'),
    ]),
    'dwarf': (M, 'light', [
        ('legs_pants', 'brown'), ('feet_boots_basic', 'black'),
        ('torso_clothes_longsleeve2', 'blue'), ('torso_chainmail', 'steel'),
        ('beards_winter', 'ginger'), ('hat_helmet_barbarian', 'brass'),
        ('hat_accessory_horns_upward', 'ceramic'),
    ]),
    'goblin': (M, 'bright_green', [
        ('heads_goblin', 'bright_green'), ('legs_shorts', 'brown'),
        ('torso_clothes_sleeveless2_vneck', 'leather'), ('facial_earring_left', 'gold'),
    ]),
    'vampire': (M, 'lavender', [
        ('heads_vampire', 'lavender'), ('legs_pants', 'black'), ('feet_shoes_basic', 'black'),
        ('torso_clothes_longsleeve2_buttoned', 'black'), ('neck_jabot', 'red'),
        ('cape_solid', 'red'), ('hair_long_center_part', 'raven'),
    ]),
    'alchemist': (F, 'black', [
        ('legs_skirts_plain', 'purple'), ('feet_boots_basic', 'brown'),
        ('torso_clothes_longsleeve2', 'purple'), ('torso_aprons_overalls', 'leather'),
        ('arms_gloves', 'teal'), ('hair_curly_short', 'white'), ('facial_glasses', 'brass'),
    ]),
}
# Not a player: shown when Werewolf reveals one.
EXTRAS = {
    'werewolf': (M, 'fur_brown', [
        ('heads_wolf_male', 'fur_brown'), ('legs_pants', 'charcoal'), ('tail_wolf', 'fur_brown'),
    ]),
}

# The library has no short grown-ups, so these lose some rows of belly and leg.
SHORT = {'dwarf', 'goblin'}
SHORT_ROWS = {39, 42, 45, 48, 50, 52, 54, 56}

# Share-alike art: a changed copy must keep the same license. Kept out of the players' sheets.
SHARE_ALIKE = {'heads_wolf_male', 'hat_formal_crown'}

# For whoever leads the party. It looks the same in every pose that faces us, so once is enough.
CROWN, CROWN_COLOR = 'hat_formal_crown', 'crown_gold'


class Library:
    """The LPC character library: which pieces there are, and what they look like."""

    def __init__(self, folder: Path):
        self.folder = folder
        base = ['/sheet_definitions/', '/palette_definitions/', '/CREDITS.csv', '/LICENSE']
        fetch(folder, CHARACTERS, base)
        self.definitions = {
            path.stem: json.loads(path.read_text(encoding='utf-8'))
            for path in (folder / 'sheet_definitions').rglob('*.json')
        }
        self.palettes: dict[str, dict[str, list[tuple[int, ...]]]] = {}
        for path in (folder / 'palette_definitions').rglob('*.json'):
            if not path.stem.startswith('meta_'):
                material, _ = path.stem.split('_')
                for color, ramp in json.loads(path.read_text(encoding='utf-8')).items():
                    known = self.palettes.setdefault(material, {})
                    # The older palettes are the ones the pieces are drawn in.
                    if color not in known or path.stem.endswith('_ulpc'):
                        known[color] = [tuple(bytes.fromhex(each[1:])) for each in ramp]
        self.base = base

    def layers(self, name: str, body: str) -> list[tuple[int, str]]:
        definition = self.definitions[name]
        found = []
        for key, layer in definition.items():
            if key.startswith('layer_') and body in layer and 'custom_animation' not in layer:
                found.append((layer['zPos'], layer[body].replace('${head}', body)))
        if not found:
            raise SystemExit(f'{name} does not fit a {body} body')
        return found

    def download(self, folders: list[str]) -> None:
        wanted = [
            f'/spritesheets/{folder}{animation}{end}'
            for folder in sorted(set(folders))
            for animation in sorted({frame[0] for frame in FRAMES + STEPS})
            for end in ('.png', '/*.png')
        ]
        fetch(self.folder, CHARACTERS, self.base + wanted)

    def image(self, name: str, folder: str, animation: str, color: str) -> Image.Image | None:
        root = self.folder / 'spritesheets' / folder
        ready = root / animation / f'{color}.png'
        if ready.exists():
            return Image.open(ready).convert('RGBA')
        plain = root / f'{animation}.png'
        if not plain.exists():
            colors = sorted(each.stem for each in (root / animation).glob('*.png'))
            if colors:
                raise SystemExit(f'{name} has no color {color}, only {colors}')
            return None
        image = Image.open(plain).convert('RGBA')
        recolors = self.definitions[name].get('recolors')
        return self.recolor(image, recolors, color, name) if recolors else image

    def recolor(self, image: Image.Image, recolors: dict, color: str, name: str) -> Image.Image:
        """Swaps the colors a piece is drawn in for another set of six."""
        rule = recolors.get('color_1', recolors)
        material = rule['material']
        usual = {'body': 'light', 'cloth': 'white', 'hair': 'orange', 'metal': 'steel'}
        start = (rule.get('base') or usual[material]).split('.')[-1]
        choices = [material, *(p.split('.')[0] for p in rule['palettes'] if '.' in p)]
        target = next((self.palettes[m][color] for m in choices if color in self.palettes[m]), None)
        if target is None:
            raise SystemExit(f'{name} has no color {color}')
        swap = dict(zip(self.palettes[material][start], target))
        pixels = image.load()
        for y in range(image.height):
            for x in range(image.width):
                *rgb, alpha = pixels[x, y]
                if alpha and tuple(rgb) in swap:
                    pixels[x, y] = (*swap[tuple(rgb)], alpha)
        return image


def is_human(who: tuple[str, str, list]) -> bool:
    return not any(name.startswith('heads_') for name, _ in who[2])


def pieces(who: tuple[str, str, list]) -> list[tuple[str, str]]:
    body, skin, clothes = who
    head = [(f'heads_human_{body}', skin)] if is_human(who) else []
    return [('body', skin), *head, *clothes]


def shorten(frame: Image.Image) -> Image.Image:
    """Takes whole rows out, because scaling would blur the pixels. The feet stay on the ground."""
    short = Image.new('RGBA', frame.size)
    kept = [y for y in range(SIZE) if y not in SHORT_ROWS]
    for to, y in enumerate(kept, start=len(SHORT_ROWS)):
        short.paste(frame.crop((0, y, SIZE, y + 1)), (0, to))
    return short


def draw(library: Library, who: tuple[str, str, list], frames=FRAMES, facing=FACING_US,
         short=False) -> Image.Image:
    body, skin, _ = who
    sheet = Image.new('RGBA', (SIZE * len(frames), SIZE))
    for column, (animation, frame, face) in enumerate(frames):
        worn = pieces(who) + ([(face, skin)] if face and is_human(who) else [])
        figure = Image.new('RGBA', (SIZE, SIZE))
        stack = sorted(
            (z, order, name, folder, color)
            for order, (name, color) in enumerate(worn)
            for z, folder in library.layers(name, body)
        )
        for _, _, name, folder, color in stack:
            image = library.image(name, folder, animation, color)
            if image is None:
                continue
            row = 0 if animation == 'hurt' else facing
            left, top = frame * SIZE, row * SIZE
            if left >= image.width:
                left = 0
            part = image.crop((left, top, left + SIZE, top + SIZE))
            figure.alpha_composite(part)
        # Lying down, a figure is as long as it was tall, but there its rows are its width.
        sheet.paste(shorten(figure) if short and animation != 'hurt' else figure, (column * SIZE, 0))
    return sheet


def draw_walk(library: Library, who: tuple[str, str, list], short=False) -> Image.Image:
    sheet = Image.new('RGBA', (SIZE * len(STEPS), SIZE * 2))
    for row, facing in enumerate((FACING_US, FACING_RIGHT)):
        sheet.paste(draw(library, who, STEPS, facing, short), (0, row * SIZE))
    return sheet


def all_characters(folder: Path) -> tuple[dict[str, Image.Image], dict[str, list[dict]]]:
    """Every sheet by name, and the credits of the players' pieces and of each extra."""
    library = Library(folder)
    used: dict[str, dict[str, set[str]]] = {}
    for name, who in (CAST | EXTRAS).items():
        group = used.setdefault('players' if name in CAST else name, {})
        faces = [(face, '') for *_, face in FRAMES if face] if is_human(who) else []
        for piece, _ in [*pieces(who), *faces]:
            group.setdefault(piece, set()).update(at for _, at in library.layers(piece, who[0]))
    [(_, crown)] = library.layers(CROWN, M)
    used['crown'] = {CROWN: {crown}}
    library.download([at for group in used.values() for each in group.values() for at in each])
    credits = {
        group: [credit for name, at in each.items() for credit in credits_for(library, name, at)]
        for group, each in used.items()
    }
    sheets = {name: draw(library, who, short=name in SHORT) for name, who in (CAST | EXTRAS).items()}
    sheets |= {f'{name}-walk': draw_walk(library, who, name in SHORT) for name, who in CAST.items()}
    picture = library.image(CROWN, crown, 'idle', CROWN_COLOR)
    front = picture.crop((0, FACING_US * SIZE, SIZE, (FACING_US + 1) * SIZE))
    sheets['crown'] = front.crop(front.getbbox())
    return sheets, credits


def credits_for(library: Library, name: str, folders: set[str]) -> list[dict]:
    """The credits of the folders used. Stops at art whose license asks for more than credit."""
    entries = [
        entry
        for entry in library.definitions[name].get('credits', [])
        if any(folder.startswith(entry['file']) or entry['file'].startswith(folder.rstrip('/'))
               for folder in folders)
    ]
    if not entries:
        raise SystemExit(f'{name} has no credits for {folders}')
    for entry in entries:
        free = [each for each in entry['licenses'] if each.startswith(('OGA-BY', 'CC-BY ', 'CC0'))]
        if not free and name in SHARE_ALIKE:
            free = [each for each in entry['licenses'] if each.startswith('CC-BY-SA')]
        if not free:
            raise SystemExit(f"{name} is only under {entry['licenses']}: {entry['file']}")
        entry['license'] = free[0]
    return entries
