PIXEL BIRDS PACK v4
8 animals, 96x96 px, transparent PNG, facing right (flip for left).
Animals (row order): eagle, macaw, toucan, peacock, swan, rooster, hummingbird, cardinal

spritesheet.png   all frames, one row per animal, 10 columns:
                  idle_0..idle_3 (4 fps), walk_0..walk_5 (9 fps)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       258 colors (GIMP / Aseprite / Krita)
preview_1x.png    nearest-neighbour preview, not for use in game
make_birds_v4.py  generator source (Python + Pillow)

Feet rest near the bottom of the frame (row 91 of 96), so aligning the frame
bottom to the ground works for every animal.
Engine tips: Nearest/Point filtering, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size 96x96, Pixels Per Unit 16.
Godot: Sprite2D/AnimatedSprite2D, Hframes=10 Vframes=8, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
