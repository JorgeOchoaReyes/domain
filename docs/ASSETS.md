# Assets

The office's rooms, desks, robots and people are built in code
(`src/client/scene/*.ts`) from three.js shapes. Its sofas, armchairs, tables,
lamps, plants and stove, and its floors, rugs, wood and marble, are studio
models and surfaces from Poly Haven. Everything it uses is bundled.

- `studio.ts` — the models and surfaces: `studio("sofa_02", { x, z, rotY, scale })`
  places a model (real size, in metres), `surface("walnut_veneer", 1.1)` is a
  material for geometry made with `flat()`, `slab()` or `disc()`, and `rug()`
  lays one down.
- `toon.ts` — the paint: `toon(color)` is a matte, softly lit material that
  settles bright colors into the office's palette (`tone`), plus `roundedBox`
  (bevelled, smooth round the bends), `lathe`, `tube` and `smooth`, and the
  text on signs and badges.
- `furniture.ts` — one of each chair, sofa, table, lamp, plant and tree, used
  in every room. Improve one there and it improves everywhere.
- `contact.ts` — the soft shadow where furniture meets the floor, drawn from
  the boxes you bump into. `sky.ts` — the sky, clouds, hills and stars.

Use colors from `toon(color)`: `mergeStatic.ts` then draws a whole piece of
furniture as one mesh, whatever its colors, so detail costs triangles, not draw
calls. Use `toonUnique` for anything whose color changes.

The exceptions are a few models in `src/client/assets/kenney/`, loaded by
`src/client/scene/props.ts` (the first batch) and `src/client/scene/extras.ts`
(the second) and drawn in the office's paint.

## Furniture Kit — `kenney/`

| Model | Where it is |
| --- | --- |
| `kitchenMicrowave.glb` | Kitchen counter — **E** pops popcorn |
| `toaster.glb`, `kitchenBlender.glb` | Kitchen counter |
| `ceilingFan.glb` | Over the kitchen tables and in the lobby |
| `radio.glb` | Reception desk — **E** for the news |
| `lampRoundFloor.glb` | By the lobby couch — **E** clicks it on and off |
| `bookcaseOpen.glb`, `coatRackStanding.glb`, `plantSmall2.glb` | The lobby |
| `trashcan.glb` | Your office — **E** for paper toss |
| `speaker.glb` | Either side of the lounge TV; by the piano on floor 2 |
| `pottedPlant.glb` | The stand-up room's corners; floor 2 |
| `rugRound.glb`, `lampSquareFloor.glb` | Floor 2's lounge and library |

**Source:** [Furniture Kit](https://kenney.nl/assets/furniture-kit) (2.0).

## Mini Arcade — `kenney/arcade/`

| Model | Where it is |
| --- | --- |
| `vending-machine.glb` | The open office, east wall by the lounge — **E** for a snack (a short speed boost) |
| `air-hockey.glb` | The game room — **E** for a quick match |
| `pinball.glb` | The game room, north wall — **E** to launch a ball (your best is kept) |

**Source:** [Mini Arcade](https://kenney.nl/assets/mini-arcade) (1.2).

## Food Kit — `kenney/food/`

| Model | Where it is |
| --- | --- |
| `donut-sprinkles.glb` | On a stand-up room standing table — **E** to grab one (a speed boost; restocked a few minutes after they're gone) |
| `cup-coffee.glb` | On the other standing table |

**Source:** [Food Kit](https://kenney.nl/assets/food-kit) (2.0).

## Nature Kit — `kenney/nature/`

| Model | Where it is |
| --- | --- |
| `plant_bush.glb` | The plaza's corners, the lawn out front |
| `flower_redA.glb`, `flower_yellowA.glb` | A ring round the fountain |
| `tree_pineRoundA.glb` | Along the pitch's east side |
| `log_stack.glb` | By the campfire out back |
| `rock_smallA.glb` | Round the pond |

**Source:** [Nature Kit](https://kenney.nl/assets/nature-kit) (2.1).

## Poly Haven — `polyhaven/`

| Model | Where it is |
| --- | --- |
| `sofa_02.glb` | The lounge, the lobby, floor 2, the team floors |
| `modern_arm_chair_01.glb`, `mid_century_lounge_chair.glb` | Floor 2; your office |
| `Ottoman_01.glb` | The lounge's footstools |
| `dining_chair_02.glb`, `round_wooden_table_01.glb`, `electric_stove.glb` | The kitchen (the tables are in the atrium too) |
| `coffee_table_round_01.glb`, `modern_coffee_table_01.glb` | The lounges |
| `drawer_cabinet.glb`, `wall_clock.glb` | Your office |
| `potted_plant_01.glb`, `potted_plant_02.glb`, `potted_plant_04.glb` | Everywhere |
| `desk_lamp_arm_01.glb`, `modern_ceiling_lamp_01.glb` | The desks; every ceiling |

Surfaces, in `polyhaven/tex/`: `herringbone_parquet`, `laminate_floor_02`,
`oak_veneer_01`, `walnut_veneer`, `marble_01`, and — kept as pale grey detail
that the game tints — `rough_linen` (rugs), `grass_ground` and
`smooth_concrete_floor`.

**Source:** [Poly Haven](https://polyhaven.com), [CC0](https://polyhaven.com/license).
The 1k downloads, trimmed: fewer triangles, textures at 256–1024 px as WebP.

## Fonts

Bundled from npm, all under the SIL Open Font License: Hanken Grotesk (text),
Bricolage Grotesque (headings, signs), DM Mono (stamps, keys, labels), Caveat
(the sticky note) and Noto Emoji — which draws every emoji as a one-color icon.
`boot.ts` loads them before the office, since signs are drawn on canvases.

## License

The kits above under `kenney/` are by [Kenney](https://www.kenney.nl) under
[Creative Commons Zero (CC0)](https://creativecommons.org/publicdomain/zero/1.0/) —
free for personal and commercial use, no attribution required (credited here
anyway). Each kit's own license file is alongside its models.

The teddy bear, Pixel the cat and Biscuit the dog are made in code.

## Adding more

Kenney's other kits are CC0 too. Put a Furniture Kit `.glb` in
`src/client/assets/kenney/`, or another kit's in a folder of its own (with that
kit's `Textures/colormap.png` copied in as `colormap.png` — the newer kits paint
every model from that one texture), and place it with
`model("folder/name", { height, x, z, rotY })` — it's scaled to the height you
give (or `width`, for flat things like rugs), stood on the floor, and its
materials are swapped for painted ones (`RECOLOR` in `props.ts` maps the Furniture
Kit's material names to the palette; textured models keep their texture).
Kenney's models face +z. Models in the open office, game room and stand-up room
go in the props' group; the grounds' and floor 2's have groups of their own in
`extras.ts`, shown only when you can see them.
