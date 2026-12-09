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

Open PLAY and type a server ID to join; the field suggests public rooms
and your own or invited lobbies. The lobby also lists public rooms and rooms
you own or have access to; select a room to join, or refresh the lists.
Use EXIT ROOM to return to the menu. Room
terrain seeds, world edits, furnaces, inventory and player position are independent.
Return items from crafting grids before exiting. Room saves are stored under
`save-data/rooms/`; the previous world and player saves are retained separately.

Enter a positive number (up to 24 digits, without leading zeroes) to join or
automatically create a numbered public room owned by your account, or type the ID of an existing
public room. Password-protected rooms request their password when needed.
CREATE PRIVATE ROOM under PLAY creates a private named room owned
by the current account; IDs start with a letter and use 3–24 lowercase letters,
numbers, underscores or hyphens. Existing ownerless numbered rooms stay ownerless.
The owner and co-owners can change visibility in ROOM
SETTINGS while inside the room. A public room may have an optional password of
8–128 characters; leaving the password field blank removes the password.

The owner can appoint co-owners and administrators; co-owners can manage lower
roles, and room administrators can invite friends. The owner and co-owners can
switch themselves or lower-ranked players between survival and creative in
ROOM SETTINGS. Use MY MODE to switch your own mode without entering a username.
Creative players have flight, fast mining, infinite placement,
crafting and furnace inputs, and PvP immunity; they share the same inventory
with survival. Room creative mode does not grant server administrator access.

Private rooms are joined through the room staff's friend invitations. An accepted
invitation remains valid while the inviter remains staff and the friendship remains, including after a server
restart. Removing or blocking the friendship revokes it; adding the friend again
requires a new invitation. When a public room becomes private, existing visitors
may stay until they leave; they cannot rejoin without an invitation. Password
access must be re-established after a server restart. Guest ownership depends
on the browser cookie, so clearing it can lose access to owned rooms.

Room creation is rate-limited, and the registry has a 10,000-room limit to
protect storage. Rooms are loaded on demand, while archived rooms and their
existing saves are retained. The save directory still needs persistent storage
or backups; creating rooms does not make an ephemeral host's data permanent.
The local `save-data` directory is ignored by Git and must be backed up separately.

### Railway storage

Git is not reliable storage for live game saves, and a deployment's writable
filesystem may be replaced on redeploy. Before changing storage or redeploying, back up
the **online** save directory, including accounts, room registry, worlds,
inventories, furnaces and social data. A backup from a different local server
is not necessarily the online save.

For future persistence, attach a Railway volume to the game service, for
example at `/data`, and configure `PIXAME_SAVE_DIRECTORY` as `/data/save-data`.
Copy the backed-up online save into that directory before using it, and verify
the files and a subsequent restart. Mounting a volume does not automatically
copy existing container files; mounting over the old path can hide them.
Keep separate backups as well. If the previous deployment used ephemeral
storage and its files are no longer available, a new volume cannot recover them.
Without persistent storage, even a successful update can lose all online saves;
the update script only backs up the local server. Do not redeploy until the
online data is backed up and a persistence plan is in place.

If existing account, legacy player or world data cannot be read or has an
invalid structure, the server refuses to load it rather than replacing it with
empty data. A room with invalid state is likewise unavailable. Keep the affected
files and their backups intact and inspect the server error before recovery.

## Controls and pages

