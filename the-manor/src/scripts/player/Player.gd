class_name Player
extends CharacterBody3D
## Daniel — first-person controller. The camera sits at eye height and the hands are a ViewModel on the
## camera; the full-body rig still runs underneath, drawn only as a shadow so he stays grounded in the room.

signal died
signal fired(hit: Dictionary)
signal interacted(target)

# Running is only a little quicker than walking, forward only, and loud: every running step carries through the house.
# Backing off and side-stepping are slower than walking on, so facing The Listener and retreating is never a free kite.
const WALK := 1.5
const RUN := 2.1
const CROUCH := 0.7
const AIM := 1.0
const BACK_K := 0.6
const STRAFE_K := 0.75
# ground acceleration, m/s²: quick off the mark, a couple of steps to stop
const ACCEL_START := 20.0
const ACCEL_STOP := 15.0
const GRAVITY := 20.0
const EYE_H := 1.6
const EYE_H_CROUCH := 1.08
const FIRE_COOLDOWN := 0.55
const PELLETS := 9
const PELLET_DAMAGE := 11.0
const SPREAD_ADS := 0.016
const SPREAD_HIP := 0.05
## Each part of a shot's kick is separate. climb moves the real aim and part of it comes back by itself; punch and
## the gun's own spring are visual, so they can never take the aim away from the player.
const RECOIL := {
	"shotgun": {"climb": 0.042, "returns": 0.75, "punch": Vector3(0.95, 0.16, 0.34), "gun_rot": Vector3(5.2, 0.5, -1.1), "gun_pos": Vector3(0.0, 0.14, 2.0)},
	"fire_poker": {"climb": 0.0, "returns": 0.0, "punch": Vector3(0.22, 0.1, 0.1), "gun_rot": Vector3(1.0, 0.3, 0.2), "gun_pos": Vector3(0.0, 0.0, 0.4)},
}
const BODY_LAYER := 4         # shadow-only body, hidden from the camera and from the flashlight's casters
const QUICK_TURN := 0.34
const TEST_DEVICE := 77
const MAX_PITCH_UP := 1.4              # 80°: near the top of the neck, short of the view flipping
const MAX_PITCH_DOWN := -1.4
const FALL_LIMIT := -9.0               # below the lowest floor in the house
const GRIP_IN_PALM := Vector3(-0.01, 0.0, 0.0)   # stock wrist relative to the palm, gun axes

var world: World
var rig: CharacterRig
var pose: PoseModifier
var cam_pivot: Node3D
var camera: Camera3D
var vm: ViewModel
var flashlight: SpotLight3D
var shotgun: Node3D
var muzzle: Marker3D
var poker: Node3D
var muzzle_light: OmniLight3D
var muzzle_flash: MeshInstance3D
var snd_step: AudioStreamPlayer3D
var snd_gun: AudioStreamPlayer3D
var snd_misc: AudioStreamPlayer3D
var snd_mech: AudioStreamPlayer3D
var snd_cloth: AudioStreamPlayer3D
var snd_breath: AudioStreamPlayer
var chamber: Array = []        # the two shells seated in the barrels
var decals: Array = []
var _decal_i := 0

# state
var yaw := PI                 # model facing (0 = +Z)
var cam_yaw := 0.0
var cam_pitch := -0.12
var speed := 0.0
var move_dir := Vector3.ZERO
var aiming := false
var crouching := false
var running := false
var guarding := false
var hiding := false
var _aim_latched := false     # aim as a toggle (Settings): one press raises the gun, the next lowers it
var _hide_eye := EYE_H
var _hide_exit := Vector3.ZERO
var dead := false
var controls_enabled := true
var flashlight_on := false
var _aim_s := 0.0
var _crouch_s := 0.0
var _crouch := Spring3.new(90.0, 15.0)
var _death_s := 0.0
var _bob_phase := 0.0
var _look := Vector2.ZERO      # radians the view turned since the last frame
var _busy := 0.0               # seconds until the current full/upper action releases control
var _busy_kind := ""
var _fire_cd := 0.0
var _shove_cd := 0.0
var _spread := 0.0
var _turning := 0.0
var _turn_done := 0.0
var _bob_amp := 0.0
var _sway_roll := 0.0
var _t := 0.0
var _step_i := 0
var _step_smooth := 0.0        # eye height still to catch up after a step-up or a snap down a ledge
var _prev_y := 0.0
var _pivot_pos := Vector3.ZERO
var _punch := Spring3.new(115.0, 15.0)   # view kick, radians: x pitch, y yaw, z roll
var _land := Spring3.new(130.0, 15.0)    # eye height kick on landing
var _climb_owed := 0.0
var _since_shot := 9.0
var _gait := "idle"
var _exert := 0.0              # out of breath 0..1
var _breath_t := 0.0
var _breath_in := true
var _fall_speed := 0.0
var _bump_cd := 0.0
var _flinch := 0.0
var _fire_queue := 0.0         # a click just before the gun is ready still fires
var _contact_fn := Callable()  # what happens when the reaching hand arrives
var _spent := 0
var _body_on := false
var _last_safe := Vector3.ZERO
var _safe_t := 0.0
var _hint := {}
var _hint_t := 0.0
var _sticky: Variant = null
var _shells_out: Array = []
var _smoke: CPUParticles3D
var _puffs: Array = []
var _puff_i := 0
var look_without_capture := false      # tests drive the look with injected mouse events
var _moving := false
var _prev_yaw := 0.0
var _turn_rate := 0.0
var _pending := []             # [time, Callable]
var autopilot: Callable = Callable()   # tests/benchmark: returns {move: Vector2 (x right, y fwd), run, aim, look_yaw}

func setup(w: World) -> void:
	world = w
	collision_layer = World.L_PLAYER
	collision_mask = World.L_WORLD | World.L_DOOR | ArtSlice.L_PROP | World.L_ENEMY
	floor_max_angle = deg_to_rad(50.0)
	floor_snap_length = 0.5
	floor_constant_speed = true
	floor_block_on_wall = true
	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.3
	cap.height = 1.72
	cs.shape = cap
	cs.position.y = 0.86
	add_child(cs)
	add_to_group("player")
	rig = CharacterRig.new()
	rig.name = "Rig"
	add_child(rig)
	rig.build(false)
	rig.scale = Vector3.ONE * 0.97
	for m in rig.meshes:
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		m.layers = BODY_LAYER
	_build_tree()
	pose = PoseModifier.new()
	rig.skeleton.add_child(pose)
	_update_body_active()
	Settings.changed.connect(func(k): if k == "quality": _update_body_active())
	_build_camera()
	_build_weapons()
	_build_flashlight()
	_build_audio()
	_build_decals()
	_build_particles()
	vm.event.connect(_on_hands)
	_last_safe = global_position
	Game.weapon_changed.connect(func(_w): _update_weapon_visibility())
	_update_weapon_visibility()

## The body is only ever seen as a shadow, and below High no light that can cast it does. No need to animate it then.
func _update_body_active() -> void:
	_body_on = int(Settings.get_v("quality")) >= Settings.Quality.HIGH
	rig.visible = _body_on
	rig.tree.active = _body_on
	pose.active = _body_on

