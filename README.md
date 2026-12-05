# Pixame

## Google sign-in

The server requires Node.js 22 or newer. Set `GOOGLE_CLIENT_ID` to the Google
Web OAuth client ID to override the project's configured ID. The client ID is
public; do not put a client secret or downloaded credentials file in this
project directory.

Add the deployed site's exact origin to the Google client's authorized
JavaScript origins. Add `http://localhost:3000` separately if testing locally
on that address. While the OAuth app is in testing, add each test account under
Google Auth Platform's Audience page.

Google sign-in creates a separate player account; it does not link existing
accounts or transfer guest progress. New Google accounts receive a random
display name instead of a generic Google player name.

## Guest play and accounts

The main menu assigns a random guest name automatically. An HTTP-only cookie
keeps that guest identity for one year in the same browser; clearing cookies
or changing browsers loses access to it. Guest progress is stored on the
server. Signing in with a local account or Google uses that account's separate
progress, without replacing the guest's data. LOG OUT on the main menu returns
to the guest identity. Local account sessions continue to use browser local
storage and must be renewed after a server restart.
Use CHANGE NAME on the main menu to rename the active account. Names contain
3–24 English letters, digits or underscores and must be unique. For a local
password account, the new name is also the username for future sign-ins.

## Rooms

Open START GAME and type a server ID to join; the field suggests public rooms
and your own or invited lobbies. Use EXIT ROOM to return to the menu. Room
terrain seeds, world edits, furnaces, inventory and player position are independent.
Return items from crafting grids before exiting. Room saves are stored under
`save-data/rooms/`; the previous world and player saves are retained separately.

Enter a positive number (up to 24 digits, without leading zeroes) to join or
automatically create a numbered public room, or type the ID of an existing
public room. Password-protected rooms request their password when needed.
CREATE LOBBY under START GAME creates a private named room owned
by the current account; IDs start with a letter and use 3–24 lowercase letters,
numbers, underscores or hyphens. The owner can change visibility in ROOM
SETTINGS while inside the room. A public room may have an optional password of
8–128 characters; leaving the password field blank removes the password.

Private rooms are joined through the owner's friend invitations. An accepted
invitation remains valid while the friendship remains, including after a server
restart. Removing or blocking the friendship revokes it; adding the friend again
requires a new invitation. When a public room becomes private, existing visitors
may stay until they leave; they cannot rejoin without an invitation. Password
access must be re-established after a server restart. Guest ownership depends
on the browser cookie, so clearing it can lose access to owned rooms.

Room creation is rate-limited, and the registry has a 10,000-room limit to
protect storage. Rooms are loaded on demand, while archived rooms and their
existing saves are retained. The save directory still needs persistent storage
or backups; creating rooms does not make an ephemeral host's data permanent.

## Controls and pages

The room options are separate main-menu pages. Settings, inventory, crafting,
furnaces, the creative palette and chat open over the full screen. Chat's
general and friends/private views keep their existing messaging behavior.
On a new default configuration, Tab or E opens the inventory, P changes
camera, and T or Enter opens chat. Use E or Escape to close the inventory;
Tab navigates controls while it is open. Existing saved key bindings are
preserved and can be changed in settings.

## Relics

Small relic sites generate deterministically in every room, including existing
worlds, away from spawn. They can appear near older buildings; existing placed
or removed block coordinates take precedence. Relic Stone and Prism Tiles use
the current stone texture as their base, with weathered or carved details.
Mine Relic Stone and arrange four in a 2×2 square to craft four Prism Tiles for building.

## Underground ores

Coal, iron, gold and diamond generate as irregular veins. Gold occurs at
Y ≤ -8 and diamond at Y ≤ -15; the bottom layer is bedrock. A wooden or stone
pickaxe yields coal, while gold and diamond require a stone pickaxe. Gold ore
can be smelted into gold ingots. Coal can fuel a furnace (one item per ore)
or be combined with a stick to craft four torches. Iron retains its existing
mining behavior. Mining coal, gold or diamond with an unsuitable tool destroys
the ore without a drop.

The changed generation also applies to previously visited rooms: unedited
natural underground blocks may change type, but saved placements and removals
still take precedence.

## Custom player animations

The optional `.pixanim` format stores obfuscated animation data, not secure
encryption: anyone who can run the game can recover it. Do not use it to store
passwords, secrets, or content you do not have permission to use.

