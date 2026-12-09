# Exercise figures: handoff

Goal: illustrations for each exercise in Reps, in the style of the classic "figure doing the
exercise, worked muscles in red" images. A simple self-made 3D figure is posed from a JSON file
per exercise and rendered with three.js to a PNG. The PNGs will later become exercise images
(`exercises.image_path`, Storage bucket `exercise-images`).

**Start from the state in `docs/start-state.png`** (bench press, bottom and top). The user
explicitly chose this state to continue from, after rejecting several later attempts (below).

## Run it

```sh
cd tools/figures
npm install                      # three@0.170.0 (only dependency)
python3 -m http.server 8765 &    # render.html loads modules and poses over http
node shot.js bench-press out.png "&w=800&h=760&style=shade&dpr=2"
```

`shot.js` uses the preinstalled Playwright Chromium with `--use-angle=swiftshader` (WebGL works
headless). `render.html` query parameters: `pose` (file in `poses/`), `w`, `h` (per frame), `dpr`,
`frame` (render only one frame), `style` (`shade` = the chosen style, `line`, `clay`), `lw` (line width), `cam` (JSON `{position, target, fov}`; skips
automatic framing).

## Grid of all poses

`node grid.js out.png [pose[:frame] ...]` renders frame 0 of every pose in `poses/` (or the ones
listed) and tiles them two per row with labels (ImageMagick `montage`).

## Since the start state

- Ambient occlusion removed (the user asked).
- Painted-on shorts, pose conveniences (`both`, `at`, `hang`, `in`), hand-placed equipment,
  `dumbbell`, `pullupBar` and `mat` ported from `attic/figure-spindle-muscles.js` into `figure.js`.
  Arms, neck and head use a plain material so the shorts never show on them.
- The six attic poses moved to `poses/`, plus a new `calf-raise.json`.
- **Glutes and abs are part of the torso surface** (user: the glute ellipsoids looked like
  "2 big balls"). `torsoRelief` adds glute lobes with a cleft and the six-pack blocks to the
  lofted torso; the back of the lowest rings drops (`GLUTE.drop`) to form the gluteal fold.
  When highlighted they are painted by the shader with an ink edge: glutes as a field of the
  pelvis-frame position (so it also covers the thighs where they come through the buttocks when
  the hip bends), abs as a field of the rest position (`aRest`), with ink for the linea alba,
  the tendinous lines and the cleft.
- **New head**: lofted (`HEAD_RINGS`, squarer chin and jaw) with facial relief (eye sockets,
  brow, cheekbones, nose ridge, lips) displaced into the surface; no separate nose ellipsoid.
  `./heads.sh out.png` renders front, 3/4 and side close-ups.
- **Hip bend** (user: glutes "protruding in an awkward way" in the RDL). Tried and dropped:
  rotating the lower buttock about the hip joint (hanging flaps); position blending of only the
  back (box corner, then a folded band). What works: the whole bottom of the pelvis is skinned to
  the thighs (`GLUTE_THIGH`, weight by height), the gluteal fold (`GLUTE.drop`) fades out as the
  hip bends, and the buttock area gets Laplacian smoothing in proportion to the bend.
  On the thigh, glute paint also covers its top 10 cm at the back (exposed when the hip bends).
- **Shorts**: the waist is a field of the torso's rest position (pinned to the skin); the
  thighs use only the hem (their own frame). Shins and feet use the plain material. Earlier the
  waist plane cut through the front of the thighs in a deep hip bend.
- Still to do: other muscles are still ellipsoids.

## How it works (start state)

- `figure.js`
  - **Body** (`BODY`): ellipsoid muscles attached to segments, with a standing frame:
    +Y up, +Z front, +X the body's left, metres. Left side is defined; the right is mirrored.
  - **Torso**: one smooth lofted surface (`TORSO_RINGS`, skinned between pelvis, abdomen and
    chest). This replaced three ellipsoids that made the waist pinch.
  - **Limbs**: tapered capsules posed by two-bone IK (`solve`). JSON gives hand and foot
    targets plus a pole direction (where the elbow or knee points).
  - **Muscle colours**: `muscles: {primary: [...], secondary: [...]}` lists group names
    (`chest`, `front_delts`, `triceps`, `quads`, ...) to colour red or salmon.
  - **Equipment**: `bench`, `barbell`.
  - **Scene**: `buildScene(spec, frame, style)`. `fitCamera` keeps the JSON camera direction
    and fits everything in the image. Two frames render side by side.
  - **Styles**: `restyle()` turns the figure into toon shading. Equipment keeps the normal
    shaded ("clay") look.
