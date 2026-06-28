import * as THREE from 'https://unpkg.com/three@0.161.0/build/three.module.js';

// =====================================================================
//  SPACE DOCKING SIMULATOR
//  - Spacecraft: two cylinders pointing forward (+Z).
//    * Cockpit cylinder: glass hemisphere canopy at its front tip (player seat).
//    * Docking cylinder: docking port at its front tip (below & ahead of cockpit).
//  - 6 DOF keyboard control + mouse look + stability assist for rotation.
//  - Docking requires alignment within tolerance in all 6 DOF + low closing speed.
//  - Canopy reticle (points straight ahead) + station marker: visual alignment aid.
// =====================================================================

// ---------- Constants / config ----------
const CFG = {
    // Craft layout (local space, +Z forward, +Y up, +X right)
    // Two cylinders side-by-side (offset along X), both pointing +Z.
    // Cockpit cylinder front tip carries the glass canopy (player seat);
    // dock cylinder front tip carries the docking port, to the side of the
    // cockpit so it is visible through the side of the canopy glass.
    cockpitCyl:   { r: 0.6, len: 3.2, center: new THREE.Vector3(0, 0, -0.1) },
    dockCyl:      { r: 0.35, len: 2.4, center: new THREE.Vector3(1.05, 0, 0.3) },
    eyeLocal:     new THREE.Vector3(0, 0.05, 1.2),     // player eye (slightly behind the port tip, inside canopy)
    portLocal:    new THREE.Vector3(1.05, 0, 1.5),     // docking port tip (front of dock cyl)
    canopyR:      1.25,
    // Physics
    linAccel:     4.0,     // m/s^2 thrust
    angAccel:     0.6,     // rad/s^2 torque
    stabDamp:     1.8,     // angular damping rate when stability assist on
    maxAngVel:    1.2,
    // Docking tolerances
    posTol:       0.6,     // m per axis
    angTol:       0.06,    // rad (~3.4 deg) per axis
    maxDockSpeed: 0.6,     // m/s closing speed allowed at dock
    dockHoldTime: 0.8,     // seconds within tolerance to confirm
    // Marker
    markerDist:   0.3,     // distance from eye to station marker along forward at dock (places marker on the port-face plane, beside the port)
};

// ---------- Renderer / scene / camera ----------
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;   // WebXR (Meta Quest 3S) support
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x01030a);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 5000);
camera.rotation.order = 'YXZ';
let xrPresenting = false;     // true while a VR session is active
renderer.xr.addEventListener('sessionstart', () => { xrPresenting = true; });
renderer.xr.addEventListener('sessionend',   () => { xrPresenting = false; });

// ---------- Lights ----------
scene.add(new THREE.AmbientLight(0x404858, 1.0));
const sun = new THREE.DirectionalLight(0xfff2dd, 1.4);
sun.position.set(40, 30, 20);
scene.add(sun);
const fill = new THREE.DirectionalLight(0x4477aa, 0.5);
fill.position.set(-30, -10, -20);
scene.add(fill);

// ---------- Starfield ----------
function makeStars() {
    const g = new THREE.BufferGeometry();
    const n = 4000;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
        // random point on a large sphere
        const r = 800 + Math.random() * 1200;
        const u = Math.random() * 2 - 1;
        const t = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        pos[i*3]   = r * s * Math.cos(t);
        pos[i*3+1] = r * u;
        pos[i*3+2] = r * s * Math.sin(t);
        const b = 0.4 + Math.random() * 0.6;
        c.setHSL(0.55 + Math.random()*0.1, 0.3, b);
        col[i*3] = c.r; col[i*3+1] = c.g; col[i*3+2] = c.b;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: true, vertexColors: true, depthWrite: false });
    return new THREE.Points(g, m);
}
scene.add(makeStars());

// a distant planet for visual reference
const planet = new THREE.Mesh(
    new THREE.SphereGeometry(120, 32, 32),
    new THREE.MeshStandardMaterial({ color: 0x335577, emissive: 0x112233, roughness: 1 })
);
planet.position.set(-380, -120, -500);
scene.add(planet);

// =====================================================================
//  STATION
// =====================================================================
const station = new THREE.Group();
scene.add(station);

// Station body: a few modules
const stationMat = new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.6, roughness: 0.4 });
const panelMat = new THREE.MeshStandardMaterial({ color: 0x223a55, metalness: 0.3, roughness: 0.6, emissive: 0x081828 });

const core = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 7, 24), stationMat);
core.rotation.z = Math.PI / 2; // lay along X
station.add(core);

// end caps
for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), stationMat);
    cap.position.set(sx * 3.5, 0, 0);
    station.add(cap);
}

// solar panels
for (const sy of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 8), stationMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(0, sy * 2.2, 0);
    station.add(arm);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 6, 3), panelMat);
    panel.position.set(0, sy * 4.2, 0);
    station.add(panel);
}

// Docking module: a short recessed housing on the station facade. The port ring
// is small (~2x the marker diameter) and the alignment marker sits OUTSIDE the
// port, on the facade beside it.
const dockModuleMat = stationMat.clone();
dockModuleMat.side = THREE.DoubleSide;

// facade plate (the station hull around the port)
const facade = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.0, 0.18), stationMat);
facade.position.set(0, 0, 4.25);
station.add(facade);