1. In Blockbench open `player-animation-template.geo.json` as a **Bedrock
   Model** and import `player_texture.png` as its texture for the preview.
   The template has the six supported bones: `head`, `body`, `right_arm`,
   `left_arm`, `right_leg` and `left_leg`. Animation on `root` and `waist` is
   also supported. The game keeps its own model and skin; model geometry and
   bone pivots are not imported.
2. In Animate mode create an animation named, for example,
   `animation.player.walk` or `animation.player.fist_mine`; set its length,
   enable looping if needed, and add rotation keyframes. Export using **Export
   Animations** to a Bedrock animation JSON. Save the editable Blockbench
   project separately.
3. From the Pixame directory run, substituting your actual paths:

   ```powershell
   node .\tools\convert-animation.js "C:\your-work\walk.animation.json" .\walk.pixanim
   ```

   The output filename can use letters, numbers, underscores and hyphens,
   followed by lowercase `.pixanim`. The converter does not overwrite existing
   output. It maps `jumping` to `jump` and `free_fall` to `fall`, skips
   `falling`, and reports
   animations, bones, or channels it cannot use. Keep the source JSON and
   project outside the served Pixame folder if you do not want them publicly
   accessible through the server.
   Add `--rotate-180` to rotate animation movement coordinates and exchange
   opposite limb and directional tracks without turning the skin; the default
   package was converted with this option.
4. The server loads `player_handed_v3.pixanim` by default. To choose another
   file, open your server with `?animation=walk.pixanim`, for example
   `http://localhost:3000/?room=lobby3&animation=walk.pixanim`, then enter the
   room from the main menu. The file must
   exist in the server's Pixame directory. Use `?animation=none` to use only
   built-in animations. Each viewer chooses their own animation file; it is
   not sent to other players.

The last part of each animation name selects a locomotion state (`idle`, `walk`,
`sprint`, `jump`, `fall`, `air`, `brake`, `swim`, `float`, or `flight`) or an
action. The settings menu's MAIN HAND controls the first-person hand and
selects `axe_mining_left/right` or `mine_left/right` when available. Otherwise,
mining uses the older `fist_mine`, `pickaxe_mining`, or `axe_chopping` clips.
Crouching can use `sneaking`, holding a torch can use
`hold_torch_left/right`, and landings can use `jump-landing` or `fall_on_ground`.
Turning in place uses `step_left/right`, while sideways movement uses
`sidestep_left/right`. Jump remains active through descent, followed by
`jump-landing` on reaching the ground.
Other action clips are accepted but only play when the game has a matching
action. The visible first-person arm uses the selected arm's rotation keys as
an offset from its view pose, and the held item remains attached to the hand.

Numeric rotation, position and scale keyframes with linear or Catmull-Rom
interpolation are supported. Expressions and other interpolation modes fail
conversion. Unsupported bones, including `right_item` and `left_item`, are
skipped with converter warnings. The in-game hierarchy and pivots are an
approximation; the original model geometry is not included in animation JSON.
Angles are in degrees and positions are in sixteenths of a block.
Missing states and bones use built-in poses. Head impacts still use built-in
animations; active head aiming also takes precedence.
If loading fails, a message is shown and the built-in animations remain
available.

## Updating and backups

On Windows, `update.bat` backs up the default `save-data` directory to a
timestamped folder under `%USERPROFILE%\PixameBackups` before synchronizing.
It excludes save files from new commits and refuses to push if saves are already
staged or present in outgoing commits. The backup is local to this computer;
if the server uses `PIXAME_SAVE_DIRECTORY`, back up that directory separately.
Reference materials are ignored; the updater also refuses staged or outgoing
reference files and files larger than GitHub's 100 MiB limit. It stops before
committing an oversized staged file and does not rewrite existing history.
Node.js is required for these checks.
Existing tracked saves and previously published history are not removed by this
script. If account data was already published, treat it as exposed and seek
help removing it from history; do not overwrite a working save when restoring.

## Chat and friends

The friends tab shows online players in the current room, with an ADD button
when no friendship or request exists. Players who have blocked each other are
not listed. The room player list is not shown on the main menu.

Open CHAT on the main menu or press T or click CHAT in a room. The GENERAL and
FRIENDS tabs share the same interface in both places. General messages go to
all rooms. Messages and join/leave
notices are temporary and are not replayed after reconnecting. Other players'
names appear above their avatars. Open FRIENDS to search for players, send or
accept requests, see online status, invite an online friend to your room, or
block and unblock players. Invitations expire after two minutes. Blocking
prevents messages, invitations and requests in either direction and hides
public chat between the two players. Departures are announced after a short
delay to avoid spurious notices during quick reconnects.

