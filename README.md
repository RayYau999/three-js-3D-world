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
| Sprint / crouch or slide on foot               | Shift / hold Left Ctrl (or C) |
| Aim on foot                                   | Click to lock mouse, or drag |
| Fire the grapple (hold, then release to fly)  | Right mouse        |
| Reel in / add slack while grappling           | E / X              |
| Fire the rifle / sound the horn while driving | Left mouse or J    |
| Reload the rifle (50-round magazine)          | R                  |
| Change camera / toggle car radio (driving)    | C / R              |
| City map / pause / controls                   | M / Esc / ?        |

The map supports custom waypoints. Taking someone else's vehicle, hitting pedestrians, or fighting can draw a police response. Break contact to clear your wanted stars. Stop at Mercury Motor Works, marked **G**, for repairs when the pursuit is over.

The three street contracts cycle through pickup and delivery jobs. Cash, contract progress, and audio preferences are saved in the browser. Touch controls are available on touchscreens.

On foot, hold Left Ctrl to crouch. If you crouch while running, you slide and lose speed over up to three seconds. Cars, crates, drones, and people have health bars. Cars explode when their health runs out, and shot-down pedestrians and street hostiles get back into play at a different location after five seconds. Head hits deal the most damage; leg hits deal the least.

## Team PvP

Open **Esc → Settings → Play mode → PvP**. Choose **Blue**, **Red**, or **Either team**. The host chooses **Create room** and shares the six-character **Room ID**. Guests enter that ID and choose **Join room**. Once connected, choose **Enter match**. Both teams have two slots; if the team you want is full, select the other team or choose **Either team**.

All players must connect to the **same running game server**. On a LAN, run `npm run dev` and share the **Network** URL Vite prints along with the room ID. `npm run preview` also runs the room endpoint. Serving only the static `dist/` files does not provide room lookup. The server handles room IDs and connection setup; gameplay still uses direct WebRTC connections, which can fail on networks that block them.

**Blue Team** spawns side by side on **Orchard Avenue in Civic Center**. **Red Team** spawns side by side on **Ash Street in Ironworks**. Each player returns to the same fixed spot when they respawn. Open **M** for the city map: the white arrow is you, and Blue and Red arrows show the other players' live positions and facing directions.

Players start with **100 HP**. A head hit deals **5 HP**, a body hit **3 HP**, and a leg hit **1 HP**. Teal targets earn **1 point** for the shooter and their team per hit. Hitting an enemy deducts **5 points** from that player and their team. Friendly fire is off. Players drop a medkit where they fall; walking over it while injured restores up to **35 HP**. Switch to **Single player** in Settings to return to your street job.

## Assets

The city layout, architecture, vehicles, characters, signage, textures, and interface artwork were created for this game. Engine sounds, effects, and Dusk FM music are synthesized with Web Audio. Three.js uses the MIT license; Barlow and Barlow Condensed use the SIL Open Font License. Their notices are included in [public/third-party-licenses.txt](public/third-party-licenses.txt).