// shallow port recess (a short open tube behind the port ring)
const recess = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 24, 1, true), dockModuleMat);
recess.rotation.x = Math.PI / 2;
recess.position.set(0, 0, 4.05);
station.add(recess);
// dark backplate inside the recess
const recessBack = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshStandardMaterial({ color: 0x0a0c10 }));
recessBack.position.set(0, 0, 3.8);
station.add(recessBack);

// Station docking port: on the facade. The port RING geometry faces +Z (outward,
// toward the approaching craft). The port FRAME used for alignment math has +Z
// pointing INWARD (the direction the craft travels to dock), so a correctly-docked
// craft has IDENTITY relative rotation -> 6-DOF errors measured from 0.
const stationPortLocal = new THREE.Vector3(0, 0, 4.4); // port center in station-local
const stationPortQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), Math.PI); // +Z -> -Z (inward)

const portRingMat = new THREE.MeshStandardMaterial({ color: 0xddddee, metalness: 0.7, roughness: 0.3, emissive: 0x223344 });
// small port ring (~2x the marker diameter); marker sits outside it on the facade
const portRing = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.08, 16, 32), portRingMat);
portRing.position.copy(stationPortLocal);
station.add(portRing);

// inner guide ring (guide lights)
const guideMat = new THREE.MeshStandardMaterial({ color: 0x66ffcc, emissive: 0x33ffaa, emissiveIntensity: 1.2 });
const guideRing = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.03, 12, 32), guideMat);
guideRing.position.copy(stationPortLocal);
station.add(guideRing);

// ---------- Station alignment marker ----------
// Placed so that when the craft is perfectly docked, the player's forward ray
// (from eye through the canopy reticle) passes through this marker.
// Derived from the docking-target transform (see CFG.markerDist).
// At a perfect dock the craft orientation equals the station port frame (identity
// relative rotation), so Qt = stationPortQuat.
const Qt = stationPortQuat.clone();
// eye world at dock = portPos + Qt * (eyeLocal - portLocal)
const eyeDockOffset = CFG.eyeLocal.clone().sub(CFG.portLocal);
const eyeDockWorld = stationPortLocal.clone().add(eyeDockOffset.clone().applyQuaternion(Qt));
// forward at dock = Qt * +Z
const fwdDock = new THREE.Vector3(0,0,1).applyQuaternion(Qt);
const markerWorld = eyeDockWorld.clone().add(fwdDock.clone().multiplyScalar(CFG.markerDist));
// attach to station (station is at origin/identity here, but be safe)
const stationMarkerLocal = station.worldToLocal(markerWorld.clone());

const markerMat = new THREE.MeshStandardMaterial({ color: 0xffee44, emissive: 0xffcc11, emissiveIntensity: 1.4, side: THREE.DoubleSide });
const stationMarker = new THREE.Group();
// a bold cross + ring so it reads from far away (diameter ~0.5; port is ~2x this)
const mRing = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.045, 10, 24), markerMat);
stationMarker.add(mRing);
for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), markerMat);
    bar.rotation.z = i * Math.PI / 2;
    bar.position.set(Math.cos(i*Math.PI/2)*0.42, Math.sin(i*Math.PI/2)*0.42, 0);
    stationMarker.add(bar);
}
// center dot
const mDot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 12), markerMat);
stationMarker.add(mDot);
// face the marker toward the approaching craft (normal = +Z station local = toward eye)
stationMarker.position.copy(stationMarkerLocal);
stationMarker.rotation.y = 0; // face +Z (toward the player who sits at +Z outside the port)
station.add(stationMarker);

// place station in the world, facing the incoming craft
station.position.set(0, 0, 0);
station.updateMatrixWorld(true);

// =====================================================================
//  SPACECRAFT
// =====================================================================
const craft = new THREE.Group();
scene.add(craft);

const hullMat = new THREE.MeshStandardMaterial({ color: 0xb9b9c2, metalness: 0.55, roughness: 0.45 });
const accentMat = new THREE.MeshStandardMaterial({ color: 0xcc4422, metalness: 0.4, roughness: 0.5 });

// helper: cylinder along Z
function cylAlongZ(rTop, rBot, len, mat, center) {
    const g = new THREE.CylinderGeometry(rTop, rBot, len, 24);
    g.rotateX(Math.PI / 2); // Y-axis -> Z-axis
    const m = new THREE.Mesh(g, mat);
    m.position.copy(center);
    return m;
}

// Cockpit cylinder (rear, longer)
const cockpitCyl = cylAlongZ(CFG.cockpitCyl.r, CFG.cockpitCyl.r * 0.85, CFG.cockpitCyl.len, hullMat, CFG.cockpitCyl.center);
craft.add(cockpitCyl);
// accent stripe
const stripe = cylAlongZ(CFG.cockpitCyl.r * 1.01, CFG.cockpitCyl.r * 1.01, 0.3, accentMat, new THREE.Vector3(0,0,-0.6));
craft.add(stripe);

// Docking cylinder (front, lower) -- the second cylinder, pointing same direction (+Z)
const dockCyl = cylAlongZ(CFG.dockCyl.r, CFG.dockCyl.r, CFG.dockCyl.len, hullMat, CFG.dockCyl.center);
craft.add(dockCyl);
// connecting strut between the two side-by-side cylinders
const strut = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), hullMat);
strut.position.set(0.5, 0, 0.2);
craft.add(strut);

// engine nozzles at the rear of cockpit cylinder
const rearZ = CFG.cockpitCyl.center.z - CFG.cockpitCyl.len / 2 - 0.2;
for (const sx of [-0.3, 0.3]) {
    const noz = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.22, 0.4, 12),
        new THREE.MeshStandardMaterial({ color: 0x222226, metalness: 0.8, roughness: 0.3 })
    );
    noz.rotation.x = Math.PI / 2;
    noz.position.set(sx, 0, rearZ);
    craft.add(noz);
}

