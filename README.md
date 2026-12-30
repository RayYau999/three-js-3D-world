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

Building balconies and exterior fire escapes support the player. Rifle shots leave impact marks on scenery and vehicles, shatter building and vehicle windows, and can break fire hydrants into a spray of water. Characters and spherical targets do not get bullet decals.

## Grapple Run · 60s

Choose **Esc → Settings → Play mode → Grapple Run**. Aim for 60 seconds, or take as much time as you need. Follow the teal rings: grapple onto a fire escape, swing to Old Quarter station, ride one stop and grapple onto the train roof. The reticle shows ready, too far or blocked. Restart from the pause menu.

## SkyTrain · Skyline Loop

Four three-car trains serve **Civic Center → East Gardens → Old Quarter → Ironworks → West Docks** and the reverse route. Press **M** for the teal route, train positions and arrival times in each direction. The nearest station to spawn is **03 Old Quarter**: head south along Marlow Avenue to the station stairs on either sidewalk, or grapple to the platform.

Trains stop for **8 seconds**. Walk through the open doors or press **F** beside one to board. Use the same controls to get off. Inside, you can move around and see the next stop and arrival countdown. Outside the carriage, jump with **Space** while moving toward the side and keep moving toward it to climb onto the roof. You can also grapple onto moving trains and jump off with their momentum. Fast trains can knock you off the tracks and cause damage. Zombie defense boundaries restrict train travel during the first four active defenses.

## Zombie · Last Light

Select **Esc → Settings → Play mode → Zombie · Last Light**. Captain Vale sends radio instructions as captions and, where available, browser-synthesized speech. Press **M** to review the last transmission, the defense square and the route.

Hold each district **on foot for three minutes**. You start in a parked car in the first district. Press **F** to get out inside the square and start the defense and its zombie waves. Do the same after driving to each new district. The first four perimeters keep you inside; getting back into a car pauses the timer. Each district introduces a new infected type: Shamblers, Runners, Brutes, Lungers, and Stalkers. Defeat the Breakers in rounds 2–4 as well as running down the timer.

Infected spawn on streets at least **34 metres** from survivors and approach on foot. Regular infected can climb the SkyTrain station stairs to reach either platform; Stalkers can also vault onto the deck.

Round 5 opens the whole city. The giant Foundry King pursues one survivor until that survivor dies or leaves. Run or grapple out of the red circle before a slam, or swing above it. To hurt the giant, attach your grapple to it, rise toward its shoulders, and shoot the glowing collar. Ordinary body shots and grenades do not damage it.

For testing, select **Esc → Settings → Play mode → Zombie · Debug (5s)**. Each defense lasts five seconds on foot in the square. Bosses still spawn, but you can advance without defeating them. Driving between districts and boarding the helicopter work as usual.

Each run starts with **300 rounds total**: 50 loaded and 250 in reserve. Shoot a supply crate or press **F** next to one to open it. Crates return after **35 seconds** and drop either **100 rounds (80%)** or a **medkit that restores up to 35 HP (20%)**. Walk over the drop to pick it up. Reloading draws from your reserve instead of creating ammo.

After securing an area, press **F** beside a car and drive to the next marker. Stop and press **F** to exit. After the fifth defense, drive to Foundry Landing, get out, and press **F** next to the helicopter to evacuate. Death or a wreck restarts the current checkpoint. Switching out of Zombie mode ends the run and restores free roam.

## PvP · Cash Heist

Open **Esc → Settings → Play mode → PvP · Cash Heist**. Choose **Blue**, **Red**, or **Either team**. Click **Join** beside an open room, or **Create room** to host. Both teams have two slots. Public rooms appear in the list; use **Refresh rooms** to check for new ones. Private rooms require a six-character **Room ID**.

After connecting, select **Rifleman** or **Sniper** to deploy. The class panel returns during each 20-second respawn countdown. Your choice takes effect on respawn; if you skip it, you keep your previous class. The bar under the weapon name tracks the next grapple charge even when another weapon is equipped.

Press **Q** to cycle available weapons, or select directly:

- **1 — Primary**: Rifleman has a 50-round automatic rifle. Sniper has a five-round rifle dealing 75 HP per hit. Hip-fired sniper shots scatter 1–5° off center within the dashed ring. Hold right mouse to zoom and fire accurately. Left mouse fires; **R** reloads.
- **2 — Grapple**: Hold right mouse to grapple or tow the ATM. Each successful launch uses one charge. Recover one charge every eight seconds, up to two for Rifleman or one for Sniper.
- **3 — Rocket launcher**: Available with rocket ammunition. Left mouse fires an explosive projectile that damages nearby enemies and can push players, the ATM, grenades and loose cash. Keep your distance to avoid self-damage.