The main-menu buttons use 24×8 pixel animations, scaled proportionally and
center-cropped to fill each button; reduced-motion preferences show still images
instead. The home page includes shortcuts to resource categories.
The lobby resource center lets players select Pixame Classic or Detailed Pixel
textures. The selection is saved in this browser and applied when entering a
room; textures missing from Detailed Pixel use Pixame Classic. Other resources
are examples or concepts. The My Mods page is a preview only: installation, enabling,
per-room mod selection and compatibility checking are not implemented. It does not
download, install, sell, or upload resources; existing mechanical content is
part of the game rather than an installable mod.
The room options are separate main-menu pages. Settings, inventory, crafting,
furnaces and the creative palette open over the full screen. The players icon
sits beside the settings icon, while the in-game chat box stays at the upper
left. The lobby has no public chat; friends and private messages remain available.
In a room, players and special features open in separate centered windows over
a blurred background. Special features have TP and TRIBE tabs stacked vertically.
The main menu and inventory windows use pixel-style
lettering and stepped corners. Inventory, crafting table and furnace windows
place their functional area above the backpack and hotbar. The personal crafting
result appears as an item slot; its tooltip identifies the item and quantity.
Crafting input slots identify their position and contents for assistive tools.
Settings uses tabs for controls, graphics and camera options; exit the room from its
upper-left button. Coordinates can be enabled in graphics and display settings
and show the player's block position at their feet. The hotbar has nine item
slots (keys 1–9) and includes the special-menu and inventory buttons in its frame.
Existing eight-slot profiles gain an empty ninth slot. Outdated eight-slot
clients cannot overwrite a nine-slot profile and must refresh before saving.
The active in-game hotbar slot enlarges smoothly. In the player inventory,
mouse-hovered slots enlarge without highlighting the previously active hotbar
slot; touch selection remains visible.
Other interactive controls enlarge on mouse hover, with a larger effect for
item and crafting slots. Controls respect reduced-motion preferences.
Decorative headings and explanatory text are kept to a minimum, while controls,
input prompts, status messages and item counts remain visible.
Supported browsers blur the scene behind open
panels; devices requesting reduced transparency retain opaque panels.
On a new default configuration, Tab or E opens the inventory, P changes
camera, and T or Enter focuses chat. Use E or Escape to close the inventory;
Tab navigates controls while it is open. Existing saved key bindings are
preserved and can be changed in settings.

## Equipment and player combat

The inventory shows the player and four equipment slots. Select a matching item
and click its slot, or drag it there; click an equipped item to return it to the
inventory. Iron, gold and diamond helmets, chestplates, leggings and boots are
crafted at a crafting table using ingots or diamonds. Arrange the material as
helmet (5), chestplate (8), leggings (7) or boots (4). Equipped items are saved
with the room inventory and appear on the player.

Wooden and stone tools and swords use planks for their handles; sticks are no
longer craftable. Existing saved stick stacks are converted one-for-one to oak
planks in their original inventory slots when loaded.

Player-versus-player combat is enabled in rooms. Aim at another player and use
the mining/attack control; the server applies a 0.6-second attack cooldown.
Players have 20 health. An unarmed hit deals 1 damage, a wooden sword 4 and a
stone sword 5 before armor reduction. Armor reduces player damage by 4% per
defense point, up to 80%. Fall and drowning damage are not enabled. Health does
not regenerate and resets when the server restarts. The health bar shows the
current and maximum health. On death players immediately
respawn at the room spawn with their items and equipment intact and receive
two seconds of respawn protection.

Spark blocks and items are no longer supported. When an older room is loaded,
its saved Spark blocks and inventory stacks are removed, while other blocks,
items, and recorded terrain removals are kept. Local inventory saves also drop
the retired items when opened.

## Relics

Relic sites generate deterministically in every room, including existing worlds,
away from spawn. Alongside the original pillars, explorers can find ruined towers,
arches, shelters and dry wells, with materials adapted to the local terrain. These are
original designs inspired by the variety and biome-aware placement of the local
structure references, not imported structures. Sites can appear near older
buildings; existing placed or removed block coordinates take precedence. The
structures contain no loot chests. Relic Stone and Prism Tiles use
the current stone texture as their base, with weathered or carved details.
Mine Relic Stone and arrange four in a 2×2 square to craft four Prism Tiles for building.

## Underground ores

Coal, iron, zinc, gold and diamond generate as connected irregular veins. Ordinary
veins have about eight blocks; veins near natural caves and mountain tunnels
are more frequent but have about three blocks before cave air or edits remove
any. Gold occurs at
Y ≤ -8 and diamond at Y ≤ -15; the bottom layer is bedrock. A wooden or stone
pickaxe yields coal, while gold and diamond require a stone pickaxe. Gold ore
can be smelted into gold ingots. Coal can fuel a furnace (one item per ore)
or be combined with a plank to craft four torches. Iron retains its existing
mining behavior. Mining coal, gold or diamond with an unsuitable tool destroys
the ore without a drop. Zinc ore follows iron's existing mining behavior and
smelts into zinc ingots.

