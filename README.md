# HUSH · Campus Walkthrough (1:70 → 1:1)

**HUSH — a ceiling that listens.** This revision turns the parametric proto-twin into an immersive, first-person architectural walkthrough. The same HUSH canopy rule (sense → remember → decide → respond → explain) runs live in **four buildings on one campus**. You can look at them as a **1:70 maquette on a plinth**, or step inside at **1:1**.

- **Desktop:** webcam hand tracking (MediaPipe), with mouse and keyboard as a fallback.
- **Meta Quest 3:** an *Enter VR* button, then native **WebXR hand tracking** (controllers work too).
- **No backend, no build step, no install.** It is static files only and runs directly from GitHub Pages.

Experimental Workshop · Assignment 02 · Revision — Hamza Şen

---

## ✦ Second scene: HUSH · Field (`field.html`)

**No building, only a space that sound builds.** A lattice of 1 600 felt panels waits folded in a plane 3.5 m above an abstract floor. Every voice (yours, three wandering walkers, the talkers you place) sends **pulses** that travel through the field (slowed to 7.5 m/s so they can be watched).

- **Where a pulse passes, panels unfold.** Each panel remembers the level it heard (fast attack, slow release = *memory*).
- **Loud → ceiling.** Above 52 dB a panel turns flat into a ceiling tile. It gets bigger, lower and warmer in colour where the level is higher.
- **The edge of the voice → walls.** Where the level falls back through the threshold, panels drop as vertical blades, turned along the contour. Every voice draws a room the size of its loudness.
- **Walk while talking** and a corridor follows you, then closes behind you (*Memory* 1.2 / 2.5 / 6 s). **Voices that meet merge their rooms** into one space.

Open it from the campus start page (*✦ New: HUSH Field*) or the HUD button *✦ Field*, or go directly to `https://<user>.github.io/<repo>/field.html`. The controls are the same as the campus (mic, hold V, webcam hands, Quest hands + palm menu, controllers). **T/Y** place talkers, **C** clear, **N** walkers, **R** memory, **P** pulses.

## 1 · Publish on GitHub Pages (about 3 minutes)

1. Create a new **public** repository on GitHub, e.g. `hush-vr`.
2. Upload **everything in this folder** (`index.html`, `css/`, `js/`, `.nojekyll`, `README.md`). Keep the folder structure.
   *Web upload:* **Add file → Upload files**, drag the folder contents in, then **Commit**.
3. Go to **Settings → Pages**. Under **Build and deployment**, set *Source* = **Deploy from a branch**, *Branch* = **main**, folder **/ (root)**, then **Save**.
4. After about 1 minute your link is ready: `https://<your-username>.github.io/hush-vr/`

The same HTTPS link works on a desktop computer and in Meta Quest Browser. HTTPS is required for WebXR, the camera and the microphone, and GitHub Pages provides it.

> Libraries are loaded from public CDNs at runtime: three.js r170 (jsDelivr), MediaPipe Tasks Vision 0.10.14 (jsDelivr) and the hand-landmarker model (Google storage). This is why no build is needed.

## 2 · Use it

### Meta Quest 3
1. Turn on hand tracking: **Settings → Movement tracking → Hand tracking**.
2. Open the link in **Meta Quest Browser**.
3. Tap **🎙 Enable microphone** and allow it. Do this *before* VR, because permission prompts are unreliable inside immersive mode.
4. Tap **Enter VR**.

| Action | Hands | Controllers |
|---|---|---|
| Point / select | aim, **pinch** | aim, **trigger** |
| Enter a building on the 1:70 model | pinch the building (or a plaque button) | trigger |
| Teleport | pinch the floor | trigger on the floor |
| Menu | turn your **left palm up** | menu floats above the left controller |
| Move / turn | teleport, or walk in your play space | left stick move · right stick snap-turn |
| Shortcuts | — | **A** hold = voice · **B/Y** model ↔ walk · **X** sound X-ray |

### Desktop · webcam hands
Press **Start · webcam hands** and allow the camera. Hold up one hand with the palm towards the camera.

- **Pinch** = click: enter a building, press a panel button, teleport to the floor
- **Pinch and move** = look around
- **Open palm** = walk forward; move the hand left/right to steer
- **Fist held for 1 s** = switch between the 1:70 model and the 1:1 walk

### Desktop · mouse and keyboard
**Click** a building or the floor · **drag** to look · **WASD/arrows** to walk · **Shift** to run · **M** model ↔ walk · **1–4** go to a building · **P** plaza · **V** hold = your voice · **X** sound X-ray · **L** listen without the canopy · **R** roofs · **G** guide voice · **H** help · **F** fullscreen.

## 3 · What the experience shows (for the jury)

| Place | State of use | What to try | Design question answered |
|---|---|---|---|
| **1:70 model** | all four canopies running live | look down into the roofless buildings: the petals bloom on the maquette | *possibility space*: one rule, different ceilings |
| **01 Library** | quiet study, 16 people, 450 lx | speak: only the module above you opens · *Rule v1* shows flapping | legibility, local response, v1 → v2 |
| **02 Dining Hall** | the original 16 × 10 × 3.6 m hall, lunch rush | **Loud table** · **Listen A/B** (hear the same room without the canopy) | absorption ↑ → reverberation ↓ (audible) |
| **03 Event Hall** | evening, 78 people, no daylight | blue modules = light-limited · **Hub light v3** opens the canopy | the light constraint and revision v3 |
| **04 Voice Lab** | empty pavilion, *your voice is the only input* | stand on the amber ring and speak · **Break sensors** · **Power cut** | sensing, failure behaviour, the safe state |
| **Plaza** | one module at 3.4 : 1 | speak to it: it blooms and glows amber | the module as an object |