Friends can exchange private messages even while the recipient is offline.
The server retains their conversation history in `save-data/private-messages/`
and unread status in `save-data/private-reads.json`; include both in server
backups. Friendships, requests and blocks are stored in `save-data/friends.json`.
When `PIXAME_SAVE_DIRECTORY` is configured, these files are under that
directory instead. Unread conversations and pending requests are reported on
reconnection. Opening a conversation loads the latest messages, with older
messages available on demand. Public chat still has no saved history.

## Administrator

Set `PIXAME_ADMIN_GOOGLE_EMAIL` in the server's environment to the Google
account's email address. Only a Google-verified matching account receives
administrator access; an empty setting disables it. Sign in with Google after
changing this setting. Never put credentials or a client secret in the project
directory.

Administrators can toggle flight with F, ascend with Space and descend with
Shift, and use the inventory's BLOCKS page and item selector. Their block
placement, crafting and furnace inputs do not consume items; placeable blocks
show an infinity symbol. Ordinary players cannot use the creative BLOCKS page.
The ADMIN panel lists online players,
supports kicking and timed or permanent account bans, and can remove bans.
It can also create rooms or archive empty rooms; restoring an archived room by
its name keeps its seed, world and player saves. At least one room must remain
active.

Flight and inventory are client-controlled and are not anti-cheat protections.
There is currently no health or damage system, so invulnerability has no effect.
These changes must be deployed and the environment variable configured on the
hosting server before they are available there.

## Mobile controls

Touch devices enable MOBILE mode automatically; the button at the top also
switches it manually. Use the left joystick to move and drag the game view to
look around. Hold MINE to break a block, tap PLACE to place or interact, and
use JUMP and SPRINT for movement. Hold CROUCH / DOWN to crouch or dive;
administrators can also use it to descend while flying.
In inventory, tap a stack and then a destination to move, swap or stack it.
Tap a filled crafting slot to return its item.
Gameplay touch controls prevent accidental text selection and Safari gestures
that zoom the game view; text fields and menus retain normal text selection
and zoom behavior. On touch devices, text fields use a 16px font to avoid
Safari zooming the page when they are focused.

On slower devices, SETTINGS offers a LOW-POWER preset that sets high/low
render distances to 4/32 chunks, render resolution to 75%, and turns off 4K
sun ray tracing, godrays and lighting effects. These settings remain adjustable.
RENDER RESOLUTION affects the normal view; the experimental 4K option still
uses its fixed 3840×2160 buffer.

## Camera and keyboard controls

Open SETTINGS to choose first-person, rear third-person or front third-person
view, select the left or right shoulder, and customize the keyboard controls.
THIRD-PERSON CONTROLS defaults to facing the camera direction. Choose FACE
MOVEMENT DIRECTION to orbit independently and turn toward the direction of
movement; movement is relative to the visible camera in either third-person view.
THIRD-PERSON DISTANCE adjusts the camera between 2 and 8 blocks; terrain
between the player and camera brings the camera closer.
In rear third person, the camera trails above the selected shoulder and the
head follows the block under the centered crosshair, which is also used for
mining and placing. Front third person uses a centered view without shoulder
offset; in the default control mode, the player faces the camera.
Touch players can switch shoulders with the on-screen button. On a keyboard,
hold C to crouch or dive, hold Space to swim up, and press X to switch shoulders.
These bindings can be changed in SETTINGS.

## Player model

The local and multiplayer avatars use `player.json` and the matching 64×64
`player_texture.png`. Pixame's animation controller blends original poses for
idle, walking, crouching, sprinting, jumping, falling, admin flight, mining, underwater
swimming and surface floating, including directional backward and strafe gaits
with counter-swinging limbs for remote players. Landings use a squash, rebound
and recovery sequence without retaining the falling spread, while jumps use a
brief anticipation and takeoff extension. Wall impacts brace the arms, while
nearby side walls and sliding use the nearer arm with a smooth release. Wall
contacts distinguish upper-body, lower-body and full-height obstacles, including
when standing still facing a nearby block; when a
reachable low block has a clear top, the nearer hand can rest on it, or both
hands if it is in front. Hitting a
ceiling triggers a separate stylized reaction. The wider player collision box
still fits a one-block passage, and arm poses retract around solid blocks without
narrowing the entire model. The first-person
body stays invisible but still casts a shadow. The visible hand and held item
move together for walking, mining, placing, jumping, landing and swimming.
Sprinting leans forward with the leading leg upright and the trailing leg raised.
Its third-person stride speeds up with actual horizontal movement, and stops
cycling against a wall. Mining keeps a consistent arm rhythm while moving.
Releasing movement after a ground sprint plays a braking pose and slides up to
half a block, stopping at walls or when movement resumes.
Minecraft-specific
transitions such as standing-to-walking, walking-to-sprinting, falling-to-landing,
and entering or leaving water have dedicated original transition clips.
Minecraft-specific animation expressions in model or resource-pack files are not
evaluated directly. Optional cape and ear parts are not rendered because the skin
does not contain their separate textures.