# ---------------------------------------------------------------- construction
func _build_tree() -> void:
	var r := rig
	# locomotion
	var inj := AnimationNodeBlendTree.new()
	inj.add_node("w", r.anim("Walk")); inj.add_node("z", r.anim("Zombie_Walk_Fwd")); var b2 := AnimationNodeBlend2.new(); inj.add_node("b", b2)
	inj.connect_node("b", 0, "w"); inj.connect_node("b", 1, "z"); inj.connect_node("output", 0, "b")
	r.add_selector("loco", {"idle": "Idle", "walk": "Walk", "walk_back": r.anim("Walk", true), "run": "Jog_Fwd", "crouch_idle": "Crouch_Idle",
		"crouch_walk": "Crouch_Fwd", "crouch_back": r.anim("Crouch_Fwd", true), "injured": inj, "aim_idle": "Pistol_Idle"}, 0.22)
	# weapon hold (upper body) — lowered pistol / knife ready / flashlight-ready arm
	r.add_selector("hold_sel", {"pistol": "Pistol_Idle", "knife": "Sword_Idle"}, 0.2, false)
	var hold := AnimationNodeBlend2.new(); r.filter_upper(hold, true, false, false); r.bt.add_node("hold", hold)
	r.bt.connect_node("hold", 0, "loco"); r.bt.connect_node("hold", 1, "hold_sel")
	# guard (Space held)
	r.bt.add_node("guard_anim", r.anim("Idle_Shield"))
	var guard := AnimationNodeBlend2.new(); r.filter_upper(guard); r.bt.add_node("guard", guard)
	r.bt.connect_node("guard", 0, "hold"); r.bt.connect_node("guard", 1, "guard_anim")
	# aim: pitch blend space (down / neutral / up), upper body only
	var bs := AnimationNodeBlendSpace1D.new()
	bs.add_blend_point(r.anim("Pistol_Aim_Down"), -1.0, -1, &"down"); bs.add_blend_point(r.anim("Pistol_Aim_Neutral"), 0.0, -1, &"neutral"); bs.add_blend_point(r.anim("Pistol_Aim_Up"), 1.0, -1, &"up")
	bs.min_space = -1.0; bs.max_space = 1.0
	r.bt.add_node("aim_bs", bs)
	var aim := AnimationNodeBlend2.new(); r.filter_upper(aim); r.bt.add_node("aim", aim)
	r.bt.connect_node("aim", 0, "guard"); r.bt.connect_node("aim", 1, "aim_bs")
	# upper-body one-shots: shoot, reload, heal
	r.add_selector("up_sel", {"shoot": "Pistol_Shoot", "reload": "Pistol_Reload", "heal": "Consume"}, 0.0, true)
	var up := AnimationNodeOneShot.new(); r.filter_upper(up); up.fadein_time = 0.06; up.fadeout_time = 0.18; r.bt.add_node("up_act", up)
	r.bt.connect_node("up_act", 0, "aim"); r.bt.connect_node("up_act", 1, "up_sel")
	# full-body one-shots: interact, pick up, knife, shove, hits, quick turn
	r.add_selector("full_sel", {"interact": "Interact", "pickup": "PickUp_Table", "knife": "Sword_Regular_A", "shove": "Punch_Cross",
		"hit": "Hit_Chest", "hit_head": "Hit_Head", "knockback": "Hit_Knockback", "turn": "Walk"}, 0.0, true)
	var full := AnimationNodeOneShot.new(); full.fadein_time = 0.08; full.fadeout_time = 0.2; r.bt.add_node("full_act", full)
	r.bt.connect_node("full_act", 0, "up_act"); r.bt.connect_node("full_act", 1, "full_sel")
	# life
	var life := AnimationNodeTransition.new(); life.xfade_time = 0.25; life.input_count = 2; life.set_input_name(0, "alive"); life.set_input_name(1, "dead")
	r.bt.add_node("life", life); r.bt.add_node("death", r.anim("Death01"))
	r.bt.connect_node("life", 0, "full_act"); r.bt.connect_node("life", 1, "death")
	r.bt.connect_node("output", 0, "life")
	r.tree.active = true
	r.blend("hold", 0.0); r.blend("guard", 0.0); r.blend("aim", 0.0)
	r.tree.set("parameters/loco/injured/b/blend_amount", 0.4)

## Weapon offsets in hand-bone space, derived from the clip poses so the gun sits in the palm with the
## barrel along the forearm-aim line (Pistol_Aim_Neutral) and the knife across the fist (Sword_Idle).
func _hand_offsets() -> Dictionary:
	var r := vm.rig
	var ap := AnimationPlayer.new()
	r.model.add_child(ap)
	ap.root_node = NodePath("..")
	ap.add_animation_library("ual", CharacterRig.library())
	r.tree.active = false
	var sk := r.skeleton
	var res := {}
	for clip in ["Pistol_Aim_Neutral", "Sword_Idle"]:
		ap.play("ual/" + clip); ap.seek(0.0, true); ap.advance(0.0)
		var H := sk.get_bone_global_pose(sk.find_bone("hand_r"))
		var mid := sk.get_bone_global_pose(sk.find_bone("middle_01_r")).origin
		var idx := sk.get_bone_global_pose(sk.find_bone("index_01_r")).origin
		var pky := sk.get_bone_global_pose(sk.find_bone("pinky_01_r")).origin
		var fingers := (mid - H.origin).normalized()
		var palm := H.origin + fingers * 0.07
		if clip == "Pistol_Aim_Neutral":
			# barrel (+X pistol) along aim forward (+Z), up (+Y) world up, grip point at the palm
			var B := Basis(Vector3(0, 0, 1), Vector3(0, 1, 0), Vector3(-1, 0, 0))
			var G := Transform3D(B, palm + B * GRIP_IN_PALM)
			res.pistol = H.affine_inverse() * G
		else:
			var blade := (idx - pky).normalized()
			var side := fingers.cross(blade).normalized()
			var B2 := Basis(side, blade, side.cross(blade)).orthonormalized()
			res.knife = H.affine_inverse() * Transform3D(B2, palm)
	ap.queue_free()
	r.tree.active = true
	return res

func _build_weapons() -> void:
	var off := _hand_offsets()
	shotgun = _make_shotgun()
	muzzle = Marker3D.new(); muzzle.position = Vector3(0.625, 0.072, 0.0); shotgun.add_child(muzzle)
	vm.rig.attach("hand_r", shotgun, off.pistol)
	vm.calibrate_sights(Vector3(0.62, 0.108, 0.0), off.pistol)     # the rib along the top of the barrels is the sight
	poker = _make_poker()
	vm.rig.attach("hand_r", poker, off.knife)
	muzzle_light = OmniLight3D.new(); muzzle_light.light_color = Color(1.0, 0.75, 0.45); muzzle_light.omni_range = 8.0; muzzle_light.light_energy = 0.0
	muzzle_light.shadow_enabled = false; muzzle.add_child(muzzle_light)
	muzzle_flash = MeshInstance3D.new()
	var q := QuadMesh.new(); q.size = Vector2(0.42, 0.42); muzzle_flash.mesh = q
	var fm := StandardMaterial3D.new(); fm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; fm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	fm.albedo_texture = _flash_texture(); fm.albedo_color = Color(1.0, 0.7, 0.35); fm.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED; fm.no_depth_test = false
	fm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	muzzle_flash.material_override = fm; muzzle_flash.visible = false; muzzle_flash.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	muzzle_flash.position = Vector3(0.08, 0, 0); muzzle.add_child(muzzle_flash)
	vm.adopt(shotgun)
	vm.adopt(poker)
	_sync_chambers()

static func _flash_texture() -> Texture2D:
	var img := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	for y in 64:
		for x in 64:
			var d := Vector2(x - 31.5, y - 31.5) / 32.0
			var a := atan2(d.y, d.x)
			var star := 0.55 + 0.45 * pow(absf(cos(a * 3.0)), 6.0)
			var v := clampf(1.0 - d.length() / star, 0.0, 1.0)
			img.set_pixel(x, y, Color(1, 1, 1, v * v))
	return ImageTexture.create_from_image(img)

## Real model (CC0), split so the barrels can break open: +X is the barrel, the origin is the stock wrist.
func _make_shotgun() -> Node3D:
	var g := Node3D.new(); g.name = "Shotgun"
	var dir := "res://assets/weapons/shotgun/shotgun_"
	var base := StandardMaterial3D.new()
	base.albedo_texture = load(dir + "D.png")
	base.roughness_texture = load(dir + "R.png"); base.roughness = 1.0
	base.ao_enabled = true; base.ao_texture = load(dir + "AO.png"); base.ao_light_affect = 0.3
	var wood: StandardMaterial3D = base.duplicate()
	wood.albedo_color = Color(0.95, 0.8, 0.68)
	# no reflection probes in this renderer setup, so real metalness would read as black: worn steel, lit like a dark solid
	var steel: StandardMaterial3D = base.duplicate()
	steel.albedo_color = Color(0.58, 0.58, 0.6); steel.metallic = 0.15
	var body := _gun_part(dir + "body.obj", wood, steel)
	g.add_child(body)
	vm.barrels = _gun_part(dir + "barrels.obj", wood, steel)
	vm.barrels.position = Vector3(0.245, 0.019, 0.0)
	g.add_child(vm.barrels)
	for z in [-0.018, 0.018]:
		var shell := make_shell()
		shell.position = Vector3(-0.09, 0.054, z)
		vm.barrels.add_child(shell)
		chamber.append(shell)
	return g