// Glass hemisphere canopy at the front tip of the cockpit cylinder
const canopyBase = CFG.cockpitCyl.center.clone().add(new THREE.Vector3(0, 0, CFG.cockpitCyl.len / 2));
const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(CFG.canopyR, 32, 24, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshPhysicalMaterial({
        color: 0x88ccff, metalness: 0, roughness: 0.05,
        transmission: 0.92, transparent: true, opacity: 0.35,
        side: THREE.DoubleSide, ior: 1.2, thickness: 0.2,
        clearcoat: 1, clearcoatRoughness: 0.05,
    })
);
canopy.position.copy(canopyBase);
canopy.rotation.x = -Math.PI / 2; // dome opens toward +Z
craft.add(canopy);

// canopy frame ring (lies in XY plane = the base rim of the hemisphere, normal +Z)
const frame = new THREE.Mesh(
    new THREE.TorusGeometry(CFG.canopyR, 0.05, 10, 32),
    new THREE.MeshStandardMaterial({ color: 0x55555a, metalness: 0.7, roughness: 0.4 })
);
frame.position.copy(canopyBase);
craft.add(frame);

// cockpit interior (simple seat / console so rear view isn't empty)
const interior = new THREE.Group();
const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: 0x222230 }));
seat.position.set(0, -0.25, -0.1);
interior.add(seat);
const console = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.4), new THREE.MeshStandardMaterial({ color: 0x112233, emissive: 0x0a1a2a }));
console.position.set(0, -0.1, 0.35);
interior.add(console);
interior.position.copy(CFG.eyeLocal).add(new THREE.Vector3(0, -0.2, -0.3));
craft.add(interior);

// Docking port at the front tip of the docking cylinder (visible through the
// lower-forward canopy glass). Bright/emissive so the player can spot it.
const craftPort = new THREE.Group();
craftPort.position.copy(CFG.portLocal);
const cpMat = new THREE.MeshStandardMaterial({ color: 0xffcc55, emissive: 0xff8800, emissiveIntensity: 0.8, metalness: 0.5, roughness: 0.4 });
const cpRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.06, 12, 24), cpMat);
craftPort.add(cpRing);
const cpProbe = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.45, 12),
    cpMat
);
cpProbe.rotation.x = Math.PI / 2; // cone tip points +Z (forward)
cpProbe.position.z = 0.27;
craftPort.add(cpProbe);
// small guide lights around the port
for (let i = 0; i < 4; i++) {
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), cpMat);
    const a = i * Math.PI / 2;
    led.position.set(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0);
    craftPort.add(led);
}
craft.add(craftPort);

// ---------- Cockpit reticle (marker on the glass, points straight ahead) ----------
// Fixed to the craft at eye + forward*canopyR, facing the player.
// Cockpit reticle: a HUD-style mark on the canopy glass pointing straight ahead.
// Rendered with depth test/write disabled so it never clips into the station or
// hides behind the station marker -- it always draws on top, like a gunsight.
const reticle = new THREE.Group();
const retMat = new THREE.MeshBasicMaterial({ color: 0x55ffee, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
const retRing = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.16, 24), retMat);
retRing.renderOrder = 999;
reticle.add(retRing);
// crosshair ticks
for (let i = 0; i < 4; i++) {
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.12), retMat);
    tick.position.set(Math.cos(i*Math.PI/2)*0.22, Math.sin(i*Math.PI/2)*0.22, 0);
    tick.rotation.z = i*Math.PI/2;
    tick.renderOrder = 999;
    reticle.add(tick);
}
// center dot
const dot = new THREE.Mesh(new THREE.CircleGeometry(0.02, 12), retMat);
dot.renderOrder = 999;
reticle.add(dot);
reticle.renderOrder = 999;
// place on the glass, facing the eye (-Z)
reticle.position.copy(CFG.eyeLocal).add(new THREE.Vector3(0, 0, CFG.canopyR - 0.02));
reticle.rotation.y = Math.PI; // face -Z (toward eye)
craft.add(reticle);

// Camera sits on a "head" group at the eye. In desktop mode the head/camera is
// rotated by the mouse; in VR the headset pose drives the camera (relative to
// the head, so the player's viewpoint stays at the cockpit eye).
const head = new THREE.Group();
head.position.copy(CFG.eyeLocal);
craft.add(head);
head.add(camera);
camera.position.set(0, 0, 0);

// =====================================================================
//  CONTROL / INPUT
// =====================================================================
const keys = {};
window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'KeyT') { stabilityAssist = !stabilityAssist; }
    if (e.code === 'Backspace') { resetCraft(); }
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

// Mouse look (pointer lock)
let lookYaw = 0, lookPitch = 0;
let pointerLocked = false;
renderer.domElement.addEventListener('click', () => {
    if (!pointerLocked) renderer.domElement.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
    pointerLocked = (document.pointerLockElement === renderer.domElement);
});
document.addEventListener('mousemove', (e) => {
    if (!pointerLocked) return;
    const sens = 0.0022;
    lookYaw   -= e.movementX * sens;
    lookPitch -= e.movementY * sens;
    const lim = Math.PI / 2 - 0.05;
    lookPitch = Math.max(-lim, Math.min(lim, lookPitch));
    lookYaw   = Math.max(-Math.PI, Math.min(Math.PI, lookYaw));
});