## Distant terrain

Complete block and cave detail is kept within 80 blocks of the player. By default,
surface textures remain full resolution within an 8-chunk radius, use 4×4-pixel
textures out to 20 chunks, and switch to a coarse terrain mesh out to 128 chunks.
In SETTINGS, the high-quality radius can be adjusted from 3 to 16 chunks and
the low-quality radius from 4 to 256 chunks, always larger than the high radius.
The medium radius is calculated automatically as the high radius plus 10% of
the difference, rounded to the nearest chunk. Lower radii reduce terrain memory
use; changes apply when the slider is released and are saved on this device.

The experimental **4K SUN RAY TRACING** setting is off by default. It renders
at 3840×2160 with a 4096×4096 sun shadow map, and traces sunlight through
nearby terrain and transparent leaf pixels in a bounded voxel volume. It is
software ray tracing in WebGL, not hardware ray tracing or global illumination;
reflections and distant geometry are not ray traced. It can be very slow, and
unsupported devices report an error and keep the setting off.

The separate experimental **GODRAYS** setting is also off by default and can
be enabled together with 4K SUN RAY TRACING. It uses a lower-resolution
screen-space approximation of sunlight scattered around visible occluders,
including cutout leaf textures; it is not hardware ray tracing or true
volumetric lighting. The effect requires looking toward the sun and adds GPU
cost, especially when both settings are enabled.

The **LIGHTING EFFECTS** setting is off by default and offers LOW,
MEDIUM, HIGH and ULTRA. Higher settings increase contact-shadow resolution and
reach, highlight glow, contrast and depth-based distance haze. They also expand
the sun-shadow caster radius to 32, 48, 64 or 80 blocks respectively, with
1024, 2048, 2048 or 4096 shadow maps (subject to device limits). Only
high-detail chunks cast these shadows, and the projected shadow-map area and
terrain LOD also limit actual coverage. The effect includes a procedural sky
and a layer of thick block-shaped clouds. The sky and clouds
are a lightweight visual approximation; the clouds are solid geometry rather
than simulated volumetric clouds. The setting can
be used with either experimental sun option. Turning it off restores the
original sky, shadow range, and lighting.
Contact shadows and distance haze use visible screen depth, so off-screen
geometry cannot cast contact shadows and they may show artifacts. The effect requires depth textures and is
not HDR or hardware ray tracing; the larger shadow map, clouds, and especially
4K rendering can be expensive.

## Biomes

Chunks are 32×32 blocks. Seeded climate regions cover multiple chunks and have
curved boundaries and mixed transition zones. Regions include birch and dark
forests, mixed woods, cold taiga, alpine meadow, dry scrub and frozen forest,
as well as the existing plains, rainforest, savanna, tundra and desert.
Grass and foliage use the texture pack's original colors without climate tinting.
Trees have varied shapes and
branches; different species drop and place their own wood and leaves. Existing
`wood` and `leaves` saves remain oak.
Short grass uses the texture pack's `short_grass.png`, grows naturally on grass,
and can be collected and replanted on solid ground. It does not block movement.
River water spreads only into open cells and does not replace solid riverbanks.

Natural underground caves include mossy, icy and glowing mushroom areas.
Frozen regions generate icy caves underneath, and some cave floors contain
small 3–4-block depressions filled with water blocks. Mountain ranges also
contain natural tunnels of varying sizes and narrower abandoned mine passages
with wooden supports and exposed iron ore.

The terrain generator applies to all rooms. It produces more high mountains,
deep winding canyons and small surface pits alongside flat areas, rounded hills
and rivers. Natural trees vary in height and have two to five branches.
Player edits and saves are retained, but previously generated natural terrain,
trees and cave openings can change around or beneath existing builds when the
updated game is deployed.