static func _gun_part(path: String, wood: Material, steel: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = load(path)
	for s in mi.mesh.get_surface_count():
		mi.set_surface_override_material(s, wood if "Wood" in mi.mesh.surface_get_name(s) else steel)
	return mi

## A 12-gauge shell, long axis on X, rim at the origin. Paper hull, brass head.
static func make_shell() -> Node3D:
	var root := Node3D.new()
	var hull := MeshInstance3D.new()
	var c := CylinderMesh.new(); c.top_radius = 0.0092; c.bottom_radius = 0.0092; c.height = 0.066; c.radial_segments = 10
	hull.mesh = c; hull.rotation.z = PI / 2; hull.position.x = 0.033
	var paper := StandardMaterial3D.new(); paper.albedo_color = Color(0.3, 0.07, 0.05); paper.roughness = 0.8
	hull.material_override = paper
	root.add_child(hull)
	var head := MeshInstance3D.new()
	var b := CylinderMesh.new(); b.top_radius = 0.0098; b.bottom_radius = 0.0098; b.height = 0.016; b.radial_segments = 10
	head.mesh = b; head.rotation.z = PI / 2; head.position.x = 0.008
	var brass := StandardMaterial3D.new(); brass.albedo_color = Color(0.42, 0.32, 0.14); brass.metallic = 0.7; brass.roughness = 0.5
	head.material_override = brass
	root.add_child(head)
	return root

func _sync_chambers() -> void:
	for i in chamber.size():
		chamber[i].visible = i < Game.mag + _spent

func _make_poker() -> Node3D:
	var k := Node3D.new(); k.name = "Poker"
	var iron := StandardMaterial3D.new(); iron.albedo_color = Color(0.1, 0.095, 0.09); iron.metallic = 0.85; iron.roughness = 0.65
	var rod := MeshInstance3D.new(); var c := CylinderMesh.new(); c.top_radius = 0.008; c.bottom_radius = 0.009; c.height = 0.62; c.radial_segments = 8
	rod.mesh = c; rod.position = Vector3(0, 0.27, 0); rod.material_override = iron; k.add_child(rod)
	var hook := MeshInstance3D.new(); var hb := BoxMesh.new(); hb.size = Vector3(0.06, 0.012, 0.012); hook.mesh = hb; hook.position = Vector3(0.03, 0.56, 0); hook.material_override = iron; k.add_child(hook)
	var grip := MeshInstance3D.new(); var gm := CylinderMesh.new(); gm.top_radius = 0.016; gm.bottom_radius = 0.016; gm.height = 0.11; grip.mesh = gm; grip.material_override = iron; k.add_child(grip)
	return k

func _build_camera() -> void:
	cam_pivot = Node3D.new(); cam_pivot.name = "CamPivot"; cam_pivot.top_level = true
	cam_pivot.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF   # moved every rendered frame
	add_child(cam_pivot)
	camera = Camera3D.new(); camera.near = 0.05; camera.far = 120.0; camera.fov = Settings.get_v("cam_fov")
	camera.cull_mask = (1 << 20) - 1 - BODY_LAYER
	cam_pivot.add_child(camera)
	camera.current = true
	_pivot_pos = global_position + Vector3(0, EYE_H, 0)
	cam_yaw = rotation.y + PI
	vm = ViewModel.new(); vm.name = "ViewModel"
	camera.add_child(vm)
	vm.setup()

func _build_flashlight() -> void:
	flashlight = SpotLight3D.new(); flashlight.name = "Flashlight"; flashlight.top_level = true
	flashlight.physics_interpolation_mode = Node.PHYSICS_INTERPOLATION_MODE_OFF
	flashlight.light_color = Color(0.93, 0.96, 1.0); flashlight.light_energy = 11.0; flashlight.spot_range = 18.0
	flashlight.spot_angle = 30.0; flashlight.spot_angle_attenuation = 0.9; flashlight.spot_attenuation = 1.3
	flashlight.light_specular = 0.2
	flashlight.shadow_enabled = true; flashlight.shadow_bias = 0.04; flashlight.light_volumetric_fog_energy = 1.4
	flashlight.shadow_caster_mask = 1   # held at head height: Daniel's own body must not block the beam
	flashlight.light_projector = _beam_texture()
	flashlight.visible = false
	add_child(flashlight)

## Not an even disc: a hot core, a dimmer spill and a faint ring from the old reflector.
static func _beam_texture() -> Texture2D:
	var img := Image.create(128, 128, true, Image.FORMAT_L8)
	for y in 128:
		for x in 128:
			var d := Vector2(x - 63.5, y - 63.5).length() / 64.0
			var core := pow(clampf(1.0 - d / 0.55, 0.0, 1.0), 1.3)
			var spill := clampf(1.0 - d, 0.0, 1.0) * 0.32
			var ring := exp(-pow((d - 0.42) / 0.05, 2.0)) * 0.07
			var v := clampf(core * 0.7 + spill + ring, 0.0, 1.0)
			img.set_pixel(x, y, Color(v, v, v))
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)

func _build_audio() -> void:
	for n in ["snd_step", "snd_gun", "snd_misc", "snd_mech", "snd_cloth"]:
		var p := AudioStreamPlayer3D.new(); p.bus = "SFX"; p.max_distance = 40.0; p.unit_size = 3.0
		add_child(p); set(n, p)
	snd_step.position.y = 0.05
	snd_breath = AudioStreamPlayer.new(); snd_breath.bus = "SFX"
	add_child(snd_breath)

func _build_decals() -> void:
	var tex := _hole_texture()
	for i in 40:
		var d := Decal.new(); d.size = Vector3(0.05, 0.05, 0.05); d.texture_albedo = tex; d.top_level = true
		d.visible = false; d.cull_mask = ((1 << 20) - 1) & ~(ViewModel.LAYER | BODY_LAYER); d.upper_fade = 0.2; d.lower_fade = 0.2
		add_child(d); decals.append(d)

func _build_particles() -> void:
	_smoke = _make_puff(Color(0.5, 0.5, 0.5, 0.16), 10, 0.9, 0.5)
	_smoke.spread = 16.0
	for i in 2:
		_puffs.append(_make_puff(Color(0.4, 0.38, 0.34, 0.5), 10, 0.45, 1.2))

func _make_puff(color: Color, amount: int, life: float, speed_max: float) -> CPUParticles3D:
	var c := CPUParticles3D.new()
	c.top_level = true; c.emitting = false; c.one_shot = true; c.explosiveness = 1.0; c.amount = amount; c.lifetime = life
	c.local_coords = false; c.spread = 55.0; c.gravity = Vector3(0, -1.0, 0)
	c.initial_velocity_min = speed_max * 0.3; c.initial_velocity_max = speed_max
	c.scale_amount_min = 0.5; c.scale_amount_max = 1.2
	var q := QuadMesh.new(); q.size = Vector2(0.14, 0.14)
	var m := StandardMaterial3D.new(); m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED; m.albedo_color = color; m.albedo_texture = _flash_soft(); m.vertex_color_use_as_albedo = true
	q.material = m
	c.mesh = q
	c.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var ramp := Gradient.new(); ramp.set_color(0, Color(1, 1, 1, 1)); ramp.set_color(1, Color(1, 1, 1, 0))
	c.color_ramp = ramp
	add_child(c)
	return c

static var _soft: Texture2D
static func _flash_soft() -> Texture2D:
	if _soft:
		return _soft
	var img := Image.create(32, 32, false, Image.FORMAT_RGBA8)
	for y in 32:
		for x in 32:
			var d := Vector2(x - 15.5, y - 15.5).length() / 16.0
			img.set_pixel(x, y, Color(1, 1, 1, clampf(1.0 - d, 0.0, 1.0)))
	_soft = ImageTexture.create_from_image(img)
	return _soft

func _puff(at: Vector3, n: Vector3, color: Color) -> void:
	var c: CPUParticles3D = _puffs[_puff_i]
	_puff_i = (_puff_i + 1) % _puffs.size()
	c.global_position = at + n * 0.03
	c.direction = c.global_basis.inverse() * n
	c.color = color
	c.restart()

static func _hole_texture() -> Texture2D:
	var img := Image.create(64, 64, false, Image.FORMAT_RGBA8)
	var rng := RandomNumberGenerator.new(); rng.seed = 5
	for y in 64:
		for x in 64:
			var d := Vector2(x - 31.5, y - 31.5).length() / 32.0
			var n := rng.randf() * 0.15
			var hole := clampf(1.0 - (d - 0.12) / 0.06, 0.0, 1.0)
			var scorch := clampf(1.0 - (d + n) / 0.8, 0.0, 1.0) * 0.55
			var a := maxf(hole, scorch)
			img.set_pixel(x, y, Color(0.03, 0.025, 0.02, a))
	return ImageTexture.create_from_image(img)

# ---------------------------------------------------------------- input
## Look goes in _input, ahead of the UI, so no Control can ever swallow it. Each event moves the view by exactly
## its own pixels: no smoothing, acceleration or frame time involved, so the same hand movement turns the same
## angle at any frame rate.
func _input(e: InputEvent) -> void:
	if not (e is InputEventMouseMotion) or dead or not controls_enabled or autopilot.is_valid():
		return
	if look_without_capture:
		if e.device != TEST_DEVICE:     # the real pointer crossing a test window is not input
			return
	elif Input.get_mouse_mode() != Input.MOUSE_MODE_CAPTURED:
		return
	var sh: float = Settings.get_v("cam_sens_h_aim" if aiming else "cam_sens_h")
	var sv: float = Settings.get_v("cam_sens_v_aim" if aiming else "cam_sens_v")
	var dx: float = -e.relative.x * sh * 0.01
	cam_yaw = wrapf(cam_yaw + dx, -PI, PI)
	var pitch: float = cam_pitch + (e.relative.y if Settings.get_v("cam_invert_y") else -e.relative.y) * sv * 0.01
	pitch = clampf(pitch, MAX_PITCH_DOWN, MAX_PITCH_UP)
	var dy := pitch - cam_pitch
	if dy < 0.0:      # pulling down against the recoil counts: don't bring the muzzle down twice
		_climb_owed = maxf(0.0, _climb_owed + dy)
	_look += Vector2(dx, dy)
	cam_pitch = pitch