// =====================================================================
//  PHYSICS / GAME STATE
// =====================================================================
let stabilityAssist = true;
const linVel = new THREE.Vector3();   // world space
const angVel = new THREE.Vector3();   // craft local space
let docked = false;
let dockHoldTimer = 0;
let gameState = 'playing';            // 'playing' | 'won' | 'lost'
let loseReason = '';

// Random spawn: random position on a sphere shell around the station, plus a
// fully random orientation (all 6 DOF random). The player must reorient and fly in.
function randomSpawn() {
    // random direction
    const u = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const dist = 26 + Math.random() * 16;   // 26..42 m from station
    const pos = new THREE.Vector3(s * Math.cos(t) * dist, u * dist, s * Math.sin(t) * dist);
    // random quaternion (uniform)
    const quat = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        (Math.random() * 2 - 1) * Math.PI,
        (Math.random() * 2 - 1) * Math.PI,
        (Math.random() * 2 - 1) * Math.PI,
        'YXZ'
    ));
    return { pos, quat };
}

function resetCraft() {
    const sp = randomSpawn();
    craft.position.copy(sp.pos);
    craft.quaternion.copy(sp.quat);
    linVel.set(0,0,0);
    angVel.set(0,0,0);
    docked = false;
    dockHoldTimer = 0;
    gameState = 'playing';
    loseReason = '';
    lookYaw = 0; lookPitch = 0;
    try { hideGameOver(); } catch (e) { /* overlay not created yet (initial call) */ }
}
resetCraft();
craft.updateMatrixWorld(true);

// =====================================================================
//  DOCKING DETECTION
// =====================================================================

// reusable temporaries
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();

// Returns {x,y,z, pitch,yaw, roll, speed} relative errors in station-port local frame
function computeAlignment() {
    craft.updateMatrixWorld(true);
    station.updateMatrixWorld(true);

    // world transforms of the two ports
    const cpWorld = new THREE.Vector3().copy(CFG.portLocal).applyMatrix4(craft.matrixWorld);
    const spWorld = new THREE.Vector3().copy(stationPortLocal).applyMatrix4(station.matrixWorld);

    // craft port world quaternion
    const cpQuat = new THREE.Quaternion().multiplyQuaternions(craft.quaternion, new THREE.Quaternion()); // portLocalQuat = identity
    // station port world quaternion
    const spQuat = station.quaternion.clone().multiply(stationPortQuat);

    // relative position in station-port local frame
    const dPosWorld = cpWorld.clone().sub(spWorld);
    const dPosLocal = dPosWorld.clone().applyQuaternion(spQuat.clone().invert());

    // relative rotation: q_rel = spQuat^-1 * cpQuat  (craft port relative to station port)
    const qRel = cpQuat.clone().premultiply(spQuat.clone().invert());
    // We want the rotation that takes station-port frame to craft-port frame.
    // Express as euler in station-port local axes (YXZ: yaw, pitch, roll about Y,X,Z)
    _e.setFromQuaternion(qRel, 'YXZ');

    // closing speed: component of relative velocity along approach axis
    // approach axis (station local +Z outward) world:
    const approachAxis = new THREE.Vector3(0,0,1).applyQuaternion(spQuat);
    const closingSpeed = Math.abs(linVel.dot(approachAxis));

    return {
        x: dPosLocal.x, y: dPosLocal.y, z: dPosLocal.z,
        yaw: _e.y, pitch: _e.x, roll: _e.z,
        dist: dPosWorld.length(),
        speed: closingSpeed,
    };
}

// =====================================================================
//  COLLISION / LOSE DETECTION
// =====================================================================
// Station collision spheres (body parts the craft must NOT touch). The docking
// port area (facade) is handled separately so an aligned approach is allowed.
const STATION_COLLIDERS = [
    { c: new THREE.Vector3(0, 0, 0),    r: 2.5 },   // core
    { c: new THREE.Vector3(-3.5, 0, 0), r: 2.3 },   // left end cap
    { c: new THREE.Vector3(3.5, 0, 0),  r: 2.3 },   // right end cap
    { c: new THREE.Vector3(0, 4.2, 0),  r: 3.3 },   // upper solar panel
    { c: new THREE.Vector3(0, -4.2, 0), r: 3.3 },   // lower solar panel
];
const CRAFT_RADIUS = 1.3;            // approximate craft collision radius
const FACADE_CENTER = new THREE.Vector3(0, 0, 4.0);
const FACADE_R = 1.7;                // facade collider (exempt when aligned to port)
const PORT_HOLE_R = 0.6;             // aligned approach allowed within this radius of the port
const HARD_DOCK_SPEED = 1.6;         // hitting the port faster than this = crash

