"""
Fits a finished 16:9 picture to a scene, for one that is not built from open art. See README.md here.

    python tools/art/picture.py <picture> <scene name>
"""
import sys
from pathlib import Path

from PIL import Image

SCENES = Path(__file__).parents[2] / 'packages/ui/assets/scenes'
SIZE = (640, 360)


def main(source: str, name: str) -> None:
    picture = Image.open(source).convert('RGB')
    if abs(picture.width / picture.height - 16 / 9) > 0.01:
        sys.exit(f'{source} is {picture.width} by {picture.height}, which is not 16:9.')
    # Nearest, because blending would blur the edges of the pixels.
    small = picture.resize(SIZE, Image.Resampling.NEAREST)
    # Every color is kept: with a palette of 256, small bright things such as gems turned grey.
    small.save(SCENES / f'{name}.png', optimize=True)


main(*sys.argv[1:])