func _unhandled_input(e: InputEvent) -> void:
	if dead or not controls_enabled or autopilot.is_valid():
		return
	if hiding and not e.is_action_pressed("interact"):
		return
	if e.is_action_pressed("flashlight"):
		if Game.has("flashlight"):
			_toggle_flashlight()
		else:
			Game.say("没有手电筒。车上的手套箱里有一支。", 2.0)
	elif e.is_action_pressed("crouch") and not aiming:
		_set_crouch(not crouching if Settings.get_v("crouch_toggle") else true)
	elif e.is_action_released("crouch") and not Settings.get_v("crouch_toggle") and crouching:
		_set_crouch(false)
	elif e.is_action_pressed("aim") and Settings.get_v("aim_toggle"):
		_aim_latched = not _aim_latched
	elif e.is_action_pressed("quick_turn"):
		_quick_turn()
	elif e.is_action_pressed("reload"):
		_reload()
	elif e.is_action_pressed("heal"):
		_heal()
	elif e.is_action_pressed("interact"):
		_interact()
	elif e.is_action_pressed("weapon_next") and not aiming and _busy <= 0.0:
		_swap_weapon(1)
	elif e.is_action_pressed("weapon_prev") and not aiming and _busy <= 0.0:
		_swap_weapon(-1)
	elif e.is_action_pressed("attack"):
		_attack()
	elif e.is_action_pressed("defend"):
		_defend_pressed()

func _toggle_flashlight() -> void:
	# both hands are on the shotgun: the left comes off to reach the switch on the chest strap
	if Game.weapon == "shotgun":
		vm.start_click()
	else:
		_flashlight_click()

func _flashlight_click() -> void:
	flashlight_on = not flashlight_on
	_play(snd_misc, "torch_click.wav", -12.0, randf_range(0.96, 1.04))

func _swap_weapon(dir: int) -> void:
	Game.cycle_weapon(dir)
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -14.0)

func _set_crouch(v: bool) -> void:
	if v == crouching:
		return
	crouching = v
	# the spring carries on from where the eyes are now
	_crouch.x.x += 1.0 if not v else -1.0
	_punch.kick(Vector3(-0.1 if v else 0.14, 0.0, 0.0) * _motion())
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -16.0)

## Something shook him (a crash, an impact in the story): a directional knock that settles by itself.
func jolt_view(amount: float) -> void:
	amount *= float(Settings.get_v("cam_shake"))
	_punch.kick(Vector3(amount * 0.8, amount * 0.25, amount * 0.5))
	vm.jolt(Vector3(0.0, -0.4, 0.3) * amount)

func _motion() -> float:
	return float(Settings.get_v("cam_motion"))

# ---------------------------------------------------------------- per frame
func _physics_process(delta: float) -> void:
	_tick_pending(delta)
	_busy = maxf(0.0, _busy - delta)
	_fire_cd = maxf(0.0, _fire_cd - delta)
	_shove_cd = maxf(0.0, _shove_cd - delta)
	_bump_cd = maxf(0.0, _bump_cd - delta)
	_flinch = maxf(0.0, _flinch - delta)
	var ap := {}
	if autopilot.is_valid():
		ap = autopilot.call(delta)
	var in_v := Vector2.ZERO
	if not dead and controls_enabled:
		in_v = Input.get_vector("move_left", "move_right", "move_back", "move_forward")
		var held: bool = _aim_latched if Settings.get_v("aim_toggle") else Input.is_action_pressed("aim")
		aiming = held and Game.weapon == "shotgun" and _busy_kind != "reload" and not hiding
		if Game.weapon != "shotgun" or hiding:
			_aim_latched = false
		guarding = Input.is_action_pressed("defend") and not aiming and _busy <= 0.0
	if not ap.is_empty():
		in_v = ap.get("move", Vector2.ZERO); aiming = ap.get("aim", false)
		if ap.has("look_yaw"): cam_yaw = lerp_angle(cam_yaw, ap.look_yaw, 1.0 - exp(-delta * 6.0))
		if ap.has("look_pitch"): cam_pitch = ap.look_pitch
	if dead or hiding:
		in_v = Vector2.ZERO
	if hiding:
		velocity = Vector3.ZERO
		speed = 0.0
		return
	if aiming and crouching:
		_set_crouch(false)
	# camera-relative direction
	var cb := Basis(Vector3.UP, cam_yaw)
	var wish := (cb * Vector3.RIGHT) * in_v.x + (cb * Vector3.FORWARD) * in_v.y
	var mag := minf(1.0, wish.length())
	if mag > 0.01:
		wish /= wish.length()
	var target := 0.0
	var inj := Game.injury()
	running = false
	if mag > 0.01:
		if aiming:
			target = AIM * mag
		elif crouching:
			target = CROUCH * mag
		else:
			target = WALK * mag
		var dir_in := in_v.normalized()
		running = ap.is_empty() and not aiming and Input.is_action_pressed("sprint") and dir_in.y > 0.5 and _busy_kind == "" and inj <= 0.6
		if running:
			if crouching:
				_set_crouch(false)
			target = RUN * mag
		target *= 1.0 - (1.0 - STRAFE_K) * dir_in.x * dir_in.x - (1.0 - BACK_K) * pow(maxf(0.0, -dir_in.y), 2.0)
		if inj > 0.6:
			target *= 0.78
		if _busy_kind in ["heal", "pickup", "reload"]:
			target = minf(target, WALK * 0.7)
		if _busy_kind == "knockback":
			target *= 0.25
		elif _flinch > 0.0:
			target *= 0.6
	yaw = cam_yaw + PI             # the body always follows the view
	var hv := Vector3(velocity.x, 0.0, velocity.z)
	var want := wish * target
	var accel := ACCEL_STOP
	if target > 0.01:
		accel = ACCEL_START
		if hv.dot(want) < 0.0:
			accel = ACCEL_STOP * 1.4    # reversing: dig in
	var grounded := is_on_floor()
	if not grounded:
		accel *= 0.25
	hv = hv.move_toward(want, accel * delta)
	velocity.x = hv.x; velocity.z = hv.z
	if grounded:
		velocity.y = -0.5
	else:
		velocity.y -= GRAVITY * delta
		_fall_speed = maxf(_fall_speed, -velocity.y)
	var intended := Vector3(velocity.x, 0, velocity.z) * delta
	var before := hv.length()
	move_and_slide()
	StepUp.try_step(self, intended)
	var pos_y := global_position.y
	# a jump in height no ramp could make (step-up, snap down a ledge): the eyes catch up, the world doesn't pop
	if grounded and absf(pos_y - _prev_y) > maxf(0.06, before * delta * 1.2) and absf(pos_y - _prev_y) < 0.8:
		_step_smooth -= pos_y - _prev_y
	_prev_y = pos_y
	var real := Vector2(get_real_velocity().x, get_real_velocity().z).length()
	speed = real
	move_dir = hv.normalized() if hv.length() > 0.05 else move_dir
	if not grounded and is_on_floor():
		_landed(_fall_speed)
	if is_on_floor():
		_fall_speed = 0.0
	_wall_bump(before, real)
	rig.rotation.y = yaw
	_turn_rate = wrapf(yaw - _prev_yaw, -PI, PI) / maxf(delta, 0.001)
	_prev_yaw = yaw
	if _body_on:
		_animate(delta, real)
	_safety_net(delta)
	if world:
		world.set_player_room(world.room_at(global_position + Vector3(0, 0.5, 0)))

func _landed(fall: float) -> void:
	if fall < 2.0:
		return
	var k := clampf(fall / 6.0, 0.0, 1.0)
	_land.kick(Vector3(0, -0.9 * k, 0) * _motion())
	_punch.kick(Vector3(-0.5 * k, 0, 0) * _motion())
	vm.jolt(Vector3(0, -0.5 * k, 0))
	_footstep(-2.0)
	NoiseBus.emit_noise(global_position, 5.0 + 5.0 * k, "step", self)

## Running shoulder-first into a wall is felt and heard, once.
func _wall_bump(before: float, after: float) -> void:
	if _bump_cd > 0.0 or before < 3.0 or before - after < 1.8 or not is_on_wall():
		return
	_bump_cd = 0.8
	var n := get_wall_normal()
	var side := n.dot(camera.global_basis.x)
	_punch.kick(Vector3(0.25, 0.0, side * 0.3) * _motion())
	vm.jolt(Vector3(0.0, -0.1, 0.5))
	_play(snd_misc, "body_bump.wav", -8.0, randf_range(0.9, 1.1))
	NoiseBus.emit_noise(global_position, 5.0, "step", self)