// Returns 'ok' | 'crash' with a reason. Uses the craft's docking-port world
// position as the contact point (the part that reaches the station first).
function checkCollision(al) {
    craft.updateMatrixWorld(true);
    station.updateMatrixWorld(true);

    // craft port world position (the nose) and craft center
    const cpWorld = new THREE.Vector3().copy(CFG.portLocal).applyMatrix4(craft.matrixWorld);
    const craftCenter = new THREE.Vector3().setFromMatrixPosition(craft.matrixWorld);

    // 1) Body colliders (core, caps, panels) -- any contact = crash
    for (const col of STATION_COLLIDERS) {
        const cw = col.c.clone().applyMatrix4(station.matrixWorld);
        if (craftCenter.distanceTo(cw) < col.r + CRAFT_RADIUS) return { res: 'crash', reason: 'Collided with the station hull.' };
        if (cpWorld.distanceTo(cw) < col.r + 0.3) return { res: 'crash', reason: 'Collided with the station hull.' };
    }

    // 2) Facade / port area. The craft's nose reaches the facade plane around
    //    z ~= stationPortLocal.z. Decide based on alignment:
    const spWorld = new THREE.Vector3().copy(stationPortLocal).applyMatrix4(station.matrixWorld);
    const distToPort = cpWorld.distanceTo(spWorld);

    // distance from the nose to the facade plane along the approach axis
    const spQuat = station.quaternion.clone().multiply(stationPortQuat);
    const approachAxis = new THREE.Vector3(0,0,1).applyQuaternion(spQuat); // inward
    const along = cpWorld.clone().sub(spWorld).dot(approachAxis);          // <0 means nose has reached/passed the port plane

    // Only treat it as a port-area contact when the nose is actually CLOSE to the
    // port AND at/past the port plane. (Otherwise a craft far away on the far side
    // of the station would falsely trigger this.)
    const REACH = 0.4;
    if (distToPort < 1.5 && along > -REACH) {
        // nose is at the port plane -- this is a docking attempt
        const lateral = Math.sqrt(Math.max(0, distToPort * distToPort - along * along));
        const aligned = lateral < PORT_HOLE_R && Math.abs(al.pitch) < 0.25 && Math.abs(al.yaw) < 0.25 && Math.abs(al.roll) < 0.25;
        if (!aligned) {
            return { res: 'crash', reason: 'Slammed into the station beside the docking port.' };
        }
        // aligned contact: too fast = crash, otherwise let the docking logic handle it
        if (al.speed > HARD_DOCK_SPEED) {
            return { res: 'crash', reason: `Docked too fast (${al.speed.toFixed(2)} m/s).` };
        }
    }
    return { res: 'ok' };
}

// =====================================================================
//  HUD
// =====================================================================
const statusEl = document.getElementById('status');
const velEl = document.getElementById('vel');
const distEl = document.getElementById('dist');
const barsEl = document.getElementById('bars');

const barDefs = [
    { key: 'x',    label: 'X pos',    tol: CFG.posTol, unit: 'm'  },
    { key: 'y',    label: 'Y pos',    tol: CFG.posTol, unit: 'm'  },
    { key: 'z',    label: 'Z pos',    tol: CFG.posTol, unit: 'm'  },
    { key: 'pitch',label: 'Pitch',    tol: CFG.angTol, unit: 'rad'},
    { key: 'yaw',  label: 'Yaw',      tol: CFG.angTol, unit: 'rad'},
    { key: 'roll', label: 'Roll',     tol: CFG.angTol, unit: 'rad'},
];
// build bar DOM
const barEls = {};
barDefs.forEach(b => {
    const row = document.createElement('div'); row.className = 'bar-row';
    row.innerHTML = `
        <span class="bar-label">${b.label}</span>
        <span class="bar-track"><span class="bar-center"></span><span class="bar-fill"></span></span>
        <span class="bar-val"></span>`;
    barsEl.appendChild(row);
    barEls[b.key] = { fill: row.querySelector('.bar-fill'), val: row.querySelector('.bar-val') };
});

function fmt(n, u) { return (n>=0?'+':'') + n.toFixed(2) + ' ' + u; }

function updateHUD(al) {
    // store for the VR 3D HUD
    al._allOk = ['x','y','z','pitch','yaw','roll'].every(k => Math.abs(al[k]) <= (k==='x'||k==='y'||k==='z' ? CFG.posTol : CFG.angTol));
    lastAlignForHUD = al;
    // bars
    let allOk = true;
    barDefs.forEach(b => {
        const v = al[b.key];
        const ratio = Math.max(-1, Math.min(1, v / b.tol)); // -1..1
        const ok = Math.abs(v) <= b.tol;
        if (!ok) allOk = false;
        const el = barEls[b.key];
        // fill from center outward
        const w = Math.abs(ratio) * 50;
        if (ratio >= 0) { el.fill.style.left = '50%'; el.fill.style.right = 'auto'; el.fill.style.width = w + '%'; }
        else            { el.fill.style.right = '50%'; el.fill.style.left = 'auto'; el.fill.style.width = w + '%'; }
        el.fill.className = 'bar-fill' + (ok ? '' : ' bad');
        el.val.textContent = fmt(v, b.unit);
    });

    velEl.textContent = `Speed: ${linVel.length().toFixed(2)} m/s  |  Closing: ${al.speed.toFixed(2)} m/s`;
    distEl.textContent = `Port distance: ${al.dist.toFixed(2)} m`;

    const speedOk = al.speed <= CFG.maxDockSpeed;
    if (gameState === 'lost') {
        statusEl.textContent = 'CRASHED: ' + loseReason;
        statusEl.className = 'bad';
        showGameOver(false, loseReason);
    } else if (gameState === 'won' || docked) {
        statusEl.textContent = 'DOCKING CONFIRMED';
        statusEl.className = 'ok';
        showGameOver(true, '');
    } else if (allOk && speedOk) {
        statusEl.textContent = `HOLD... (${(dockHoldTimer).toFixed(1)}/${CFG.dockHoldTime}s)`;
        statusEl.className = 'warn';
    } else if (allOk) {
        statusEl.textContent = 'ALIGNED - APPROACH SLOWLY';
        statusEl.className = 'warn';
    } else {
        statusEl.textContent = 'SEEKING DOCK';
        statusEl.className = 'bad';
    }
}

