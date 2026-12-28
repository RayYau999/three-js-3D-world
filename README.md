# Afterdark — Port Sable

A Three.js arcade sandbox with free roam, a solo zombie campaign and team PvP. You start on foot on Marlow Avenue with a Rappel rifle and grapple hook (Rapier physics), with your Vesper GT parked nearby. In free roam, follow the amber marker for courier jobs.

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
| Board or exit at an open SkyTrain door        | F or walk through  |
| Sprint / crouch or slide on foot               | Shift / hold C |
| Aim on foot                                   | Click to lock mouse, or drag |
| Fire the grapple (hold, then release to fly)  | Right mouse        |
| Reel in / add slack while grappling           | E / X              |
| Throw a grenade (on foot)                     | G                  |
| Fire the rifle / sound the horn while driving | Left mouse or J    |
| Reload the rifle (50-round magazine)          | R                  |
| Change camera / toggle car radio (driving)    | C / R              |
| City map / pause / controls                   | M / Esc / ?        |

The map supports custom waypoints. Taking someone else's vehicle, hitting pedestrians, or fighting can draw a police response. Break contact to clear your wanted stars. Stop at Mercury Motor Works, marked **G**, for repairs when the pursuit is over.

The two courier contracts cycle through parcel pickups and deliveries. Cash, contract progress, and audio preferences are saved in the browser. Touch controls are available on touchscreens.

On foot, hold **C** to crouch. If you crouch while running, you slide and lose speed over up to three seconds. Jump with **Space** while moving into a building wall to climb up to three storeys (about 9 metres). You can also start a climb in midair after releasing the grapple. Keep moving into the wall to climb; land before climbing again.

The grapple attaches to visible scenery, including lamp posts, trees, signs, crates, vehicles and drones. Anchors follow moving objects. The Foundry King is the only character you can grapple. Grenades recharge after six seconds and knock nearby enemies away.

Your health meter sits at the bottom center and shifts from green to red as you take damage. Free roam has 84 drones patrolling the street grid, with 12 hits per drone. Officers have 300 HP and pedestrians have 140 HP. Cars explode when their health runs out, dealing 10 damage to players and enemies within six metres if a building does not block the blast. Shot-down pedestrians and street hostiles get back into play at a different location after five seconds. Head hits deal the most damage; leg hits deal the least.

## SkyTrain · Skyline Loop

Four three-car trains serve **Civic Center → East Gardens → Old Quarter → Ironworks → West Docks** and the reverse route. Press **M** for the teal route, train positions and arrival times in each direction. The nearest station to spawn is **03 Old Quarter**: head south along Marlow Avenue to the station stairs on either sidewalk, or grapple to the platform.

Trains stop for **8 seconds**. Walk through the open doors or press **F** beside one to board. Use the same controls to get off. Inside, you can move around and see the next stop and arrival countdown. You can also grapple onto moving trains, stand on the roof, and jump off with their momentum. Fast trains can knock you off the tracks and cause damage. Zombie defense boundaries restrict train travel during the first four active defenses.

## Zombie · Last Light

Select **Esc → Settings → Play mode → Zombie · Last Light**. Captain Vale sends radio instructions as captions and, where available, browser-synthesized speech. Press **M** to review the last transmission, the defense square and the route.

Hold each district **on foot for three minutes**. You start in a parked car in the first district. Press **F** to get out inside the square and start the defense and its zombie waves. Do the same after driving to each new district. The first four perimeters keep you inside; getting back into a car pauses the timer. Each district introduces a new infected type: Shamblers, Runners, Brutes, Lungers, and Stalkers. Defeat the Breakers in rounds 2–4 as well as running down the timer.

Round 5 opens the whole city. The giant Foundry King pursues one survivor until that survivor dies or leaves. Run or grapple out of the red circle before a slam, or swing above it. To hurt the giant, attach your grapple to it, rise toward its shoulders, and shoot the glowing collar. Ordinary body shots and grenades do not damage it.

For testing, select **Esc → Settings → Play mode → Zombie · Debug (5s)**. Each defense lasts five seconds on foot in the square. Bosses still spawn, but you can advance without defeating them. Driving between districts and boarding the helicopter work as usual.

Each run starts with **300 rounds total**: 50 loaded and 250 in reserve. Shoot a supply crate or press **F** next to one to open it. Crates return after **35 seconds** and drop either **100 rounds (80%)** or a **medkit that restores up to 35 HP (20%)**. Walk over the drop to pick it up. Reloading draws from your reserve instead of creating ammo.