## Should never run: every hole in the map is a bug to fix in the map. If one is missed he is put back, and it says so.
func _safety_net(delta: float) -> void:
	_safe_t += delta
	if is_on_floor() and _safe_t > 1.0:
		_safe_t = 0.0
		_last_safe = global_position
	if global_position.y < FALL_LIMIT:
		push_warning("fell out of the map near %s (room %s)" % [_last_safe, world.current_room if world else ""])
		place(Transform3D(Basis(Vector3.UP, yaw), _last_safe))

func _process(delta: float) -> void:
	_t += delta
	_since_shot += delta
	_tick_turn(delta)
	_tick_recoil(delta)
	_aim_s = lerpf(_aim_s, 1.0 if aiming else 0.0, 1.0 - exp(-delta * 15.0))
	_update_camera(delta)
	_update_flashlight(delta)
	_tick_shells(delta)
	_tick_breath(delta)
	_hint_t -= delta
	if _hint_t <= 0.0:
		_hint_t = 0.066
		_hint = find_interact_target()
	if _fire_queue > 0.0:
		_fire_queue -= delta
		if _fire_cd <= 0.0 and _busy <= 0.0:
			_fire_queue = 0.0
			_shoot()
	if muzzle_light.light_energy > 0.0:
		muzzle_light.light_energy = maxf(0.0, muzzle_light.light_energy - delta * 130.0)
		if muzzle_light.light_energy <= 0.0:
			muzzle_flash.visible = false

## What the HUD shows: refreshed a few times a second and sticky, so it does not flicker at the edges.
func interact_hint() -> Dictionary:
	return _hint

func _tick_turn(delta: float) -> void:
	if _turning <= 0.0:
		return
	_turning = maxf(0.0, _turning - delta)
	var t := 1.0 - _turning / QUICK_TURN
	var e := t * t * (3.0 - 2.0 * t)
	# added to the look, not replacing it: the mouse keeps working during the turn
	cam_yaw = wrapf(cam_yaw + PI * (e - _turn_done), -PI, PI)
	_turn_done = e

func _tick_recoil(delta: float) -> void:
	if _climb_owed <= 0.0 or _since_shot < 0.14:
		return
	var r := minf(_climb_owed, delta * 0.2)
	_climb_owed -= r
	cam_pitch -= r

func _animate(delta: float, real: float) -> void:
	var r := rig
	var local := Basis(Vector3.UP, yaw).inverse() * (move_dir * real)
	var g := "idle"
	var inj := Game.injury()
	if dead:
		r.select("life", "dead")
		return
	if aiming:
		if real > 0.12:
			var back := local.z < -0.25 * real
			g = "walk_back" if back else "walk"
			r.speed_scale("loco", g, real / CharacterRig.CLIP_SPEED.Walk)
			var a := atan2(local.x, local.z)
			if back:
				a = wrapf(a - PI, -PI, PI)
			pose.twist = lerpf(pose.twist, clampf(a, -1.25, 1.25), 1.0 - exp(-delta * 10.0))
		else:
			g = "aim_idle"
			pose.twist = lerpf(pose.twist, 0.0, 1.0 - exp(-delta * 10.0))
	else:
		pose.twist = lerpf(pose.twist, 0.0, 1.0 - exp(-delta * 8.0))
		if crouching:
			g = "crouch_walk" if real > 0.1 else "crouch_idle"
			r.speed_scale("loco", "crouch_walk", maxf(0.4, real / CharacterRig.CLIP_SPEED.Crouch_Fwd))
		elif real > 2.4:
			g = "run"
			r.speed_scale("loco", "run", real / CharacterRig.CLIP_SPEED.Jog_Fwd)
		elif real > 0.12:
			g = "injured" if inj > 0.6 else "walk"
			var s := real / CharacterRig.CLIP_SPEED.Walk
			r.speed_scale("loco", "walk", maxf(0.5, s)); r.speed_scale("loco", "injured", maxf(0.5, real / 1.0))
	if _turning > 0.0:
		r.speed_scale("full_sel", "turn", 2.4)
	r.select("loco", g)
	_gait = g
	# upper-body layers
	var w := Game.weapon
	var hold_amt := 0.0
	if w == "pistol" and not aiming and g != "run":
		r.select("hold_sel", "pistol"); hold_amt = 0.55
	elif w == "knife" and not aiming:
		r.select("hold_sel", "knife"); hold_amt = 0.6
	r.blend("hold", lerpf(r.tree.get("parameters/hold/blend_amount"), hold_amt, 1.0 - exp(-delta * 8.0)))
	r.blend("guard", lerpf(r.tree.get("parameters/guard/blend_amount"), 1.0 if guarding else 0.0, 1.0 - exp(-delta * 12.0)))
	r.blend("aim", _aim_s)
	r.tree.set("parameters/aim_bs/blend_position", clampf(cam_pitch / deg_to_rad(55.0), -1.0, 1.0))
	# procedural layer: lean, banking, injury hunch, head look
	var run_k := clampf((real - 1.6) / 0.5, 0.0, 1.0)
	pose.lean_pitch = lerpf(pose.lean_pitch, 0.1 * run_k, 1.0 - exp(-delta * 6.0))
	pose.lean_roll = lerpf(pose.lean_roll, clampf(-_turn_rate * real * 0.018, -0.18, 0.18), 1.0 - exp(-delta * 6.0))
	pose.hunch = lerpf(pose.hunch, clampf((inj - 0.45) * 1.8, 0.0, 1.0), 1.0 - exp(-delta * 3.0))
	var rel_yaw := wrapf(cam_yaw + PI - yaw, -PI, PI)
	var look := 0.0 if aiming else (rel_yaw if absf(rel_yaw) < 2.0 else 0.0)
	pose.look_yaw = lerpf(pose.look_yaw, look, 1.0 - exp(-delta * 6.0))
	pose.look_pitch = lerpf(pose.look_pitch, 0.0 if aiming else cam_pitch * 0.6, 1.0 - exp(-delta * 6.0))

# ---------------------------------------------------------------- camera
## The view is locked to the body and to the mouse. Everything added here is a small, self-settling offset: the
## gait, breathing, kicks. Nothing lags the look and nothing is left over when he stops.
func _update_camera(delta: float) -> void:
	var body := get_global_transform_interpolated().origin
	var vel := get_real_velocity()
	var real := Vector2(vel.x, vel.z).length() if is_on_floor() else 0.0
	var motion := _motion()
	var bob_set: float = float(Settings.get_v("cam_bob")) * motion
	var sway_set: float = float(Settings.get_v("cam_sway")) * motion
	var crouch_target := 1.0 if crouching else 0.0
	_crouch.tick(delta)
	_crouch_s = crouch_target + _crouch.x.x
	if dead:
		_death_s = move_toward(_death_s, 1.0, delta * 1.3)
	var fall := _death_s * _death_s * (3.0 - 2.0 * _death_s)
	_step_smooth = lerpf(_step_smooth, 0.0, 1.0 - exp(-delta * 16.0))
	_land.tick(delta)
	var stand_eye: float = _hide_eye if hiding else lerpf(EYE_H, EYE_H_CROUCH, _crouch_s)
	var eye_y := body.y + lerpf(stand_eye, 0.24, fall) + _step_smooth + _land.x.y
	_pivot_pos = Vector3(body.x, eye_y, body.z)
	# gait: one half turn of the phase per footfall, so bob, sway and the sound of the step are the same event
	var run_k := clampf((real - 1.6) / 0.5, 0.0, 1.0)
	var stride: float = lerpf(0.78, 1.32, run_k) if not crouching else 0.62
	if real > 0.1 and speed_was_idle():
		_bob_phase = (floorf(_bob_phase / PI) + 0.72) * PI     # first footfall comes right after the key press
	var before := floorf(_bob_phase / PI)
	_bob_phase += real * delta * PI / stride
	if floorf(_bob_phase / PI) > before and real > 0.15 and is_on_floor():
		_footstep(real)
	_moving = real > 0.1
	_exert = clampf(_exert - delta * 0.07, 0.0, 1.0)
	var heave := maxf(_exert, Game.injury() * 0.7)
	var slope_k := 1.3 if is_on_floor() and get_floor_normal().y < 0.97 else 1.0   # stairs are felt in the knees
	var amp_to := lerpf(0.0052, 0.0135, run_k) * clampf(real / 1.6, 0.0, 1.0) * (0.6 if crouching else 1.0) * (1.0 - 0.75 * _aim_s) * slope_k
	_bob_amp = lerpf(_bob_amp, amp_to, 1.0 - exp(-delta * 11.0))
	var foot := absf(sin(_bob_phase)) - 0.5   # sharp at the footfall, round through the stride
	var side := cos(_bob_phase)
	var br_w := lerpf(1.25, 3.2, heave)
	var br := sin(_t * br_w) * lerpf(0.0013, 0.0042, heave) * (1.0 - 0.6 * _aim_s)
	var local := Basis(Vector3.UP, cam_yaw).inverse() * vel
	_sway_roll = lerpf(_sway_roll, -local.x * 0.0032, 1.0 - exp(-delta * 9.0))
	_punch.tick(delta)
	var off := Vector3(side * _bob_amp * 0.55 * sway_set, foot * 2.0 * _bob_amp * bob_set + br * motion, 0.0)
	cam_pivot.global_position = _pivot_pos + Basis(Vector3.UP, cam_yaw) * off
	var pitch := cam_pitch + _punch.x.x + cos(_t * br_w) * lerpf(0.0004, 0.0016, heave) * motion
	var roll := side * _bob_amp * 0.16 * sway_set + _sway_roll * sway_set + _punch.x.z + 1.15 * fall
	cam_pivot.rotation = Vector3(pitch, cam_yaw + _punch.x.y, roll)
	var base_fov: float = Settings.get_v("cam_fov")
	camera.fov = lerpf(camera.fov, base_fov - 12.0 * _aim_s, 1.0 - exp(-delta * 14.0))
	vm.aim_s = _aim_s
	vm.speed = real
	vm.run = false
	vm.guarding = guarding
	vm.flinching = _flinch > 0.0 or dead
	vm.torch_on = flashlight_on and not dead
	vm.bob_phase = _bob_phase
	vm.motion = motion
	vm.exert = heave
	vm.local_vel = local
	vm.tick(delta, _look)
	_look = Vector2.ZERO