// ---------- Game-over overlay ----------
const gameOverEl = document.createElement('div');
gameOverEl.id = 'gameover';
gameOverEl.style.cssText = 'position:fixed;inset:0;display:none;align-items:center;justify-content:center;z-index:40;pointer-events:none;';
gameOverEl.innerHTML = `
    <div style="background:rgba(0,15,12,0.85);border:2px solid #2a6;border-radius:12px;padding:30px 44px;text-align:center;max-width:440px;">
        <div id="go-title" style="font-size:26px;font-weight:bold;margin-bottom:10px;"></div>
        <div id="go-msg" style="color:#cfe;font-size:14px;line-height:1.6;margin-bottom:16px;"></div>
        <div style="color:#8fd;font-size:12px;">Press <kbd style="background:#0a2a22;border:1px solid #2a6;border-radius:3px;padding:1px 6px;color:#8fd;">Backspace</kbd> for a new random run</div>
    </div>`;
document.body.appendChild(gameOverEl);
const goTitle = gameOverEl.querySelector('#go-title');
const goMsg = gameOverEl.querySelector('#go-msg');
function showGameOver(won, reason) {
    if (won) {
        goTitle.textContent = 'DOCKING SUCCESSFUL';
        goTitle.style.color = '#5f5';
        goMsg.textContent = 'You aligned all 6 degrees of freedom and docked safely. Well done, pilot.';
    } else {
        goTitle.textContent = 'MISSION FAILED';
        goTitle.style.color = '#f55';
        goMsg.textContent = reason || 'Your spacecraft was destroyed.';
    }
    gameOverEl.style.display = 'flex';
}
function hideGameOver() { gameOverEl.style.display = 'none'; }

// =====================================================================
//  GAME LOOP
// =====================================================================
const clock = new THREE.Clock();

function readTranslation() {
    const t = new THREE.Vector3();
    // W/S = thrust up/down (Y), R/F = forward/back (Z) -- swapped for intuitiveness.
    if (keys['KeyW']) t.y += 1;
    if (keys['KeyS']) t.y -= 1;
    // Note: the camera looks along +Z with +Y up, so the player's right is -X.
    if (keys['KeyD']) t.x -= 1;
    if (keys['KeyA']) t.x += 1;
    if (keys['KeyR']) t.z += 1;
    if (keys['KeyF']) t.z -= 1;
    // merge VR controller input (analog, same sign convention)
    t.x += vrInput.translate.x;
    t.y += vrInput.translate.y;
    t.z += vrInput.translate.z;
    if (t.lengthSq() > 1) t.normalize();
    t.multiplyScalar(CFG.linAccel);
    return t; // craft local
}

function readRotation() {
    // returns desired angular acceleration in craft local
    const a = new THREE.Vector3();
    // pitch (about X): ArrowUp = nose up
    if (keys['ArrowUp'])   a.x -= 1;
    if (keys['ArrowDown']) a.x += 1;
    // yaw (about Y): ArrowRight = nose right (player's right is -X, so negative yaw)
    if (keys['ArrowRight']) a.y -= 1;
    if (keys['ArrowLeft'])  a.y += 1;
    // roll (about Z): E = roll right
    if (keys['KeyE']) a.z += 1;
    if (keys['KeyQ']) a.z -= 1;
    // merge VR controller input
    a.x += vrInput.rotate.x;
    a.y += vrInput.rotate.y;
    a.z += vrInput.rotate.z;
    if (a.lengthSq() > 1) a.normalize();
    a.multiplyScalar(CFG.angAccel);
    return a;
}

function update(dt) {
    if (gameState !== 'playing') {
        // frozen after win/loss; allow reset via Backspace (handled in key handler)
        return;
    }
    if (docked) {
        // gently hold position; allow release by thrusting
        if (keys['KeyS'] || keys['KeyW'] || keys['KeyA'] || keys['KeyD'] || keys['KeyR'] || keys['KeyF']) {
            docked = false;
            dockHoldTimer = 0;
        } else {
            // snap to perfect dock and zero motion
            linVel.set(0,0,0); angVel.set(0,0,0);
            const target = dockTargetTransform();
            craft.position.lerp(target.pos, Math.min(1, dt * 4));
            craft.quaternion.slerp(target.quat, Math.min(1, dt * 4));
        }
        return;
    }

    // --- translation ---
    const thrustLocal = readTranslation();
    const thrustWorld = thrustLocal.clone().applyQuaternion(craft.quaternion);
    linVel.addScaledVector(thrustWorld, dt);

    // --- rotation ---
    const torque = readRotation();
    angVel.addScaledVector(torque, dt);

    // stability assist: damp angular velocity when no rotation input
    const rotInput = torque.lengthSq() > 0;
    if (stabilityAssist) {
        const damp = rotInput ? 0.15 : CFG.stabDamp; // light damp even while rotating, strong when idle
        angVel.multiplyScalar(Math.exp(-damp * dt));
    }
    // clamp angular velocity
    if (angVel.length() > CFG.maxAngVel) angVel.setLength(CFG.maxAngVel);

    // --- integrate ---
    craft.position.addScaledVector(linVel, dt);

    // integrate quaternion from local angular velocity
    const w = angVel.clone();
    const half = w.clone().multiplyScalar(dt * 0.5);
    const dq = new THREE.Quaternion(half.x, half.y, half.z, 1).normalize();
    craft.quaternion.multiply(dq).normalize();

    // --- docking + collision check ---
    const al = computeAlignment();

    // collision / crash detection (hitting the station body or docking too fast)
    const col = checkCollision(al);
    if (col.res === 'crash') {
        gameState = 'lost';
        loseReason = col.reason;
        linVel.set(0,0,0); angVel.set(0,0,0);
        updateHUD(al);
        return;
    }

    const posOk = ['x','y','z'].every(k => Math.abs(al[k]) <= CFG.posTol);
    const rotOk = ['pitch','yaw','roll'].every(k => Math.abs(al[k]) <= CFG.angTol);
    const speedOk = al.speed <= CFG.maxDockSpeed;
    if (posOk && rotOk && speedOk) {
        dockHoldTimer += dt;
        if (dockHoldTimer >= CFG.dockHoldTime) {
            docked = true;
            gameState = 'won';
        }
    } else {
        dockHoldTimer = Math.max(0, dockHoldTimer - dt * 2);
    }
    updateHUD(al);
}