- `outline.js`: screen-space ink lines from the figure's own depth and normals. Lines are
  hidden where equipment is in front, so the figure is outlined but the equipment isn't.
- `poses/bench-press.json`: the only pose in the start state.

Style decisions the user approved:
- Style B: outlined figure with light toon shading.
- Bench and bar in the earlier shaded look, not outlined.
- No cast shadows.
- Camera: 3/4 view from the feet, like the user's reference.

## Feedback on the start state, still to do

User comments made at or after this state:

1. "The crotch area looks a bit off, it's distracting."
2. "The muscles should have a more realistic shape, that's the core purpose of these images."
3. "Try a few other exercises, a combination that highlights different muscles, and check that we
   have good muscle shapes throughout."
4. "We do need to add some shorts actually." The user suggested making the shorts "a function
   over the model's UVs" rather than separate geometry.
5. "The face looks weird with the round chin."

## What was tried after the start state, and rejected

Don't repeat these without a new idea; the user disliked the results.

1. **Spindle muscles.** Muscle bellies as curved spindles from origin to insertion that follow
   the joints. Code: `attic/figure-spindle-muscles.js` + `attic/muscles.js`; result:
   `docs/tried-spindle-muscles.png`. Feedback: "the glutes look very strange"; limbs looked
   stringy.
2. **Z-Anatomy muscles** (BodyParts3D derivative, CC BY-SA 4.0) on a home-made skeleton with
   distance-based weights. The anatomy looked right standing, but posing smeared the lats and
   glutes. The user didn't want an endless series of rig fixes.
3. **MakeHuman** (CC0) rigged body with Z-Anatomy muscles painted on as a texture. Posing was
   clean, but the user said "this looks bad".

Pieces from those attempts worth porting (all in `attic/figure-spindle-muscles.js`):

- **Painted-on shorts** (`withShorts`): a shader function of world position in the pelvis and
  thigh frames, from the waist to a hem on each thigh. It shades the shorts and draws an ink
  line along their edges. Highlighted muscles stay red on top. This is the "function over the
  model" idea the user suggested and it worked well. Arms need excluding: they used a separate
  material.
- **Pose-file conveniences**:
  - `"both"` gives one arm or leg spec, mirrored to the other side.
  - Targets can be relative to a body part: `{"at": "chest", "p": [...]}`.
  - `{"hang": 0.99}` lets an arm hang straight down.
  - Poles can be in a body part's frame: `{"in": "chest", "d": [...]}`.
- **Equipment**: placed on the hands (`"at": "hands"` for a bar between the fists,
  `"handL"`/`"handR"` for dumbbells), plus `dumbbell`, `pullupBar` and `mat` builders.
- **Head**: a lofted head (`HEAD_RINGS`). It was never shown to the user on its own, and the
  round-chin comment was about the older ellipsoid head.
- **Six more poses** in `attic/poses/`, tuned for the start-state proportions (hip height
  ≈0.93 m, ankle height 0.085 m): squat, Romanian deadlift, pull-up, shoulder press,
  biceps curl, crunch.

## Working with this user

- Keep answers short. The user is on an iPhone (Brave) with no local terminal or git.
- Send renders (screenshots) for every visual change. Combine several options into one image
  when asking them to choose.
- Work on a feature branch (this one: `exercise-figures`). Push to `main` only when told.
- **Never add Co-Authored-By, Claude-Session or any other AI attribution to commits or PRs.**
- Repo context: see `README.md` (static site + Supabase; RLS everywhere; migrations in
  `supabase/migrations/`; ask before running SQL that changes schema or data; never use the
  service_role key).
- `tools/figures/` is not deployed (the Pages workflow copies only the site files).