func speed_was_idle() -> bool:
	return not _moving

## Straight down the view axis, where the crosshair is: what a pellet with no spread would hit.
func aim_ray(spread := 0.0) -> Dictionary:
	var from := camera.global_position
	var dir := -camera.global_basis.z
	if spread > 0.0:
		var a := randf() * TAU
		var r := sqrt(randf()) * spread       # even over the disc, not bunched at the centre
		dir = (dir + camera.global_basis.x * cos(a) * r + camera.global_basis.y * sin(a) * r).normalized()
	var q := PhysicsRayQueryParameters3D.create(from, from + dir * 60.0, World.L_WORLD | World.L_DOOR | ArtSlice.L_PROP | World.L_HITBOX, [get_rid()])
	q.collide_with_areas = true
	var r := get_world_3d().direct_space_state.intersect_ray(q)
	if r.is_empty():
		return {"position": from + dir * 60.0, "dir": dir}
	r.dir = dir
	return r

func _update_flashlight(delta: float) -> void:
	flashlight.visible = flashlight_on and not dead
	if not flashlight.visible:
		return
	# in the hand when a hand is free, otherwise on the chest strap, below and left of the eye; it is carried, not
	# welded to the view, so the beam trails a fast turn slightly and rides the gait
	var tip := vm.torch_tip()
	flashlight.global_position = tip.global_position if tip else camera.global_transform * Vector3(-0.16, -0.22, -0.05)
	var view := -camera.global_basis.z
	var wobble := camera.global_basis.x * cos(_bob_phase) * _bob_amp * 3.4 + camera.global_basis.y * sin(_t * 1.25) * 0.012
	var target := camera.global_position + view * 12.0 + wobble * _motion()
	var want := flashlight.global_transform.looking_at(target, Vector3.UP).basis
	flashlight.global_basis = flashlight.global_basis.slerp(want, 1.0 - exp(-delta * 20.0)).orthonormalized()
	# a wall a hand away would burn out: the beam eases off the closer it lands
	var q := PhysicsRayQueryParameters3D.create(camera.global_position, camera.global_position + view * 4.0, World.L_WORLD | World.L_DOOR)
	var h := get_world_3d().direct_space_state.intersect_ray(q)
	var d: float = camera.global_position.distance_to(h.position) if not h.is_empty() else 4.0
	flashlight.light_energy = lerpf(flashlight.light_energy, lerpf(2.6, 11.0, clampf(d / 3.0, 0.0, 1.0)), 1.0 - exp(-delta * 10.0))

# ---------------------------------------------------------------- actions
func _act_full(kind: String, lock: float, busy_kind := "") -> void:
	rig.select("full_sel", kind)
	rig.fire("full_act")
	_busy = lock
	_busy_kind = busy_kind if busy_kind != "" else kind
	_after(lock, func(): if _busy_kind == (busy_kind if busy_kind != "" else kind): _busy_kind = "")

func _act_upper(kind: String, lock: float) -> void:
	rig.select("up_sel", kind)
	rig.fire("up_act")
	_busy = maxf(_busy, lock)
	_busy_kind = kind
	_after(lock, func(): if _busy_kind == kind: _busy_kind = "")

func _quick_turn() -> void:
	if aiming or _turning > 0.0 or dead:
		return
	_turning = QUICK_TURN
	_turn_done = 0.0
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -13.0)

func _attack() -> void:
	if dead:
		return
	if Game.weapon == "shotgun" and (_busy > 0.0 or _fire_cd > 0.0) and _busy_kind != "reload":
		_fire_queue = 0.15
		return
	if _busy > 0.0:
		return
	match Game.weapon:
		"shotgun":
			_shoot()
		"fire_poker":
			_swing()
		_:
			pass  # unarmed: LMB does nothing (no shot from thin air)

func _kick(weapon: String) -> void:
	var r: Dictionary = RECOIL[weapon]
	var sgn := -1.0 if randf() < 0.5 else 1.0
	var k := lerpf(1.0, 0.7, _aim_s)
	var climb: float = r.climb * k
	cam_pitch = clampf(cam_pitch + climb, MAX_PITCH_DOWN, MAX_PITCH_UP)
	_climb_owed += climb * float(r.returns)
	_punch.kick(Vector3(r.punch.x, r.punch.y * sgn, r.punch.z * sgn) * k)
	vm.recoil(Vector3(r.gun_rot.x, r.gun_rot.y * sgn, r.gun_rot.z * sgn), r.gun_pos)
	_since_shot = 0.0

func _shoot() -> void:
	if _fire_cd > 0.0:
		return
	if Game.mag <= 0:
		_play(snd_gun, "dry_fire.mp3", -6.0)
		_fire_cd = 0.35
		vm.recoil(Vector3(0.5, 0, 0), Vector3(0, 0, 0.1))
		return
	_fire_cd = FIRE_COOLDOWN
	Game.mag -= 1
	_spent += 1
	Game.ammo_changed.emit(Game.mag, Game.count("shell"))
	var spread := lerpf(SPREAD_HIP, SPREAD_ADS, _aim_s)
	var center := aim_ray()
	# the muzzle must also see the target (no shooting through a door frame the camera peeks past)
	var block := {}
	if center.position.distance_to(camera.global_position) > 1.0:
		var mq := PhysicsRayQueryParameters3D.create(muzzle.global_position, center.position - center.dir * 0.05, World.L_WORLD | World.L_DOOR | ArtSlice.L_PROP, [get_rid()])
		block = get_world_3d().direct_space_state.intersect_ray(mq)
	var damage := {}     # target -> [damage, worst bone, where, direction]
	var holes := 0
	for i in PELLETS:
		var hit := aim_ray(spread)
		if not block.is_empty():
			hit = block.duplicate()
			hit.dir = center.dir
		if not hit.has("collider"):
			continue
		var c: Object = hit.collider
		if c is Area3D and c.has_meta("owner"):
			var dist: float = camera.global_position.distance_to(hit.position)
			var d: float = PELLET_DAMAGE * float(c.get_meta("mult", 1.0)) * lerpf(1.0, 0.4, clampf((dist - 8.0) / 17.0, 0.0, 1.0))
			var owner: Object = c.get_meta("owner")
			if not damage.has(owner):
				damage[owner] = [0.0, c.get_meta("bone", ""), hit.position, hit.dir]
			damage[owner][0] += d
			if c.get_meta("bone", "") == "Head":
				damage[owner][1] = "Head"
		elif holes < 6:
			holes += 1
			_bullet_hole(hit.position, hit.normal, holes == 1)
	for owner in damage:
		var e: Array = damage[owner]
		owner.take_hit(e[0], e[2], e[3], e[1])
		_puff(e[2], -e[3], Color(0.3, 0.02, 0.02))
		_play(snd_misc, "flesh_1_%d.mp3" % (1 + randi() % 3), -2.0, 1.0, e[2])
	muzzle_light.light_energy = 9.0
	muzzle_flash.visible = true
	muzzle_flash.rotation.z = randf() * TAU
	_smoke.global_position = muzzle.global_position
	_smoke.direction = _smoke.global_basis.inverse() * (-camera.global_basis.z)
	_smoke.restart()
	_play(snd_gun, "sg_blast.wav", 2.0, randf_range(0.97, 1.03))
	NoiseBus.emit_noise(global_position + Vector3(0, 1.4, 0), 23.0, "gunshot", self)
	_kick("shotgun")
	_sync_chambers()
	fired.emit(center)

