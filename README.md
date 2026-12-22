# Afterdark — Port Sable

A single-player Three.js arcade sandbox. You start on foot on Marlow Avenue with a Rappel rifle and grapple hook (Rapier physics), with your Vesper GT parked nearby. Grapple onto the buildings, shoot rogue drones, pedestrians, and police, reload with R, jump into the car, and follow the amber marker for courier jobs.

## Run

Use Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open the local address printed by Vite. `npm run build` makes a production build in `dist/`; `npm run preview` serves it locally. All game assets are bundled or generated locally.

## Controls

| Action                                        | Input              |
| --------------------------------------------- | ------------------ |
| Drive or walk                                 | WASD or arrow keys |
| Handbrake / jump on foot                      | Space              |
| Enter or exit a nearby vehicle                | F                  |
| Sprint / slide on foot                        | Shift / C          |
| Aim on foot                                   | Click to lock mouse, or drag |
| Fire the grapple (hold, then release to fly)  | Right mouse        |
| Reel in / add slack while grappling           | E / X              |
| Fire the rifle / sound the horn while driving | Left mouse or J    |
| Reload the rifle (50-round magazine)          | R                  |
| Change camera / toggle car radio (driving)    | C / R              |
| City map / pause / controls                   | M / Esc / ?        |

The map supports custom waypoints. Taking someone else's vehicle, hitting pedestrians, or fighting can draw a police response. Break contact to clear your wanted stars. Stop at Mercury Motor Works, marked **G**, for repairs when the pursuit is over.

The three street contracts cycle through pickup and delivery jobs. Cash, contract progress, and audio preferences are saved in the browser. Touch controls are available on touchscreens.

## Assets

The city layout, architecture, vehicles, characters, signage, textures, and interface artwork were created for this game. Engine sounds, effects, and Dusk FM music are synthesized with Web Audio. Three.js uses the MIT license; Barlow and Barlow Condensed use the SIL Open Font License. Their notices are included in [public/third-party-licenses.txt](public/third-party-licenses.txt).