After securing an area, press **F** beside a car and drive to the next marker. Stop and press **F** to exit. After the fifth defense, drive to Foundry Landing, get out, and press **F** next to the helicopter to evacuate. Death or a wreck restarts the current checkpoint. Switching out of Zombie mode ends the run and restores free roam.

## Team PvP

Open **Esc → Settings → Play mode → PvP**. Choose **Blue**, **Red**, or **Either team**. The host chooses **Create room**, shares the six-character **Room ID**, then chooses **Enter match**. Guests enter that ID and choose **Join room**; they'll enter the match automatically once connected. Click the scene to aim with the mouse. Both teams have two slots; if the team you want is full, select the other team or choose **Either team**.

All players must connect to the **same running room server**. On a LAN, run `npm run dev` and share the **Network** URL Vite prints along with the room ID. `npm run preview` also runs the room endpoint. The server handles room IDs and connection setup; gameplay still uses direct WebRTC connections, which can fail on networks that block them.

**Blue Team** spawns side by side on **Orchard Avenue in Civic Center**. **Red Team** spawns side by side on **Ash Street in Ironworks**. Each player returns to the same fixed spot when they respawn. Open **M** for the city map: the white arrow is you, and Blue and Red arrows show the other players' live positions and facing directions.

Players start with **100 HP**. A head hit deals **5 HP**, a body hit **3 HP**, and a leg hit **1 HP**. Teal targets earn **1 point** for the shooter and their team per hit. Hitting an enemy deducts **5 points** from that player and their team. Friendly fire is off. Players drop a medkit where they fall; walking over it while injured restores up to **35 HP**. Switch to **Single player** in Settings to return to your street job.

### Cash Heist

The host selects **Cash Heist** under **Host rules** before creating a PvP room. Guests inherit the host's rules. Three crates are marked on the map, and only one hides the cash. Check rooftops and the Old Quarter station platforms. Stand near a crate and press **E** to open it. When found, the cash goes to the finder, all crates disappear, and both teams are notified. The ATM appears on the map as **A**; opponents see the carrier's last reported cash position every three seconds.

Stand beside the ATM with the cash and hold **E** continuously for **eight seconds** to bank it. Letting go or moving out of range resets the timer. Each deposit earns one team point; the first team to **three deposits** wins. Shots and grenades can move the ATM, but it cannot be destroyed. Press **G** to throw a grenade with a six-second cooldown. The blast pushes players, dropped cash, and the ATM. On death, you drop the cash and respawn at a random clear spot within roughly **50 metres**. Anyone can pick up dropped cash with **E**.

### Zombie Co-op

Under **PvP → Host rules**, choose **Zombie Co-op · 1–4** (or its **Debug (5s)** variant) before creating a room. Choose **Either team** when joining; all survivors cooperate, regardless of lobby slots. Rifles and grenades cannot hurt teammates. The host drives the shared vehicle and presses **F** to bring everyone aboard or disembark together. Defend all five districts and have the host board the helicopter to extract the whole group. Downed teammates respawn near the current checkpoint.

### PvP on Vercel or another static host

The static deployment serves `dist/` and does not run the room endpoint configured in `vite.config.js`. Keep the game on Vercel and deploy the room server separately:

1. Create a long-running Node.js web service on a host that supports WebSockets and provides a public HTTPS URL. Set its root to `three-js-gta` (or the repository root if it contains `package.json`), use `npm ci --omit=dev` to install, and `npm start` to run it. Run a **single instance** because rooms are stored in memory. The server uses the host's `PORT` (default `8787`); `GET /healthz` is its health check.
2. Set `PVP_ALLOWED_ORIGINS` on the room service to your public game origin, for example `https://your-game.vercel.app`. To allow multiple game domains, separate their origins with commas. Use exact origins without paths.
3. In Vercel, set `VITE_PVP_ROOM_SERVER_URL` for the relevant environments to the room service URL, for example `wss://your-room-service.example.com/pvp-rooms`. Redeploy the game: Vite reads this variable at build time. If preview deployments also use PvP, add their exact origins to the room service allowlist.

## Assets

The city layout, architecture, vehicles, characters, signage, textures, and interface artwork were created for this game. Engine sounds, effects, and Dusk FM music are synthesized with Web Audio. Three.js uses the MIT license; Barlow and Barlow Condensed use the SIL Open Font License. Their notices are included in [public/third-party-licenses.txt](public/third-party-licenses.txt).