The changed generation also applies to previously visited rooms: unedited
natural underground blocks may change type, but saved placements and removals
still take precedence.

Iron and zinc ingots each craft into nine corresponding nuggets; nine nuggets
craft back into one ingot. A press workbench is crafted with mixed planks at
the left and right of the top two rows, an iron ingot at top center, a zinc
ingot at center and three stone along the bottom. On the press workbench only,
arrange iron and zinc nuggets diagonally in a 2×2 checkerboard (iron in the
upper-left) to make two galvanized iron ingots.

## Mechanical components

The experimental official `mods/mechanics.pixmod` contains mechanical definitions,
recipes, models, server-side transmission logic and textures. The server verifies
the bundled archive against its built-in SHA-256 hash before loading its code;
it does not load arbitrary uploaded mods. Mechanical gameplay is still enabled
in every room. Room-specific selection, unknown-block handling, inventory
conversion and a general mod loader are not implemented yet.
In the in-game Settings, MODS shows the official package actually loaded by
the server and a Browse Mods list. Player-made packages, importing mods and
installing or disabling mods from this screen are not available yet. Room
management is in the ROOM SETTINGS category and remains restricted to room
owners and co-owners.

After changing the mechanical package sources, run
`node scripts/build-mechanics-pixmod.js` and update the official digest in
`mods/mechanics-package.js`. The game refuses to start if the bundled package
is missing or its hash does not match.

On a crafting table, two galvanized iron ingots vertically make four shafts.
For a turn crank, put a shaft at the top left and planks at the top right and
middle right. Four planks around a shaft make a small gear; four planks around
a small gear make a large gear. Plank species can be mixed.

Place a component against a block face to select its axis. Place the crank
against the end of a shaft, then right-click the crank once per turn (or use
the mobile interaction button). A turn lasts 1.875 seconds at 32 RPM; further
clicks on the same connected network are rejected until it stops. The crank's
capacity is 256 SU; no powered machines or load calculation are included yet.
Adjacent components transmit along their common axis. Adjacent gears with
parallel axes also mesh across their axes, reversing direction: a large gear
drives a small one at twice its speed, and a small gear drives a large one at
half speed. This first version connects neighboring parallel-axis components
only; it does not simulate perpendicular gearing.

Turns and component orientations are synchronized within each room. Nearby
mechanical edits are blocked until a turn finishes; conflicting or oversized
networks cannot be started. Server restarts stop any active turn and reset
rotation angles, but preserve placed components and their orientations.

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
The ignore rules also exclude new dependency and environment files, but do not
automatically stop tracking files already committed.

## Chat and friends

The players icon shows players in the current room, with an ADD button
when no friendship or request exists. Players who have blocked each other are
not listed. The room player list is not shown on the main menu.

Click the chat input or press T or Enter to focus it. Press Enter to send a
message or Escape to stop typing. General messages go to all rooms. Messages and join/leave
notices are temporary and are not replayed after reconnecting. Other players'
names appear above their avatars. Open SPECIAL → FRIENDS in a room, or FRIENDS
on the main menu, to search for players, send or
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

### Teleporting

Open PLAYERS to see players in the current room. **TP TO** asks to
teleport to that player; **BRING** invites them to teleport to you. The other
player must accept in SPECIAL → TP. Requests expire after 60 seconds and are
cancelled if either player disconnects; blocked players cannot request each
other. Teleports do not cross rooms.

In SPECIAL → TP, save the current location by name, return to a point, or delete
it. Each account can save up to five private points per room; points persist
in that room's `teleports.json` and should be included in backups. Teleporting
looks for a nearby clear, supported landing and fails if none is found.

### Tribes