One minute after the host enters the match, six street boxes appear once, marked **+** in gold. Press **E** nearby for +100 HP (up to 200) or a rocket. Used boxes stay gone across deposits.

All players must connect to the **same running room server**. On a LAN, run `npm run dev` and share the **Network** URL Vite prints along with the room ID. `npm run preview` also runs the room endpoint. The server handles room IDs and connection setup; gameplay still uses direct WebRTC connections, which can fail on networks that block them.

Three green beams mark the unopened crates without revealing which one holds the cash. Check rooftops and the Ironworks station platform. Stay near a crate and hold **E** continuously for **eight seconds** to unlock it. When the cash is found, the crates and green beams disappear. A red beam and a red **$** on the map track the cash in real time for both teams, even when it is dropped. The ATM appears on the map as **A**. Only deposits score points.

The three courses rotate through **Old Quarter**, **Civic Center** and **Ironworks**. Try Marlow Avenue or the station rooftops, Belford Street or the elevated station approach, and Foundry Street or the train. Each round the host rolls a **25% chance** to put the ATM on a moving train roof instead. The ATM is revealed only when the cash is found.

Stand beside the ATM with the cash and hold **E** continuously for **eight seconds** to bank it. Everyone sees the countdown. Releasing **E** or moving out of range resets it. The first team to bank **three deposits** wins. Equip the grapple, aim at the ATM and **hold right mouse** to tow it, including off a train. Only one player can tow at a time. Walk, sprint or look around while towing; release to use other actions. Shots and explosions can knock the ATM loose, but cannot destroy it.

Press **G** to throw your grenade. Cash Heist replenishes it after **20 seconds** or immediately on respawn. A defeated player drops the cash and respawns **20 seconds later** on a clear street within **200 metres** of the death location. Anyone can pick up dropped cash with **E**.

## Zombie Multiplayer

Open **Esc → Settings → Play mode → Zombie Multiplayer**. The host picks **Last Light** or **Debug (5s)**, clicks **Create room**, then **Enter match**. Up to three guests click **Join** beside a public room or enter the ID for a private one. Everyone is on the same team. Downed teammates respawn near the current checkpoint.

The squad starts on foot. Each time a defense is cleared, the convoy unlocks for the trip to the next district or the extraction point. The host presses **F** near the convoy to board together and presses **F** at the destination to get everyone out. You cannot reboard during the next defense. After clearing all five districts, the host boards the helicopter to extract the squad.

Supplies work the same as in solo Last Light: each player begins with **50 rounds loaded and 250 in reserve**. Each defense adds one shared crate per additional survivor. Crates can be shot or opened with **F** by any survivor. Each crate drops either **100 rounds** or a **35 HP medkit**, then respawns after **35 seconds**. Drops go to the player who picks them up; an individual respawn does not refill ammunition. In the final round, watch the lock-on banner and slam countdown. The results screen shows each survivor's kills.

### Multiplayer on Vercel or another static host

The static deployment serves `dist/` and does not run the room endpoint configured in `vite.config.js`. PvP and Zombie Multiplayer use the same room server. Deploy the current server version to enable both modes:

1. Create a long-running Node.js web service on a host that supports WebSockets and provides a public HTTPS URL. Set its root to `three-js-gta` (or the repository root if it contains `package.json`), use `npm ci --omit=dev` to install, and `npm start` to run it. Run a **single instance** because rooms are stored in memory. The server uses the host's `PORT` (default `8787`); `GET /healthz` is its health check.
2. Set `PVP_ALLOWED_ORIGINS` on the room service to your public game origin, for example `https://your-game.vercel.app`. To allow multiple game domains, separate their origins with commas. Use exact origins without paths.
3. In Vercel, set `VITE_PVP_ROOM_SERVER_URL` for the relevant environments to the room service URL, for example `wss://your-room-service.example.com/pvp-rooms`. Redeploy the game: Vite reads this variable at build time. If preview deployments also use PvP, add their exact origins to the room service allowlist.

## Assets

The city layout, architecture, vehicles, characters, signage, textures, and interface artwork were created for this game. Engine sounds, effects, and Dusk FM music are synthesized with Web Audio. Three.js uses the MIT license; Barlow and Barlow Condensed use the SIL Open Font License. Their notices are included in [public/third-party-licenses.txt](public/third-party-licenses.txt).
