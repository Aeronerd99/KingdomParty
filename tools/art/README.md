# Art builder

Makes the characters, one scene and the game icons from open art. Only needed to change them: the finished pictures are in the repository, and building or running Kingdom Party does not use this folder.

You need Python 3.12 or newer, Git and Pillow (`python -m pip install pillow==12.3.0`). Then:

```sh
python tools/art/build.py ../kingdom-party-art
```

The folder is for downloads, which are kept for next time. Only the pieces in use are downloaded, at fixed versions.

- `characters.py`: what each character wears, which pose stands for which state, and how they walk
- `scenes.py`: where everything stands in the forest camp
- `icons.py`: which picture each game has
- `picture.py`: fits a finished 16:9 picture to a scene. It made every other scene, which `build.py` leaves alone

`build.py` writes the credits too. It refuses a piece whose license asks for more than credit, except those listed in `SHARE_ALIKE`.

## Sounds

`sounds.py` makes the music and sounds in the same way, with their credits. It also needs `python -m pip install soundfile==0.14.0 numpy==2.5.5`:

```sh
python tools/art/sounds.py ../kingdom-party-art
```
