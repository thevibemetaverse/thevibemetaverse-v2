# Art direction: Late Light

The world is a real place that somebody stopped building. What exists is weathered, quiet and lit by a sun that is
always on its way somewhere. What doesn't exist yet is a surveyor's drawing: contour lines on black, marks at the
corners of the tiles, trees in outline. The game is the line between the two.

## Why this one

Three looks were built and shot from the same views at four hours (rows ink, late, silver; columns day, golden,
dusk, night): ![Three looks](art/three-looks.jpg)

- **Silver**: overcast, soft, near monochrome. Calm, but noon and dusk looked the same and the landmarks went flat.
- **Ink**: deep contrast, dark blue shadow. The best nights of the three, a noon that felt like a storm.
- **Late** (chosen): clear blue noon, straw and slate evenings, a night dark enough for lamps to matter. It is the only
  one that can hold the opening picture's plain blue sky and still turn strange after dark. It took Ink's nights.

## Rules

1. **One warm thing at a time.** The land is olive, straw, slate and stone. Saturated color belongs to light: a lamp,
   a front of loading ground, neon, the wires of the mast. The opening picture is the one exception, and it's a memory.
2. **Light has a direction.** At noon the sun stands in the south, behind anyone facing the landmarks. It sets behind
   them. It never climbs past 45 degrees, so there is always a shadow to read the ground by.
3. **Air is a material.** Haze thickens with distance, mist lies in low ground, both take the sun's color. Nothing
   far away is as dark or as sharp as something near.
4. **Edges are unfinished, not broken.** Unloaded things are drawn thin and pale (`WIRE`). The front that builds them is
   the color of the lamp (`FRONT`). No grid, no glow on everything.
5. **Nothing is flat, clean or evenly spaced.** Grass wins against paving. Woods have clearings. Puddles sit where the
   road sags. Nothing floats or sparkles without a reason.

## Where things live

| Want | Use |
| --- | --- |
| A surface | `material('concrete' \| 'brick' \| 'steel' …)` in `materials.js`. No UVs, one shader, gets wet, loads in |
| A color of the hour | `palette` in `sky.js`; the moods at the top are the only place hours are tuned |
| Fog in your own shader | `AIR_GLSL` in `air.js`, or `fog: true` and the fog chunks |
| A reflection | `mirror(from, dir, blur)` in `reflect.js`; falls back to the sky on low |
| Wind | `gustAt(xz)` in `weather.js`; grass, trees and water share it |
| Rain and wetness | `weather`, `weatherUniforms`; `?weather=rain` or `clear` pins it |
| A brighter or darker moment | `moment.stops` in `postfx.js`; it returns to 0 by itself |
| A tree | `trees.js` places them, `tree-shapes.js` grows them |
| The first mast | `setMastPower(0..1)` in `green.js`; bus event `mast:power` when it is fully lit |

## Quality

Low draws straight to the screen: no bloom, shafts, film grade or mirror, a quarter of the grass, trees detailed only
close by. The palette, air, ground, weather and layout are the same, so a screenshot from a phone is still this game.
