PIXEL ANIMALS PACK
10 animals, 24x24 px, transparent PNG, facing right (flip for left).
Animals: bunny, fox, frog, duck, pig, cat, penguin, turtle, bat, chicken

spritesheet.png   all frames, one row per animal (row order above)
                  columns: idle_0, idle_1, walk_0..walk_3  (6 columns)
spritesheet.json  TexturePacker-style atlas + "animations" (frames, fps, loop)
frames/           every frame as its own PNG  (name_anim_index.png)
strips/           one horizontal strip per animal
palette.gpl       GIMP/Aseprite/Krita palette (76 colors)
preview_6x.png    nearest-neighbour preview, not for use in game
make_animals.py   generator source (Python + Pillow) - tweak and re-run

Engine tips: set texture filtering to NEAREST/Point, no mipmaps.
Unity: Sprite Mode Multiple, Grid By Cell Size 24x24, Pixels Per Unit 16.
Godot: AnimatedSprite2D / Sprite2D Hframes=6 Vframes=10, filter Nearest.
Phaser: load.atlas('animals','spritesheet.png','spritesheet.json').

License: CC0 - free for personal and commercial use, no credit required.