In a room, open SPECIAL → TRIBE to create a tribe, invite a player by username,
accept or decline an invitation, or leave. Each player can belong to one tribe
per room. Invitations can be accepted in the room where they were sent: the
SPECIAL shows a notification dot and TRIBE shows the pending count, including after reconnect.
An online invitee elsewhere sees a chat notice naming that room; private room
access still requires a separate room invitation. The leader can appoint
co-leaders, who can manage lower roles. Leaders and co-leaders can set a
custom title for administrators, post an announcement, and restore removed
members who have not joined another tribe. Administrators can invite players
and remove ordinary members. A leader cannot leave without disbanding.
Invitations remain until accepted,
declined or the tribe is disbanded; joining or creating a tribe clears the
player's other invitations in that room. Blocked players cannot be invited or
accept an invitation. Tribe names may use letters, numbers, underscores and
hyphens. Tribes and invitations are stored in the room's `tribes.json`;
include it in server backups.

Online tribe members see teammate name and distance markers, including through
terrain and at the screen edge when teammates are outside the view. Their
positions are supplied by their clients.

Craft a tribe protector at a workbench using eight stone around one diamond.
Its texture has four diamonds in a 2×2 arrangement surrounded by stone.
Only a tribe leader can place one, and only one can exist per 32×32 chunk;
it protects the full height of that chunk. Only the tribe leader can edit
blocks or use furnaces there, including the protector itself. Remove all
protectors before disbanding the tribe. World edits wait for server confirmation;
if confirmation is lost, reload before continuing and check the world and
inventory, since the server may have saved the edit without confirming it.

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
switches it manually. Touch the left half of the game view to bring up the
floating joystick; movement speed increases with the distance pushed. Drag
the right half to look around. Hold MINE to break a block, tap PLACE to place
or interact, and use JUMP to jump. Hold CROUCH / DOWN to crouch or dive;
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

The local and multiplayer avatars use `player.json` and the matching 64?64
`player_texture.png`. They use simple alternating arm and leg swings for
movement, a crouching pose, a swimming pose, and a repeated mining swing on the
selected hand. In first person, the hand and held item bob gently while walking
and move forward when mining. The invisible first-person body still casts a
shadow, and arms retract around solid blocks. Sprint braking still affects
movement but no longer has a separate animation.

In the lobby, open RESOURCE CENTER → MODS → PLAYER SKINS to load, choose or
unload skin packages. Classic is always available; four official packages can
be loaded or downloaded there. Imported packages and the selection are stored
in this browser (at most ten packages); unloading does not delete the original
file. Other players in the same public or private room can see the chosen skin.
Importing a package requires HTTPS or localhost because it uses the browser's
secure cryptography API.
The server holds its pixel data only while the player is connected; it does not
save uploaded skins to the world or account.

RESOURCE CENTER → MODS → WARDROBE has character cards and a rotatable 3D preview.
It offers Classic, loaded packages, Star Robot, Ember Fox, Grove Guardian,
Frost Knight and Comet Mage 3D characters, Sky Wings and Bunny Ears. The 3D
characters have animated themed particles; Sky Wings move and sparkle. Regular
skin atlases include hair across the rear and sides of the head, and the Frost
Knight helmet wraps around the back. Five previously listed skin packages are
no longer advertised; packages already loaded or downloaded remain usable.
Select a character and accessory independently, then use the look. Manage or
download the listed packages through PLAYER SKINS. The choice is stored in this browser
and applies when entering a room; others in the room can see it. 3D characters
replace the skin's appearance while selected; the Comet Mage's oversized bent
hat and the Frost Knight's helmet are cosmetic. These cosmetics are free to try for
now, payment is not available, and they do not change gameplay or equipment.

A `.pixskin` is a ZIP of at most 32 KB containing exactly `manifest.json` and
`skin.png` at the root. The manifest is UTF-8 JSON such as
`{"format":1,"name":"My Skin"}`; names are 1–32 characters. The PNG must be
64×64 pixels, use the player model's texture layout, and be at most 24 KB.
Packages contain image data only; scripts and other files are not allowed.
The official atlases can be regenerated with
`python scripts/generate-player-skins.py` (requires Pillow), then packaged
with `node scripts/build-player-skin-packages.js`.