func _bullet_hole(p: Vector3, n: Vector3, sound := true) -> void:
	var d: Decal = decals[_decal_i]
	_decal_i = (_decal_i + 1) % decals.size()
	d.visible = true
	d.global_position = p
	d.global_basis = _decal_basis(n)
	if sound:
		_puff(p, n, Color(0.42, 0.4, 0.36))
		_play(snd_misc, "impact_concrete.mp3", -8.0, randf_range(0.9, 1.1), p)

static func _decal_basis(n: Vector3) -> Basis:
	var y := n.normalized()
	var x := y.cross(Vector3.FORWARD if absf(y.z) < 0.9 else Vector3.RIGHT).normalized()
	var z := x.cross(y).normalized()
	return Basis(x, y, z).rotated(y, randf() * TAU)

func _swing() -> void:
	_act_full("knife", 0.55)
	vm.play("swing")
	_play(snd_misc, "whoosh.wav", -6.0, randf_range(0.9, 1.15))
	_kick("fire_poker")
	NoiseBus.emit_noise(global_position, 4.0, "melee", self)
	_after(0.2, func():
		var center := global_position + Vector3(0, 1.1, 0) + Basis(Vector3.UP, yaw) * Vector3(0, 0, 0.85)
		var q := PhysicsShapeQueryParameters3D.new()
		var s := SphereShape3D.new(); s.radius = 0.55; q.shape = s
		q.transform = Transform3D(Basis.IDENTITY, center); q.collision_mask = World.L_HITBOX; q.collide_with_areas = true; q.collide_with_bodies = false
		for h in get_world_3d().direct_space_state.intersect_shape(q, 4):
			var c: Object = h.collider
			if c.has_meta("owner"):
				c.get_meta("owner").take_hit(22.0, center, Basis(Vector3.UP, yaw) * Vector3.BACK, "poker")
				_play(snd_misc, "flesh_1_%d.mp3" % (1 + randi() % 3), -4.0)
				break)

func _defend_pressed() -> void:
	# a shove only when something is on top of us; otherwise Space just raises the guard (held)
	if _shove_cd > 0.0 or dead or _busy > 0.0:
		return
	var threat := _threat_in_reach()
	if threat:
		_shove_cd = 5.0
		_act_full("shove", 0.55)
		vm.play("shove")
		_play(snd_misc, "whoosh.wav", -4.0, 0.8)
		_after(0.18, func(): if is_instance_valid(threat): threat.shoved(global_position))

func _threat_in_reach() -> Node:
	for e in get_tree().get_nodes_in_group("enemy"):
		if e.global_position.distance_to(global_position) < 1.6 and e.has_method("shoved"):
			return e
	return null

func _reload() -> void:
	if Game.weapon != "shotgun" or Game.mag >= Game.mag_size or Game.count("shell") <= 0 or _busy > 0.0 or dead or hiding:
		return
	aiming = false
	vm.cancel()
	_busy = 9.0              # released by the hands' "done": no firing until the gun has actually closed
	_busy_kind = "reload"
	vm.start_reload(_spent, mini(Game.mag_size - Game.mag, Game.count("shell")))
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -14.0)
	NoiseBus.emit_noise(global_position, 3.0, "reload", self)

func _heal() -> void:
	if dead or _busy > 0.0 or Game.hp >= Game.max_hp - 1.0 or not (Game.has("herb") or Game.has("med")):
		if Game.hp >= Game.max_hp - 1.0 and not dead:
			Game.say("现在不需要治疗。", 1.2)
		return
	vm.cancel()
	_busy = 9.0
	_busy_kind = "heal"
	vm.start_heal()
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -14.0)

## Moments of the hand timelines, the only place ammo moves and mechanisms sound, so they stay in step with the picture.
func _on_hands(what: String) -> void:
	match what:
		"break":
			_play(snd_mech, "sg_break.wav", -3.0)
			_punch.kick(Vector3(0.06, 0, 0))
			NoiseBus.emit_noise(global_position, 3.0, "reload", self)
		"eject":
			_eject_shells(_spent)
			_spent = 0
			_sync_chambers()
		"insert":
			if Game.take("shell", 1):
				Game.mag += 1
				Game.ammo_changed.emit(Game.mag, Game.count("shell"))
			_sync_chambers()
			_play(snd_mech, "sg_shell_in.wav", -5.0, randf_range(0.96, 1.05))
		"close":
			_play(snd_mech, "sg_close.wav", -2.0)
			_punch.kick(Vector3(-0.12, 0, 0.05))
			vm.recoil(Vector3(-0.9, 0, 0.3), Vector3(0, 0.05, 0.1))
			NoiseBus.emit_noise(global_position, 3.0, "reload", self)
		"heal":
			var used := Game.heal_best()
			if used != "":
				Game.say("用了" + Game.ITEMS[used].name + "。", 1.2)
		"click":
			_flashlight_click()
		"contact":
			var f := _contact_fn
			_contact_fn = Callable()
			if f.is_valid():
				f.call()
		"done":
			if _busy_kind in ["reload", "heal", "pickup"]:
				_busy = 0.0
				_busy_kind = ""

func _eject_shells(n: int) -> void:
	for i in n:
		if _shells_out.size() >= 6:
			var old: Dictionary = _shells_out.pop_front()
			old.node.queue_free()
		var s := make_shell()
		s.top_level = true
		add_child(s)
		var from: Vector3 = chamber[i].global_position
		s.global_position = from
		s.global_basis = chamber[i].global_basis
		var q := PhysicsRayQueryParameters3D.create(from, from + Vector3.DOWN * 4.0, World.L_WORLD | ArtSlice.L_PROP)
		var h := get_world_3d().direct_space_state.intersect_ray(q)
		var v := -camera.global_basis.z * -1.3 + camera.global_basis.y * 1.6 + camera.global_basis.x * randf_range(0.2, 0.9) + velocity
		_shells_out.append({"node": s, "v": v, "spin": Vector3(randf_range(-12, 12), randf_range(-8, 8), randf_range(-12, 12)),
			"floor": (h.position.y if not h.is_empty() else from.y - 1.6) + 0.012, "bounces": 0, "t": 0.0})
	_play(snd_mech, "sg_shell_out.wav", -6.0)

## No rigid bodies for something this small: a ballistic arc, a bounce or two on the floor under it, then it lies there.
func _tick_shells(delta: float) -> void:
	var i := 0
	while i < _shells_out.size():
		var e: Dictionary = _shells_out[i]
		e.t += delta
		if e.bounces < 3:
			var n: Node3D = e.node
			e.v.y -= 11.0 * delta
			n.global_position += e.v * delta
			n.rotate_x(e.spin.x * delta); n.rotate_y(e.spin.y * delta); n.rotate_z(e.spin.z * delta)
			if n.global_position.y <= e.floor:
				n.global_position.y = e.floor
				e.bounces += 1
				e.v *= Vector3(0.45, -0.38, 0.45)
				e.spin *= 0.4
				_play(snd_misc, "casing.mp3", -14.0 - 4.0 * e.bounces, randf_range(0.9, 1.15), n.global_position)
		if e.t > 40.0:
			e.node.queue_free()
			_shells_out.remove_at(i)
			continue
		i += 1

## In through the nose at rest and silent; audible once he is winded or hurt, faster the worse it is.
func _tick_breath(delta: float) -> void:
	var heave := maxf(_exert, Game.injury() * 0.8)
	_breath_t -= delta
	if _breath_t > 0.0 or dead:
		return
	if heave < 0.18:
		_breath_t = 0.5
		return
	_breath_t = lerpf(1.5, 0.62, heave)
	snd_breath.stream = Sfx.get_stream(("breath_in_%d.wav" if _breath_in else "breath_out_%d.wav") % (randi() % 2))
	snd_breath.volume_db = lerpf(-30.0, -13.0, heave)
	snd_breath.pitch_scale = randf_range(0.96, 1.05)
	snd_breath.play()
	_breath_in = not _breath_in