// The perfect docking transform for the craft: craft port coincident with the
// station port frame (identity relative rotation). The craft orientation equals
// the station port frame orientation.
function dockTargetTransform() {
    const spWorld = new THREE.Vector3().copy(stationPortLocal).applyMatrix4(station.matrixWorld);
    const spQuat = station.quaternion.clone().multiply(stationPortQuat);
    const qt = spQuat.clone();
    // craftOrigin = spWorld - qt * portLocal
    const origin = spWorld.clone().sub(CFG.portLocal.clone().applyQuaternion(qt));
    return { pos: origin, quat: qt };
}

function applyCameraLook() {
    // In VR the headset drives the camera; only apply mouse-look on desktop.
    if (xrPresenting) return;
    head.rotation.set(lookPitch, Math.PI + lookYaw, 0, 'YXZ');
}

function animate() {
    const dt = Math.min(0.05, clock.getDelta());
    updateVRInput();
    update(dt);
    applyCameraLook();
    updateVRHUD();
    // subtle marker pulse
    const p = 0.7 + 0.3 * Math.sin(performance.now() * 0.004);
    markerMat.emissiveIntensity = 1.0 + p;
    guideMat.emissiveIntensity = 0.8 + p;
    renderer.render(scene, camera);
}
// Use setAnimationLoop so rendering also drives the WebXR session (required for VR).
renderer.setAnimationLoop(animate);

// =====================================================================
//  WEBXR (Meta Quest 3S) -- headset look + controller control + 3D HUD
// =====================================================================

// --- VR entry button (only if the browser/device supports immersive-vr) ---
const vrBtn = document.createElement('button');
vrBtn.textContent = 'ENTER VR';
vrBtn.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:30;padding:10px 16px;font:inherit;font-size:14px;background:#0a2a22;color:#5fd;border:1px solid #2a6;border-radius:6px;cursor:pointer;display:none;';
document.body.appendChild(vrBtn);

if (navigator.xr) {
    navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
        if (supported) vrBtn.style.display = 'block';
    }).catch(() => {});
}

vrBtn.addEventListener('click', async () => {
    if (renderer.xr.isPresenting) {
        renderer.xr.endSession();
        return;
    }
    try {
        const session = await navigator.xr.requestSession('immersive-vr', {
            optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
        renderer.xr.setReferenceSpaceType('local-floor');
        await renderer.xr.setSession(session);
        overlay.classList.add('hidden');
    } catch (e) {
        alert('Could not start VR: ' + e.message);
    }
});

// --- Controllers ---
const controller0 = renderer.xr.getController(0);
const controller1 = renderer.xr.getController(1);
const ctrlGrip0 = renderer.xr.getControllerGrip(0);
const ctrlGrip1 = renderer.xr.getControllerGrip(1);
scene.add(controller0, controller1, ctrlGrip0, ctrlGrip1);

// simple ray / pointer mesh for each controller so the player sees their hands
function makeControllerMesh() {
    const g = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.14, 12),
        new THREE.MeshStandardMaterial({ color: 0x222230, metalness: 0.6, roughness: 0.4 }));
    handle.rotation.x = Math.PI / 2;
    g.add(handle);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0x55ffee, emissive: 0x22ccaa, emissiveIntensity: 0.8 }));
    tip.position.z = 0.08;
    g.add(tip);
    return g;
}
ctrlGrip0.add(makeControllerMesh());
ctrlGrip1.add(makeControllerMesh());

// controller state (polled each frame)
const ctrlState = {
    left:  { stickX: 0, stickY: 0, trigger: 0, squeeze: 0, a: false, b: false },
    right: { stickX: 0, stickY: 0, trigger: 0, squeeze: 0, a: false, b: false },
};

function pollController(src, handedness) {
    const gp = src.gamepad;
    const out = ctrlState[handedness];
    if (!gp) return;
    // axes: [0]=thumbstick X, [1]=thumbstick Y (up = negative)
    out.stickX = gp.axes[0] || 0;
    out.stickY = gp.axes[1] || 0;
    // buttons: 0=trigger, 1=squeeze, 4/5 = A/B (or X/Y)
    out.trigger = gp.buttons[0] ? (gp.buttons[0].value || 0) : 0;
    out.squeeze = gp.buttons[1] ? (gp.buttons[1].value || 0) : 0;
    out.a = gp.buttons[4] ? gp.buttons[4].pressed : false;
    out.b = gp.buttons[5] ? gp.buttons[5].pressed : false;
}