Custom animation playback and the `animation` URL parameter are disabled; the
original animation assets and conversion tool remain available as source files.

## Distant terrain

Complete block and cave detail is kept within 80 blocks of the player. By default,
surface textures remain full resolution within a 15-chunk radius, then switch
directly to simplified textured terrain and tree silhouettes out to 128 chunks.
Outside the fully detailed area, exposed slopes retain individual grass, dirt,
stone and sand blocks rather than stretching one surface texture down a mountain.
The low-quality mesh uses smaller terrain samples near the detailed boundary
and progressively larger ones farther away; it is not individual blocks.
In SETTINGS, the high-quality radius can be adjusted from 3 to 16 chunks and
the low-quality radius from 4 to 256 chunks, always larger than the high radius.
Lower radii reduce terrain memory use; changes apply when the slider is released
and are saved on this device. Existing saved distances are preserved.

GRAPHICS & DISPLAY also has SHADOWS and PIXELATED SHADOWS. Pixelated shadows
align their sample grid to block faces and use stepped, partially shaded pixels
around the edges; SHADOW PIXELS PER BLOCK adjusts the grid from 1 to 16 pixels
per block. Pixelated edges add extra work to 4K sun ray tracing. Turning shadows off also
disables ray-traced sun shadows and lighting-effects contact shadows. The
ANTIALIASING setting is saved immediately but requires reloading the game; when
lighting effects are enabled, antialiasing requires WebGL 2 and can use more
GPU memory. Actual multisampling depends on device support.

The experimental **4K SUN RAY TRACING** setting is off by default. It renders
at 3840×2160 with a 4096×4096 sun shadow map,
and traces sunlight through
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
Block textures and generated item artwork use an 8×8 pixel grid; supplied
8×8 item and block images remain unchanged.
Trees have varied shapes and
branches; different species drop and place their own wood and leaves. Existing
`wood`, `leaves` and `planks` saves remain oak. Each tree species crafts its
own textured planks; all plank types can be mixed in wooden recipes and used
as furnace fuel.
Short grass uses the texture pack's `short_grass.png`; tall grass and ferns add
two natural, collectible variants on grassy terrain. Grass has a 10% chance to
drop wheat when harvested. Wild tomato, cucumber, and lettuce plants also grow sparsely
on grassy terrain and yield their vegetables when harvested. These are the
first cooking ingredients; crop planting and growth are not implemented yet.
Craft a Cooking Station from four stone and four planks, then interact with it
to make Garden Salad (tomato + cucumber), Leafy Salad (lettuce + tomato + cucumber),
Tomato Soup (two tomatoes + wheat), or Flatbread (two wheat). Prepared foods are collectibles and have no hunger or
health effects.
River water spreads only into open cells and does not replace solid riverbanks.

Natural underground caves include mossy, icy and glowing mushroom areas.
Frozen regions generate icy caves underneath, and some cave floors contain
small 3–4-block depressions filled with water blocks. Caves change elevation
and may contain narrow, deep ravines. Mountain ranges also contain winding
natural tunnels with winding passages, uneven floors and arched, irregular roofs,
and more frequent abandoned mine passages that slope deeper into the mountains,
with wooden supports and exposed ores. Natural cave entrances near the surface
are narrower. Underground caves and surface canyons are also more common.

Village buildings and connected three-block-wide paths are generated
deterministically on suitable terrain, including existing rooms. Each village
has 3–15 irregularly placed houses with varied shapes and heights. Existing
block edits take precedence, but changes to village generation can alter
unedited buildings around them.

Villagers and untamed dogs wander along village roads. Right-click a dog (or
use the mobile place button while aiming at it) to tame it; multiple dogs can
follow the same player. Dog ownership is saved per room and survives server
restarts. Villager trading, currency and village chest rewards are not yet implemented.

The terrain generator applies to all rooms. It produces more high mountains,
deep winding canyons and small surface pits alongside flat areas, rounded hills
and rivers. Natural trees vary in height and have two to five branches.
Player edits and saves are retained, but previously generated natural terrain,
trees and cave openings can change around or beneath existing builds when the
updated game is deployed.