func _interact() -> void:
	if hiding:
		leave_hiding()
		return
	if dead or _busy > 0.0:
		return
	var t := find_interact_target()
	if t.is_empty():
		return
	interacted.emit(t)
	# anything still waiting on a hand happens now rather than being lost
	if _contact_fn.is_valid():
		_on_hands("contact")
	vm.cancel()
	if t.kind == "door":
		var door: Node = t.door
		vm.start_reach(door.handle_point(), 0.06, "door")
		_contact_fn = func():
			if world.has_method("try_unlock") and world.try_unlock(door):
				_play(snd_misc, "door_unlockdoor.mp3", -6.0)
			var lines: Array = door.try_toggle(global_position, "player_quiet" if crouching else "player")
			if not lines.is_empty():
				_play(snd_misc, "door_lockeddoorhandlejiggle.mp3", -8.0)
				Game.say("\n".join(lines))
		_act_full("interact", 0.3)
		_busy_kind = ""
		return
	var it: Dictionary = t.item
	if it.has("ladder") and world.has_method("use_ladder"):
		var dest: Vector3 = world.use_ladder(it.ladder, it.get("down", false))
		if dest != Vector3.INF:
			_act_full("interact", 0.9)
			controls_enabled = false
			_after(0.6, func():
				place(Transform3D(Basis(Vector3.UP, yaw), dest))
				controls_enabled = true)
		return
	var kind := "pickup" if it.has("give") else "reach"
	vm.start_reach(it.pos, 0.1, kind)
	_busy = 0.42
	_busy_kind = "pickup" if kind == "pickup" else ""
	_play(snd_cloth, "cloth_%d.wav" % (randi() % 3), -16.0)
	_contact_fn = func(): _touch(it)
	_act_full("pickup" if kind == "pickup" else "interact", 0.42)
	_busy_kind = "pickup" if kind == "pickup" else ""

func _touch(it: Dictionary) -> void:
	if it.has("action"):
		it.action.call(it)
		return
	if it.has("give"):
		Game.add_item(it.give[0], it.give[1])
		_play(snd_misc, "item_get.mp3", -6.0)
	Game.say("\n".join(it.text))
	if it.get("once", false):
		world.interactables.erase(it)

## What the view is pointing at: {kind: "door", door} | {kind: "item", item} | {}. Items win over doors
## when both are in the same direction, the closest to the crosshair wins otherwise.
func find_interact_target() -> Dictionary:
	if world == null or camera == null or hiding:
		return {"kind": "unhide", "prompt": "离开"} if hiding else {}
	var eye := camera.global_position
	var view := -camera.global_basis.z
	var best := {}
	var score := 0.0
	for d in world.doors:
		if not is_instance_valid(d):
			continue
		var c: Vector3 = d.closest_point(eye, view)
		var dist := eye.distance_to(c)
		if dist > 2.3:
			continue
		var dot := view.dot((c - eye).normalized()) + (0.06 if _sticky is Object and _sticky == d else 0.0)
		if dot > 0.55 and dot > score and _clear_to(eye, c):
			score = dot; best = {"kind": "door", "door": d, "prompt": "关门" if d.is_open() else "开门"}
	for it in world.interactables:
		var to: Vector3 = it.pos - eye
		var dist := to.length()
		if dist > float(it.r) + 1.0:
			continue
		var dot := view.dot(to / maxf(dist, 0.01))
		var s := dot + 0.1 + (0.06 if _sticky is Dictionary and _sticky == it else 0.0)
		if dot > 0.78 and s > score and _clear_to(eye, it.pos):
			score = s; best = {"kind": "item", "item": it, "prompt": it.prompt}
	_sticky = best.get("door", best.get("item", null))
	return best

## No reaching through walls: only structure counts, furniture and the thing itself don't.
func _clear_to(from: Vector3, to: Vector3) -> bool:
	var q := PhysicsRayQueryParameters3D.create(from, to, World.L_WORLD)
	var h := get_world_3d().direct_space_state.intersect_ray(q)
	return h.is_empty() or h.position.distance_to(to) < 0.3

## Crouched behind a door crack: The Listener cannot see him, only hear him. spot is where the eyes go.
## eye: how high the eyes are above the floor in there (standing in a wardrobe, flat under a bed).
func hide_in(spot: Vector3, exit: Vector3, look_yaw: float, eye := EYE_H) -> void:
	hiding = true
	_hide_eye = eye
	_set_crouch(false)
	aiming = false
	flashlight_on = false
	_hide_exit = exit
	collision_mask = 0
	global_position = spot - Vector3(0, eye, 0)
	cam_yaw = look_yaw
	cam_pitch = 0.0
	reset_physics_interpolation()

func leave_hiding() -> void:
	hiding = false
	collision_mask = World.L_WORLD | World.L_DOOR | ArtSlice.L_PROP | World.L_ENEMY
	global_position = _hide_exit
	reset_physics_interpolation()

## Teleport (spawn, ladders, tests): position + facing, camera snapped to the eyes.
func place(t: Transform3D) -> void:
	global_position = t.origin
	rotation = Vector3.ZERO
	yaw = t.basis.get_euler().y
	cam_yaw = yaw + PI
	velocity = Vector3.ZERO
	speed = 0.0
	_pivot_pos = t.origin + Vector3(0, EYE_H, 0)
	_prev_y = t.origin.y
	_step_smooth = 0.0
	_fall_speed = 0.0
	rig.rotation.y = yaw
	if cam_pivot:
		cam_pivot.global_position = _pivot_pos
		cam_pivot.rotation = Vector3(cam_pitch, cam_yaw, 0)
	reset_physics_interpolation()

# ---------------------------------------------------------------- damage
func take_damage(amount: float, from: Vector3) -> void:
	if dead:
		return
	var a := amount * (0.45 if guarding else 1.0) * Story.damage_k()
	Game.damage(a)
	# the blow comes from somewhere: the head goes away from it, the hands flinch, the breath catches
	var hit := camera.global_basis.inverse() * (global_position + Vector3(0, 1.2, 0) - from)
	var k := clampf(a / 24.0, 0.5, 1.6) * float(Settings.get_v("cam_shake"))
	_punch.kick(Vector3(-hit.z * 0.5 + 0.2, -hit.x * 0.35, -hit.x * 0.6).limit_length(1.0) * k)
	vm.jolt(Vector3(hit.x * 0.4, -0.3, 0.5) * k)
	_exert = maxf(_exert, 0.6)
	_flinch = 0.3
	if Game.hp <= 0.0:
		_die()
		return
	var heavy := a > 25.0
	_act_full("knockback" if heavy else "hit", 0.45 if heavy else 0.25)
	_play(snd_misc, "flesh_2_%d.mp3" % (1 + randi() % 4), -2.0)

func _die() -> void:
	dead = true
	aiming = false
	flashlight_on = false
	vm.cancel()
	rig.select("life", "dead")
	died.emit()

func revive() -> void:
	dead = false
	_death_s = 0.0
	rig.select("life", "alive")
	Game.hp = Game.max_hp
	Game.health_changed.emit(Game.hp)

# ---------------------------------------------------------------- footsteps / noise
func _footstep(real: float) -> void:
	_step_i += 1
	var surface: String = world.surface_at(global_position) if world else "wood"
	var run_step := real > 1.85 or real < 0.0
	var quiet := crouching
	var db := -17.0 if quiet else (-3.0 if run_step else -10.0)
	var radius := 1.5 if quiet else (10.0 if run_step else 4.0)
	if surface == "carpet":
		radius *= 0.6
	elif surface == "metal" or surface == "water":
		radius *= 1.3
	_play(snd_step, "step_%s_%d.wav" % [surface, _step_i % 4], db, randf_range(0.94, 1.06))
	if not quiet and (run_step or _step_i % 2 == 0):
		_play(snd_cloth, "cloth_%d.wav" % (_step_i % 3), -24.0 if not run_step else -17.0, randf_range(0.92, 1.1))
	NoiseBus.emit_noise(global_position, radius, "step", self)

# ---------------------------------------------------------------- helpers
func _play(p: AudioStreamPlayer3D, file: String, db := 0.0, pitch := 1.0, at := Vector3.INF) -> void:
	var s := Sfx.get_stream(file)
	if s == null:
		return
	if at != Vector3.INF:
		var one := AudioStreamPlayer3D.new(); one.bus = "SFX"; one.stream = s; one.volume_db = db; one.pitch_scale = pitch; one.top_level = true
		add_child(one); one.global_position = at; one.play(); one.finished.connect(one.queue_free)
		return
	p.stream = s; p.volume_db = db; p.pitch_scale = pitch; p.play()

func _after(t: float, f: Callable) -> void:
	_pending.append([t, f])

func _tick_pending(delta: float) -> void:
	var i := 0
	while i < _pending.size():
		_pending[i][0] -= delta
		if _pending[i][0] <= 0.0:
			var f: Callable = _pending[i][1]
			_pending.remove_at(i)
			if f.is_valid():
				f.call()
		else:
			i += 1

func _update_weapon_visibility() -> void:
	vm.set_weapon(Game.weapon)
	shotgun.visible = Game.weapon == "shotgun"
	poker.visible = Game.weapon == "fire_poker"

func is_lit() -> bool:
	return flashlight_on
