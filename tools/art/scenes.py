"""Builds the forest camp from pieces of Eliza Wyatt's LPC scenery."""
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

from sources import SCENERY, fetch

TILE = 32
WIDTH, HEIGHT = 640, 360
Box = tuple[float, float, float, float]
GOLDEN = {8.4}  # The row of yellow trees.

LAND = 'Terrain/terrain_summer.png'
TREES = 'Terrain/trees_autumn.png'
ROCKS = 'Terrain/Rocks, Grasslands.png'
MUSHROOMS = 'Terrain/mushrooms.png'
FLOWERS = 'Terrain/flowers.png'
CAMPFIRE = 'Objects/Small Items/Fire, Camp.png'
PAPER = 'Objects/Small Items/Loose Paper.png'
CRATE = 'Objects/Furniture/Crate.png'
LUMBER = 'Objects/Small Items/Lumber.png'
SHEETS = [value for name, value in list(globals().items()) if name.isupper() and str(value).endswith('.png')]


class Scene:
    def __init__(self, library: Path):
        self.library = library
        self.image = Image.new('RGBA', (WIDTH, HEIGHT))

    def piece(self, sheet: str, box: Box | None = None) -> Image.Image:
        """Part of a sheet, measured in tiles: left, top, width, height."""
        image = Image.open(self.library / sheet).convert('RGBA')
        if box is None:
            return image
        left, top, width, height = (round(each * TILE) for each in box)
        part = image.crop((left, top, left + width, top + height))
        if sheet == TREES and box[1] in GOLDEN:
            # The library's yellow is a lemon yellow.
            gold = Image.new('RGB', part.size, (242, 184, 96))
            part.paste(ImageChops.multiply(part.convert('RGB'), gold), mask=part.getchannel('A'))
        return part

    def put(self, sheet: str, at: tuple[int, int], box: Box | None = None, flip=False) -> None:
        part = self.piece(sheet, box)
        self.stamp(part.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if flip else part, at)

    def stamp(self, part: Image.Image, at: tuple[int, int]) -> None:
        layer = Image.new('RGBA', self.image.size)
        layer.paste(part, at)
        self.image.alpha_composite(layer)

    def fill(self, sheet: str, box: Box, area: tuple[int, int, int, int]) -> None:
        part = self.piece(sheet, box)
        left, top, right, bottom = area
        cloth = Image.new('RGBA', (right - left, bottom - top))
        for y in range(0, cloth.height, part.height):
            for x in range(0, cloth.width, part.width):
                cloth.paste(part, (x, y))
        self.stamp(cloth, (left, top))

    def shadow(self, middle: int, bottom: int, width: int) -> None:
        layer = Image.new('RGBA', self.image.size)
        shape = (middle - width // 2, bottom - 8, middle + width // 2, bottom + 6)
        ImageDraw.Draw(layer).ellipse(shape, fill=(10, 10, 30, 90))
        self.image.alpha_composite(layer)


def forest_camp(library: Path) -> Image.Image:
    scene = Scene(library)
    scene.fill(LAND, (3, 1, 3, 2), (0, 0, WIDTH, HEIGHT))
    back = [(-40, 8.4), (24, 12), (92, 0.4), (172, 8.4), (252, 12), (322, 0.4), (404, 8.4)]
    back += [(478, 12), (550, 0.4), (612, 8.4)]
    for x, top in back:
        scene.put(TREES, (x, -26), (4, top, 3, 3.5 if top == 12 else 3))
    for x, y, top in ((-30, 74, 0.4), (572, 64, 8.4), (500, 40, 12), (52, 46, 12)):
        scene.shadow(x + 48, y + 90, 60)
        scene.put(TREES, (x, y), (4, top, 3, 3.5 if top == 12 else 3))
    # A clearing with a fire, and stumps to sit on.
    for x, y in ((226, 206), (376, 206), (250, 164), (350, 164)):
        scene.shadow(x + 20, y + 32, 40)
        scene.put(TREES, (x, y), (0.8, 13.5, 1.4, 1.2))
    scene.shadow(320, 224, 44)
    scene.put(CAMPFIRE, (304, 190), (1, 1, 1, 1))
    scene.put(ROCKS, (150, 128), (2, 4, 1.7, 2))
    scene.put(ROCKS, (440, 176), (0, 7, 2, 1))
    scene.put(CRATE, (460, 116), (0, 3, 1, 1))
    scene.put(CRATE, (484, 128), (1, 3, 1, 1))
    scene.put(LUMBER, (120, 206), (0, 2, 2, 1))
    scene.put(PAPER, (404, 184), (2, 1, 1, 1))
    scene.put(PAPER, (206, 192), (1, 1, 1, 1))
    for x, y, kind in ((92, 176, 3), (206, 128, 0), (528, 196, 3), (584, 252, 4), (40, 262, 0)):
        scene.put(MUSHROOMS, (x, y), (kind, 0, 1, 1))
    flowers = [(70, 226, 5), (176, 240, 8), (420, 236, 1), (548, 226, 7), (16, 196, 2)]
    for x, y, flower in flowers:
        scene.put(FLOWERS, (x, y), (flower, 3, 1, 1))
    return scene.image.convert('RGB')


def all_scenes(folder: Path) -> dict[str, Image.Image]:
    credits = [f'/{Path(sheet).parent.as_posix()}/Credits.txt' for sheet in SHEETS]
    library = fetch(folder, SCENERY, [f'/{sheet}' for sheet in SHEETS] + credits + ['/Credits.txt'])
    return {
        'forest-camp': forest_camp(library),
    }