**The sound is part of the argument.** Every table is a synthesized, spatialised murmur (HRTF). The reverb is a live cross-fade between a "hard room" tail and a "felt" tail. Its length and level follow the canopy's live RT₆₀ and Sabine absorption. As petals bloom, the room audibly dries up. **Listen A/B** plays the same people in the same room with no canopy.

**Your voice is an input.** The microphone gives a level in dB only (no recording, no speech recognition). Inside a building, that level becomes a voice source at your head position, so the modules above you sense it, remember it (τ), cross T1/T2 with hysteresis and bloom. The amber rings that rise from you show what reaches the sensors. Use **Calibrate** in a quiet moment so that the room tone reads about 40 dB. **Hold: my voice** simulates a raised voice when no microphone is available.

**Every panel is live.** Each building has a dashboard with these values: room level with HUSH vs. the same room without a canopy, canopy effect, RT₆₀, average bloom vs. light cap, darkest desk, comfort (% of people ≤ 65 dB), motor power and motor cycles, plus a 60 s level chart and the module-state bar.

Colours: petals/hubs **grey** rest · **green** absorb · **amber** hush + cue · **blue** light-limited · **violet** queued (power budget) · **red** fallback (dead/lying mic) · **white** safe (power cut). Heads turn **coral** when the level at that person's ear is above 65 dB.

### Revision v3 — sound you can see

- **Sound particles (K).** Every talker emits points of light: white for people, blue for people you placed, amber for **you**. The walls, floor and glass reflect them, and they keep bouncing (that is reverberation). An open felt petal catches them, and its hub flashes white. With **Listen A/B** on, nothing is caught, so you can *see* the hard room fill up.
- **Your voice → the hub above you.** A dashed line runs from your head to the module above you. It shows what you say (dB), what that hub hears (dB), its state and its angle, and T1/T2. This explains the system step by step: sense → decide → bloom.
- **The microphone self-calibrates** when it is switched on (1 s of room tone ≈ 40 dB), so different laptop and headset mics behave the same. The voice is capped at a human maximum.
- **Local first.** When the power budget queues the motors, the modules right above a voice move first. Opening angle: about 50–60° above you, about 10–20° far away.
- **Felt colour palettes per building.** Library = sage, Dining = sand to terracotta, Event = plum, Voice Lab = grey. Big petals in each pattern are darker.
- **Cache-safe.** Every file is versioned (`?v=3`), so the browser never mixes old and new files after an update. After uploading, hard-refresh once (Ctrl/Cmd + Shift + R).

### Revision v2.2 — what changed after the first walkthrough

- **The canopy listens to your voice everywhere.** Speech comes in bursts, so the microphone level now goes through a peak-hold envelope (fast attack, about 4 dB/s release). It enters each room as a real talker at your head position (mic level + 12 dB of sound power). The modules use fast attack and slow release: a voice is noticed in about 1 s and the room is remembered for τ. **Fast response** (J) shortens this further for demos.
- **Local flowers, not a uniform ceiling.** The bloom angle is driven mostly by the *local excess* above the room's reverberant level, so the module above a voice opens wide (≈ 65°) and the far modules only slightly (≈ 20°).
- **A pattern of big and small flowers.** Each building has its own size field: Library = ripple, Dining = diagonal wave, Event = radial from the stage, Voice Lab = checker. The field grows as the petals open, and absorption and desk shading scale with it. Larger petals reach the light cap earlier (blue).
- **Place people yourself.** **Empty room** (C), then **✚ Add talker** (T) or **✚ Loud talker** (Y), and click/pinch the floor anywhere inside a building. Click/pinch a person to remove them. Each placed person is a separate spatial voice (blue body, a pulsing ring while talking). **Reset people** (B) restores the scenario. The same buttons are on every building panel and in the VR palm menu.

## 4 · Files

```
index.html        HUSH Campus (1:70 model / 1:1 walk)
field.html        HUSH Field (abstract: space built by sound)
js/field.js       Field scene: panel lattice, voice pulses, contour walls, walkers, tools
css/style.css     desktop HUD
js/main.js        app: modes (1:70 / 1:1), travel, picking, desktop + webcam input, HUD, loop
js/world.js       campus, four buildings, furniture, sculpture, studio, sky
js/hush.js        the HUSH rule (same model as the 2D proto-twin), generalised to any room
js/particles.js   sound particles reflected by walls, caught by open felt
js/canopy.js      instanced petals, hubs, amber halos, v3 downlights, people, sound X-ray
js/audio.js       procedural babble, RT₆₀-driven reverb, motor hum, birds, microphone level
js/xr.js          WebXR: hand joints, pinch rays, controllers, wrist menu, snap turn
js/handcam.js     MediaPipe HandLandmarker → cursor, pinch, palm, fist
js/ui.js          building dashboards, plaza board, plinth plaque, wrist menu
js/panels.js      canvas-texture panels with buttons
```

## 5 · Troubleshooting

- **No "Enter VR" button:** open the page in Meta Quest Browser over **https** (the GitHub Pages link). A local `file://` copy cannot use WebXR.
- **The canopy does not react to my voice in VR:** enable the microphone on the start page *before* entering VR, then open the palm menu → **Calibrate** while quiet. Or use **Hold: voice** (controller **A**).
- **The webcam does not start:** allow camera access, and make sure that no other app is using the camera. The first load downloads the hand model (about 8 MB).
- **Test locally:** run `python3 -m http.server` in this folder and open `http://localhost:8000` (localhost counts as secure for the camera and microphone).

*Acoustic and lighting coefficients are illustrative, textbook-level values from the proto-twin (Sabine RT₆₀, direct + reverberant field, Lombard effect, EN 12464-1 desk light). This is a design simulation, not a certified calculation.*