function onSourcesUpdate() {
    const session = renderer.xr.getSession();
    if (!session) return;
    for (const src of session.inputSources) {
        if (!src.handedness || src.handedness === 'none') continue;
        pollController(src, src.handedness);
    }
}
renderer.xr.addEventListener('sessionstart', () => {
    const session = renderer.xr.getSession();
    session.addEventListener('inputsourceschange', onSourcesUpdate);
    // poll every frame via the animation loop (updateVRInput)
});

// Merge controller input into the same control model as the keyboard.
// Mapping (Quest Touch controllers):
//   Left stick  X -> strafe,  Y -> forward/back
//   Right stick X -> yaw,     Y -> pitch
//   Right trigger -> thrust up,  Left trigger -> thrust down
//   Right squeeze -> roll right, Left squeeze -> roll left
//   A button (right) -> reset (new run)
function updateVRInput() {
    if (!xrPresenting) return;
    onSourcesUpdate(); // refresh gamepad state
    const L = ctrlState.left, R = ctrlState.right;
    // dead-zone
    const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
    vrInput.translate.x = -dz(L.stickX);   // player's right is -X
    vrInput.translate.z = -dz(L.stickY);   // stick up (negative) -> forward (+Z)
    vrInput.translate.y = (R.trigger) - (L.trigger);
    vrInput.rotate.y = -dz(R.stickX);      // yaw right
    vrInput.rotate.x = dz(R.stickY);       // stick up -> pitch up
    vrInput.rotate.z = (R.squeeze) - (L.squeeze); // roll
    if (R.a) { resetCraft(); }
}
const vrInput = { translate: new THREE.Vector3(), rotate: new THREE.Vector3() };

// --- 3D HUD panel (visible in VR, attached to the head) ---
const hudCanvas = document.createElement('canvas');
hudCanvas.width = 512; hudCanvas.height = 256;
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
const hudMat = new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, side: THREE.DoubleSide, depthTest: false, depthWrite: false });
const hudPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), hudMat);
hudPanel.renderOrder = 998;
hudPanel.position.set(0, -0.45, 0.6);
hudPanel.rotation.x = 0.35;
head.add(hudPanel);

let lastAlignForHUD = null;
function updateVRHUD() {
    if (!xrPresenting) { hudPanel.visible = false; return; }
    hudPanel.visible = true;
    if (!lastAlignForHUD) return;
    const al = lastAlignForHUD;
    const ctx = hudCtx;
    ctx.clearRect(0, 0, 512, 256);
    ctx.fillStyle = 'rgba(0,20,15,0.6)'; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#2a6'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 508, 252);
    ctx.fillStyle = '#5fd'; ctx.font = 'bold 26px monospace'; ctx.textAlign = 'left';
    let title = 'SEEKING DOCK', col = '#f55';
    if (gameState === 'won') { title = 'DOCKED!'; col = '#5f5'; }
    else if (gameState === 'lost') { title = 'CRASHED'; col = '#f55'; }
    else if (al._allOk && al.speed <= CFG.maxDockSpeed) { title = 'HOLD...'; col = '#fc5'; }
    else if (al._allOk) { title = 'ALIGNED - GO SLOW'; col = '#fc5'; }
    ctx.fillStyle = col; ctx.fillText(title, 16, 36);
    ctx.fillStyle = '#cfe'; ctx.font = '18px monospace';
    ctx.fillText(`Dist ${al.dist.toFixed(2)}m  Spd ${al.speed.toFixed(2)}m/s`, 16, 64);
    // 6 bars
    const defs = [
        ['X', al.x, CFG.posTol], ['Y', al.y, CFG.posTol], ['Z', al.z, CFG.posTol],
        ['PIT', al.pitch, CFG.angTol], ['YAW', al.yaw, CFG.angTol], ['ROL', al.roll, CFG.angTol],
    ];
    defs.forEach((d, i) => {
        const x = 16 + i * 82, y = 90;
        ctx.fillStyle = '#8fd'; ctx.font = '14px monospace'; ctx.textAlign = 'center';
        ctx.fillText(d[0], x + 33, y);
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(x, y + 6, 66, 14);
        const ratio = Math.max(-1, Math.min(1, d[1] / d[2]));
        const ok = Math.abs(d[1]) <= d[2];
        ctx.fillStyle = ok ? '#3f6' : '#f55';
        const w = Math.abs(ratio) * 33;
        if (ratio >= 0) ctx.fillRect(x + 33, y + 6, w, 14);
        else ctx.fillRect(x + 33 - w, y + 6, w, 14);
        ctx.strokeStyle = '#2a6'; ctx.strokeRect(x, y + 6, 66, 14);
        ctx.fillStyle = ok ? '#5f5' : '#f88'; ctx.font = '12px monospace';
        ctx.fillText(d[1].toFixed(2), x + 33, y + 36);
    });
    ctx.fillStyle = '#6a8'; ctx.font = '13px monospace'; ctx.textAlign = 'left';
    ctx.fillText('L-stick: move  R-stick: yaw/pitch  Trig: up/down  Grip: roll  A: reset', 16, 240);
    hudTex.needsUpdate = true;
}

// =====================================================================
//  START
// =====================================================================
const overlay = document.getElementById('overlay');
document.getElementById('startBtn').addEventListener('click', () => {
    overlay.classList.add('hidden');
    renderer.domElement.requestPointerLock();
});

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// The render loop is driven by renderer.setAnimationLoop (set above), which also
// powers the WebXR session. No manual animate() call needed.
