# Space Docking Simulator

A 3D space-docking game built with [Three.js](https://threejs.org/) (loaded from a
CDN, no build step / no npm required). Works as a static site — deploy to GitHub
Pages directly.

## Play

You pilot a spacecraft (two cylinders pointing forward: one carries the glass
canopy/cockpit, the other carries the docking port) and must dock with a space
station. Align **all six degrees of freedom** (X, Y, Z, pitch, yaw, roll) within
tolerance and ease in slowly. A cyan reticle on the canopy glass and a yellow
marker on the station help you line up: when they overlap, your docking port is
aligned.

Each run spawns the craft at a **random position and orientation** (all 6 DOF
random). Hitting the station hull (or the facade beside the port) or docking too
fast = mission failed.

### Desktop controls

- **R / F** – thrust forward / back
- **A / D** – strafe left / right
- **W / S** – thrust up / down
- **↑ / ↓** – pitch · **← / →** – yaw · **Q / E** – roll
- **T** – toggle stability assist (damps rotation)
- **Mouse** – look around the canopy
- **Backspace** – new random run

### Meta Quest 3S (VR)

Open the page in the Quest browser and press **ENTER VR** (bottom-left button).

- **Headset** – look around
- **Left stick** – move (strafe / forward-back)
- **Right stick** – yaw / pitch
- **Triggers** – up (right) / down (left)
- **Grips** – roll right (right) / left (left)
- **A (right)** – new random run

A 3D HUD panel inside the cockpit shows live 6-DOF alignment in VR.

## Files

- `index.html` – page, HUD/overlay UI, VR entry button
- `src/main.js` – the whole game (scene, spacecraft, station, physics, docking
  detection, collision/lose, WebXR VR)
