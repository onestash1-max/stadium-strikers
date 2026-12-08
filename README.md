# Stadium Strikers

**Stadium Strikers** is an original, 100% offline top-down 2D arcade soccer game built with pure Vanilla JavaScript, HTML5 Canvas 2D, and synthesized Web Audio API sound effects.

Take control of **Stadium FC (Blue)** against **Crimson XI (Red AI)** in an electric 5v5, 2-minute night match under the stadium floodlights.

## Features

- **5v5 Arcade Soccer Gameplay**: 1 Goalkeeper + 4 Outfield players per side with tactical AI, diving saves, passing, power-charged shots, lofted ball physics, goalpost woodwork clangs, and tackles.
- **Broadcast Visual Polish**: Vibrant mowed-stripe pitch with procedural turf texture, tiered stadium stands with animated crowd dots & camera flashes, four corner floodlight beams, rippling goal nets, dynamic ball elevation shadows, confetti/particle celebrations, and a TV-broadcast style scoreboard.
- **100% Synthesized WebAudio**: Original procedural sound effects for referee whistles (kickoff, goal, triple full-time whistle), power kicks, goalpost clangs, crowd cheers, and stadium goal horn — zero external audio files.
- **Complete Match Loop**: Main Menu (with difficulty selector & sound toggle) → Kickoff Countdown → 2-Minute Match → Goal Celebrations → Full-Time Whistle & Match Statistics Screen → Instant Rematch.
- **Zero Dependencies & Offline**: No npm packages, no CDNs, no external fonts, no network requests.

## How to Run

### Build (`out/` bundle)
Requires Node.js 22+ (tested on Node v24):

```bash
node main.ts
```

This cleanly rebuilds `out/` from `game/`, verifies `out/index.html`, and prints a build summary.

### Play in Browser
Open either `game/index.html` or `out/index.html` directly in desktop Chrome (or any modern browser).

### Staged Screenshot URL Parameters
Append `?shot=<state>` to `game/index.html` to immediately render real game states:
- `?shot=menu` — Main Menu over live stadium pitch
- `?shot=play` — Mid-match attacking action
- `?shot=goal` — Goal celebration with net bulge, flash, confetti & broadcast banner
- `?shot=end` — Full-time whistle result & match statistics overlay

## Controls

| Input | Action |
| --- | --- |
| **W A S D** or **Arrow Keys** | Move & dribble |
| **Space (Tap)** | Crisp pass (with ball) / Tackle lunge or Switch player (without ball) |
| **Space (Hold & Release)** | Charge power shot |
| **Shift** | Sprint boost (uses stamina) |
| **Q** or **Tab** | Switch active Blue player |
| **M** | Toggle synthesized sound effects |
| **Mouse** | Click menu, difficulty, sound, and rematch buttons |

## Credits

All code, procedural stadium/pitch art, and Web Audio synthesis in **Stadium Strikers** are 100% original. Licensed under the MIT License (see `LICENSE`).
