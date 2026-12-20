# MICRO MAYHEM

A 3D arcade racer with tiny toy cars on a giant breakfast table. It's built with Three.js, and every model, texture and sound is generated in code.

## Run it

The game uses ES modules, so it has to be served over HTTP. Opening `index.html` directly as a file won't work. Three.js is included in `vendor/`, so you don't need to install anything:

```bash
npm start            # or: node serve.js 8080
# or: python3 -m http.server 8080
```

Then open <http://localhost:8080> in a modern desktop browser.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A / ← , D / → | Steer |
| SPACE | Handbrake / drift. Hold it while steering at speed. |
| SHIFT | Use power-up |
| ESC / P | Pause |
| C | Switch camera (Diorama / Chase) |
| R | Put your car back on the track |
| M | Mute |

On phones and tablets, on-screen buttons appear automatically: ◀ ▶ to steer, GAS, BRAKE, DRIFT (hold it while steering), ITEM and pause. Landscape works best.

**Drifting:** hold SPACE while turning. The sparks change from blue to orange to purple as the drift charges. Let go of SPACE to get a boost; a longer drift gives a bigger boost.

## What's in it

- **Kitchen Grand Prix.** A closed circuit on a wooden table with plates, cereal bowls, mugs, a toaster, cutlery, fruit, napkins and crumbs. It has fast straights, a hairpin, narrow S-bends, a jump off a ruler ramp, sugar-cube chicanes, crumb patches and a milk spill.
- **Two shortcuts.**
  - *Napkin Dash* cuts across the inside of the hairpin.
  - *Milk Run* is a slippery cut through the spilled milk.
- **Six toy cars, each handling differently:** The Bug, Muscle Mini, Roadster, Monster Mini, Formula Toy and Rally Buggy.
- **Five AI drivers with their own personalities.** They follow a racing line, brake for corners, overtake, avoid hazards, use shortcuts, drift, make mistakes, use items and recover when they get stuck.
- **Power-ups:**
  - Rocket, which homes in on an opponent
  - Oil Slick
  - Turbo
  - Spring, which jumps the car
  - EMP, which slows nearby opponents
  - Shield
- **Race structure.** Starting grid, countdown, checkpoints (you can't cut the track), laps, positions, wrong-way warning, race timer, lap times and a results screen.
- **Screens:** main menu, car select, track select (choose 1, 3 or 5 laps), pause menu and results.
- **Sound** generated with the Web Audio API: an engine whose pitch follows speed, tyre squeal, crashes, item sounds and the countdown. It can be muted.

## Code layout

```
src/
  main.js       game setup, state machine, fixed-timestep loop, collisions
  config.js     car stats, AI personalities, item odds
  track.js      centre line, corridors, shortcuts, surfaces, ramp, road and barriers
  kitchen.js    table and procedural kitchen props, track hazards
  vehicle.js    arcade car physics, drifting, suspension and wheel visuals
  carModel.js   procedural toy-car models
  ai.js         AI drivers
  powerups.js   item boxes and power-ups
  race.js       laps, checkpoints, positions, results
  camera.js     high-angle follow camera
  particles.js  GPU particles and skid marks
  ui.js         HUD and menus
  audio.js      Web Audio sound effects
  input.js      keyboard input
```

Physics runs at a fixed 120 Hz. Rendering runs separately and interpolates between physics steps.

### Debug URL parameters

- `?autoplay`: skips the menus and lets the AI drive your car
- `&ts=3`: runs the game at 3× speed
- `&car=4`: picks the car by index
- `&laps=1`: sets the number of laps

## Screensavers

### Tidepool

`screensavers/tidepool/index.html` is a full-screen rock pool seen from above. Hermit crabs wander the sand and duck into their shells when a ripple reaches them. Anemones close up, schools of small fish scatter, and caustic light moves under the water. It is one self-contained file with no dependencies: WebGL draws the water, and Canvas 2D draws everything under it.

- Run `npm start`, then open <http://localhost:8080/screensavers/tidepool/>.
- Move the pointer or tap to make ripples. Double-click or press F for fullscreen.
- Rain falls now and then, and every few minutes a short shower comes through.
- The light follows your clock: warm at dawn and dusk, and dark at night, when ripples light up glowing plankton. To preview a time of day, add `#dawn`, `#day`, `#dusk` or `#night` to the URL.
- Each load generates a new pool.

### Terrarium

`screensavers/terrarium/index.html` is a sealed glass jar on a table by a window. Like Tidepool, it's one file with no dependencies, drawn with Canvas 2D.

- Run `npm start`, then open <http://localhost:8080/screensavers/terrarium/>.
- **Plants grow from L-systems.** There are five kinds: ferns that unroll from fiddleheads, a branching bush, flowering stems, coin-leaf plants and grass tufts. Each plant grows over a few minutes, blooms, lives a while, withers and drops its leaves, and a new seedling takes its place. Mushrooms come up when it's damp.
- **Condensation:** the glass fogs over and drops form on it. The drops merge and run down, clearing streaks through the fog. It's dampest in the early morning.
- **Light** follows your clock and the season, taken from your calendar (northern hemisphere). The angle of the sun shaft, the colour of the light and the view outside all change: snow in winter, blossom in spring, green leaves in summer and falling leaves in autumn. At night the mushrooms glow.
- To preview a season or time of day, add any of `winter`, `spring`, `summer`, `autumn` and `dawn`, `day`, `dusk`, `night` to the URL, joined with hyphens, such as `#autumn-dusk`. Add `fast` (for example `#spring-day-fast`) to make the plants grow 12 times faster.

To use either one as a real screensaver, point a web-page screensaver host at the URL. On macOS that's WebViewScreenSaver; on Windows, Lively Wallpaper.
