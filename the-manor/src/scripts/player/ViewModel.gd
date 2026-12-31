class_name ViewModel
extends Node3D
## First-person arms and weapons, parented to the camera. An invisible driver rig plays the UAL clips: the
## shoulders stay put and the held weapon is posed directly in camera space (hip, sights, recoil, sprint, stab),
## ArmsIK makes its arms reach for it, and clips take over for what IK cannot do (guard, shove).
## What you see is the Rocketbox arm mesh, whose joints follow the driver every frame (ArmFollow): it has a
## different skeleton and rest pose, so it copies joint positions and directions rather than rotations.
## Everything the hands do (reload, door, pickup, heal, flashlight) is a timeline of hand targets here, so it
## plays in step with the gun and reports its moments back through `event`.

signal event(name: String)

const ARMS_MODEL := "res://assets/characters/rocketbox/Male_Adult_07.fbx"
const ARM_BONES := ["UpperArm", "Forearm", "Hand", "Finger"]
const Z_CLIP := 0.3           # draws arms and gun closer than they are, so they never poke through walls
const LAYER := 2              # off layer 1: bullet-hole decals must not land on the arms
const SIGHT_DIST := 0.88      # muzzle distance from the eye while aiming down the rib
const SIGHT_DROP := 0.012     # rib sits just under the view axis
const HINGE_OPEN := 0.68      # radians the barrels drop when the gun breaks
const FORE_END := Vector3(0.235, -0.05, -0.022)   # left wrist under the fore-end, gun space
const CHAMBER := Vector3(0.06, 0.1, -0.03)          # shell mouth with the gun open, gun space
const POUCH := Vector3(-0.3, -0.62, -0.18)        # left hand at the belt, below the frame, camera space
const REST_L := Vector3(-0.3, -0.66, -0.12)       # left hand with nothing to do, below the frame
const REST_R := Vector3(0.3, -0.72, -0.1)         # right hand when unarmed, below the frame
const CLICK := Vector3(-0.13, -0.42, -0.2)        # flashlight clipped to the chest
const TORCH := Vector3(-0.24, -0.2, -0.4)         # left hand holding the flashlight out

var knife_hold := Transform3D(Basis.from_euler(Vector3(0.55, 0.25, -0.1)) * Basis(Vector3.FORWARD, Vector3.UP, Vector3.RIGHT), Vector3(0.17, -0.12, -0.36))
var run_lower := Transform3D(Basis.from_euler(Vector3(-0.42, 0.28, 0.1)), Vector3(-0.02, -0.08, 0.03))
var reload_pose := Transform3D(Basis.from_euler(Vector3(-0.22, 0.2, 0.22)), Vector3(-0.1, 0.1, -0.05))
var low_pose := Transform3D(Basis.from_euler(Vector3(-0.28, 0.1, -0.08)), Vector3(0.03, -0.06, 0.03))
var rig: CharacterRig
var ik: ArmsIK
var arms: Node3D
var barrels: Node3D           # hinged part of the shotgun, set by the player
var held_shell: Node3D
var held_item: Node3D
var torch: Node3D

# set by the player every frame
var aim_s := 0.0
var speed := 0.0
var run := false
var guarding := false
var flinching := false
var torch_on := false
var bob_phase := 0.0
var motion := 1.0             # body motion setting
var exert := 0.0              # out of breath 0..1
var local_vel := Vector3.ZERO

var _weapon := "none"
var _want_weapon := "none"
var _to_sk := Transform3D.IDENTITY
var _ads := Transform3D.IDENTITY
var _hip := Transform3D.IDENTITY
var _base := Transform3D.IDENTITY
var _sway := Vector2.ZERO
var _roll := 0.0
var _rec_pos := Spring3.new(170.0, 17.0)
var _rec_rot := Spring3.new(150.0, 15.0)
var _jolt := Spring3.new(120.0, 13.0)
var _stab := 0.0
var _run_s := 0.0
var _dip := 1.0
var _t := 0.0
# timeline
var _act := ""
var _act_t := 0.0
var _act_len := 0.0
var _act_marks: Array = []    # [time, name], fired in order
var _reach_to := Vector3.ZERO # world point
var _reach_contact := 0.25
var _hinge := 0.0
var _hinge_v := 0.0
var _shells := 1
var _low := 0.0
var _reload_s := 0.0
var _torch_s := 0.0
var _left_on := 1.0           # 1 hand on the fore-end, 0 at rest

func setup() -> void:
	rig = CharacterRig.new(); rig.name = "ArmsRig"
	add_child(rig)
	rig.build(false)
	for m in rig.meshes:
		m.visible = false
	# place the rig so its eye line sits at the camera, looking down -Z
	var sk := rig.skeleton
	var eye: Vector3 = sk.get_bone_global_rest(sk.find_bone("Head")).origin + Vector3(0, 0.1, 0.1)
	rig.rotation.y = PI
	rig.position = Basis(Vector3.UP, PI) * -eye + Vector3(0, 0.05, -0.24)   # shoulders forward of the eye, as view models have them: both hands must reach a long gun
	_build_tree()
	held_shell = Player.make_shell()
	rig.attach("hand_l", held_shell, Transform3D(Basis.from_euler(Vector3(0, 0, PI / 2)), Vector3(0.0, 0.09, 0.03)))
	held_shell.visible = false
	adopt(held_shell)
	held_item = _make_vial()
	rig.attach("hand_l", held_item, Transform3D(Basis.IDENTITY, Vector3(0.0, 0.09, 0.035)))
	held_item.visible = false
	adopt(held_item)
	# the beam only goes forward from the chest, and the rooms are dark: without this the gun is a black shape
	var fill := OmniLight3D.new()
	fill.light_cull_mask = LAYER
	fill.light_energy = 0.55
	fill.omni_range = 1.6
	fill.light_color = Color(0.95, 0.9, 0.82)
	fill.light_specular = 0.1
	fill.position = Vector3(-0.15, 0.1, -0.1)
	add_child(fill)
	torch = _make_torch()
	rig.attach("hand_l", torch, Transform3D(Basis(Vector3.RIGHT, -PI / 2), Vector3(0.0, 0.085, 0.03)))
	torch.visible = false
	adopt(torch)

static func _make_vial() -> Node3D:
	var v := MeshInstance3D.new()
	var c := CylinderMesh.new(); c.top_radius = 0.016; c.bottom_radius = 0.019; c.height = 0.085; c.radial_segments = 10
	v.mesh = c
	var m := StandardMaterial3D.new(); m.albedo_color = Color(0.32, 0.36, 0.22); m.roughness = 0.45
	v.material_override = m
	return v

## Old rubber-armoured torch: lens forward (-Z of the node after the attach offset, +Y of the cylinder).
static func _make_torch() -> Node3D:
	var root := Node3D.new()
	var body := MeshInstance3D.new()
	var c := CylinderMesh.new(); c.top_radius = 0.021; c.bottom_radius = 0.018; c.height = 0.17; c.radial_segments = 12
	body.mesh = c
	var m := StandardMaterial3D.new(); m.albedo_color = Color(0.05, 0.05, 0.055); m.roughness = 0.75
	body.material_override = m
	root.add_child(body)
	var head := MeshInstance3D.new()
	var h := CylinderMesh.new(); h.top_radius = 0.032; h.bottom_radius = 0.022; h.height = 0.05; h.radial_segments = 12
	head.mesh = h; head.position.y = 0.1; head.material_override = m
	root.add_child(head)
	var tip := Marker3D.new(); tip.name = "Tip"; tip.position.y = 0.13
	root.add_child(tip)
	return root

## The visible arms: the model's body surface cut down to the arm triangles, shoulders lined up with the driver's.
func _build_arms() -> void:
	arms = load(ARMS_MODEL).instantiate()
	arms.name = "Arms"
	add_child(arms)
	arms.rotation.y = PI
	var sk: Skeleton3D = arms.get_node("Skeleton3D")
	var ap := arms.get_node_or_null("AnimationPlayer")
	if ap:
		ap.free()
	var mi: MeshInstance3D = sk.find_children("*", "MeshInstance3D", false, false)[0]
	mi.mesh = _arms_only(mi)
	mi.layers = LAYER
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var sm := ShaderMaterial.new()
	sm.shader = load("res://shaders/arms.gdshader")
	sm.set_shader_parameter("color_tex", load("res://assets/characters/rocketbox/m013_body_color.tga"))
	sm.set_shader_parameter("normal_tex", load("res://assets/characters/rocketbox/m013_body_normal.tga"))
	sm.set_shader_parameter("spec_tex", load("res://assets/characters/rocketbox/m013_body_specular.tga"))
	sm.set_shader_parameter("z_clip", Z_CLIP)
	mi.set_surface_override_material(0, sm)
	var drv := rig.skeleton
	var shoulders_drv: Vector3 = drv.global_transform * ((drv.get_bone_global_rest(drv.find_bone("upperarm_l")).origin + drv.get_bone_global_rest(drv.find_bone("upperarm_r")).origin) * 0.5)
	var shoulders_arm: Vector3 = sk.global_transform * ((sk.get_bone_global_rest(sk.find_bone("Bip01 L UpperArm")).origin + sk.get_bone_global_rest(sk.find_bone("Bip01 R UpperArm")).origin) * 0.5)
	arms.global_position += shoulders_drv - shoulders_arm
	var follow := ArmFollow.new()
	follow.driver = drv
	sk.add_child(follow)

## Surface 0 is the clothed body (head and hair are separate). Keeps the triangles skinned mainly to the arms.
func _arms_only(m: MeshInstance3D) -> ArrayMesh:
	var mesh: ArrayMesh = m.mesh
	var sk: Skeleton3D = m.get_parent()
	var is_arm := {}
	for i in m.skin.get_bind_count():
		var bn: String = String(m.skin.get_bind_name(i))
		if bn == "":
			bn = sk.get_bone_name(m.skin.get_bind_bone(i))
		is_arm[i] = ARM_BONES.any(func(p): return p in bn)
	var arrays := mesh.surface_get_arrays(0)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var bones: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var stride := bones.size() / verts.size()
	var arm_v := PackedByteArray(); arm_v.resize(verts.size())
	for v in verts.size():
		var top := 0
		for k in stride:
			if weights[v * stride + k] > weights[v * stride + top]:
				top = k
		arm_v[v] = 1 if is_arm.get(bones[v * stride + top], false) else 0
	var idx: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
	var kept := PackedInt32Array()
	for t in range(0, idx.size(), 3):
		if arm_v[idx[t]] and arm_v[idx[t + 1]] and arm_v[idx[t + 2]]:
			kept.append(idx[t]); kept.append(idx[t + 1]); kept.append(idx[t + 2])
	arrays[Mesh.ARRAY_INDEX] = kept
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, mesh.surface_get_format(0) & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS)
	return out

func _build_tree() -> void:
	var r := rig
	r.add_selector("pose", {"pistol": "Pistol_Aim_Neutral", "knife": "Sword_Idle", "guard": "Idle_Shield"}, 0.16, false)
	r.add_selector("act_sel", {"shove": "Punch_Cross"}, 0.0, true)
	var act := AnimationNodeOneShot.new(); r.filter_upper(act); act.fadein_time = 0.1; act.fadeout_time = 0.2
	r.bt.add_node("act", act)
	# fingers close on the grip whatever the arms do: the two-handed aim clip leaves both hands open
	_fist("fist_r", "_r", "Sword_Idle", "pose")
	_fist("fist_l", "_l", "Idle_Torch", "fist_r")
	r.bt.connect_node("act", 0, "fist_l"); r.bt.connect_node("act", 1, "act_sel")
	r.bt.connect_node("output", 0, "act")
	r.tree.active = true
	r.blend("fist_r", 1.0); r.blend("fist_l", 1.0)
	ik = ArmsIK.new()
	r.skeleton.add_child(ik)
	_build_arms()

func _fist(node: String, side: String, clip: String, input: String) -> void:
	var r := rig
	r.bt.add_node(node + "_clip", r.anim(clip))
	var b := AnimationNodeBlend2.new()
	b.filter_enabled = true
	for i in r.skeleton.get_bone_count():
		var bn := r.skeleton.get_bone_name(i)
		if bn.ends_with(side) and CharacterRig._is_hand_or_finger(bn) and not bn.begins_with("hand_"):
			b.set_filter_path(NodePath(CharacterRig.SK + ":" + bn), true)
	r.bt.add_node(node, b)
	r.bt.connect_node(node, 0, input); r.bt.connect_node(node, 1, node + "_clip")

## Matte, always in front and off the decal layer: for everything held in the hands.
func adopt(root: Node) -> void:
	var nodes: Array = root.find_children("*", "MeshInstance3D", true, false)
	if root is MeshInstance3D:
		nodes.append(root)
	for mi in nodes:
		mi.layers = LAYER
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if mi.material_override:
			mi.material_override = _front(mi.material_override)
			continue
		for s in mi.mesh.get_surface_count():
			var src: Material = mi.get_active_material(s)
			if src:
				mi.set_surface_override_material(s, _front(src))

static func _front(src: Material) -> Material:
	if not (src is StandardMaterial3D):
		return src
	var m: StandardMaterial3D = src.duplicate()
	m.use_z_clip_scale = true
	m.z_clip_scale = Z_CLIP
	m.roughness = maxf(m.roughness, 0.5)
	m.metallic_specular = 0.3
	return m

## Solves the hold transforms in camera space: rib on the view axis (sights), lower right (hip).
func calibrate_sights(muzzle_local: Vector3, gun_in_hand: Transform3D) -> void:
	ik.gun_in_hand = gun_in_hand
	_to_sk = (global_transform.affine_inverse() * rig.skeleton.global_transform).affine_inverse()
	var along_view := Basis.from_euler(Vector3(0.075, 0.0, 0.0)) * Basis(Vector3.FORWARD, Vector3.UP, Vector3.RIGHT)
	_ads = Transform3D(along_view, Vector3(0, -SIGHT_DROP, -SIGHT_DIST) - along_view * muzzle_local)
	_hip = Transform3D(Basis.from_euler(Vector3(-0.04, 0.09, -0.07)), Vector3(0.13, 0.0, 0.04)) * _ads
	_base = _hip

func set_weapon(id: String) -> void:
	_want_weapon = id

func busy() -> bool:
	return _act != ""

func play(kind: String) -> void:
	if kind == "swing":
		_stab = 1.0
		return
	rig.select("act_sel", kind)
	rig.fire("act")

## Weapon recoil, separate from the camera's: back into the shoulder, muzzle up, a little roll. Braced when aiming.
func recoil(rot: Vector3, pos: Vector3) -> void:
	var braced := lerpf(1.0, 0.65, aim_s)
	_rec_rot.kick(rot * braced)
	_rec_pos.kick(pos * braced)

## A shove from outside (a blow, landing, bumping a wall), in camera space.
func jolt(v: Vector3) -> void:
	_jolt.kick(v)

# ---------------------------------------------------------------- timelines
func _start(kind: String, length: float, marks: Array) -> void:
	_act = kind
	_act_t = 0.0
	_act_len = length
	_act_marks = marks

func cancel() -> void:
	_act = ""
	held_shell.visible = false
	held_item.visible = false

## Break, shells out, hand to the belt and back, shells in one at a time, snap it shut. Ammo moves on "insert".
func start_reload(spent: int, shells: int) -> void:
	_shells = shells
	var ins: float = 1.02
	var marks := [[0.2, "break"]]
	if spent > 0:
		marks.append([0.42, "eject"])
	marks.append([ins, "insert"])
	if shells > 1:
		marks.append([ins + 0.3, "insert"])
	var end_ins: float = ins + 0.3 * (shells - 1)
	marks.append([end_ins + 0.34, "close"])
	marks.append([end_ins + 0.62, "done"])
	_start("reload", end_ins + 0.62, marks)

## Left hand to a point in the world (door handle, item on a shelf) and back. "contact" fires when it arrives.
func start_reach(world_point: Vector3, hold := 0.08, kind := "reach") -> void:
	_reach_to = world_point
	_reach_contact = 0.24
	_start(kind, _reach_contact + hold + 0.3, [[_reach_contact, "contact"], [_reach_contact + hold + 0.3, "done"]])

func start_heal() -> void:
	_start("heal", 1.25, [[0.72, "heal"], [1.25, "done"]])

func start_click() -> void:
	if _act != "":
		event.emit("click")
		return
	_start("click", 0.42, [[0.2, "click"], [0.42, "done"]])

func _run_marks() -> void:
	while not _act_marks.is_empty() and _act_t >= _act_marks[0][0]:
		var m: String = _act_marks.pop_front()[1]
		if m == "done":
			_act = ""
		event.emit(m)

static func _ss(a: float, b: float, t: float) -> float:
	return smoothstep(a, b, t)

## Left wrist position in skeleton space, plus finger closure, for this moment of the timeline.
func _left_hand(gun: Transform3D) -> void:
	var fore: Vector3 = gun * FORE_END
	var rest: Vector3 = _to_sk * REST_L
	var two_handed := _weapon == "shotgun"
	var idle := fore if two_handed else rest
	if _torch_s > 0.0 and not two_handed:
		idle = rest.lerp(_to_sk * TORCH, _torch_s)
	var pos := idle
	var grip := 1.0
	var t := _act_t
	match _act:
		"reload":
			var chamber: Vector3 = gun * CHAMBER
			var pouch: Vector3 = _to_sk * POUCH
			var end_ins: float = 1.02 + 0.3 * (_shells - 1)
			if t < 0.48:
				pos = fore
			elif t < 0.72:
				pos = fore.lerp(pouch, _ss(0.48, 0.72, t))
			elif t < 1.0:
				pos = pouch.lerp(chamber, _ss(0.76, 1.0, t))
			elif t < end_ins:
				pos = chamber + (_to_sk.basis * Vector3(0, -0.035 * sin((t - 1.0) / 0.3 * PI), 0.02))
			elif t < end_ins + 0.2:
				pos = chamber.lerp(fore, _ss(end_ins, end_ins + 0.2, t))
			else:
				pos = fore
			grip = 1.0 if t < 0.5 or t > end_ins + 0.1 else 0.75
			held_shell.visible = t > 0.72 and t < end_ins
		"reach", "door", "pickup":
			var to: Vector3 = rig.skeleton.global_transform.affine_inverse() * _reach_to
			var a: float = _ss(0.0, _reach_contact, t)
			var b: float = 1.0 - _ss(_act_len - 0.3, _act_len, t)
			pos = idle.lerp(to, minf(a, b))
			grip = lerpf(1.0, 0.1, minf(_ss(0.0, 0.12, t), 1.0 - _ss(_reach_contact - 0.03, _reach_contact + 0.05, t))) if _act != "reach" or t < _reach_contact else 1.0
		"heal":
			var mouth: Vector3 = _to_sk * Vector3(-0.06, -0.17, -0.3)
			var pouch: Vector3 = _to_sk * POUCH
			if t < 0.3:
				pos = idle.lerp(pouch, _ss(0.0, 0.3, t))
			elif t < 0.6:
				pos = pouch.lerp(mouth, _ss(0.3, 0.6, t))
			elif t < 0.95:
				pos = mouth
			else:
				pos = mouth.lerp(idle, _ss(0.95, 1.25, t))
			held_item.visible = t > 0.28 and t < 1.0
		"click":
			var chest: Vector3 = _to_sk * CLICK
			pos = idle.lerp(chest, minf(_ss(0.0, 0.18, t), 1.0 - _ss(0.24, 0.42, t)))
	ik.left_pos = pos
	ik.left_on = two_handed or _act != "" or _torch_s > 0.01
	rig.blend("fist_l", grip)
	torch.visible = _torch_s > 0.05 and not two_handed and not held_item.visible

## World position and direction of a held flashlight's lens, or empty when it is on the chest strap.
func torch_tip() -> Node3D:
	return torch.get_node("Tip") if torch.visible else null

## Called once per rendered frame by the player, after the camera has moved.
func tick(delta: float, look: Vector2) -> void:
	_t += delta
	var swapping := _want_weapon != _weapon
	var hands_needed := _weapon != "none" or torch_on or _act != ""
	_dip = move_toward(_dip, 1.0 if swapping or not hands_needed else 0.0, delta * 4.5)
	if swapping and _dip >= 1.0:
		_weapon = _want_weapon
	visible = _dip < 1.0
	rig.select("pose", "guard" if guarding else ("knife" if _weapon == "fire_poker" else "pistol"))
	ik.influence = move_toward(ik.influence, 0.0 if guarding or rig.oneshot_active("act") or _weapon == "none" and not torch_on and _act == "" else 1.0, delta * 7.0)
	var hold := knife_hold if _weapon == "fire_poker" else _hip.interpolate_with(_ads, aim_s)
	_base = _base.interpolate_with(hold, 1.0 - exp(-delta * 16.0))
	_run_s = lerpf(_run_s, 1.0 if run else 0.0, 1.0 - exp(-delta * 7.0))
	_torch_s = move_toward(_torch_s, 1.0 if torch_on else 0.0, delta * 4.0)
	# timelines
	if _act != "":
		_act_t += delta
		_run_marks()
	var t := _act_t
	var want_reload := 1.0 if _act == "reload" and t < _act_len - 0.2 else 0.0
	_reload_s = move_toward(_reload_s, want_reload, delta / 0.2)
	var want_low := 1.0 if _act in ["reach", "door", "pickup", "heal", "click"] or flinching else 0.0
	_low = move_toward(_low, want_low, delta * 6.0)
	# the barrels: fall open under their weight with a little bounce, lifted shut by the left hand
	var open_want := 0.0
	if _act == "reload":
		var end_ins: float = 1.02 + 0.3 * (_shells - 1)
		open_want = 1.0 if t >= 0.2 and t < end_ins + 0.2 else 0.0
	if open_want > _hinge:
		_hinge_v += 34.0 * delta
		_hinge += _hinge_v * delta
		if _hinge > 1.0:
			_hinge = 1.0
			_hinge_v *= -0.28
	else:
		_hinge_v = 0.0
		_hinge = move_toward(_hinge, open_want, delta / 0.14)
	if barrels:
		barrels.rotation.z = -_hinge * HINGE_OPEN
	# composition, outermost first
	_stab = move_toward(_stab, 0.0, delta / 0.36)
	var st := sin(_stab * PI)   # out and back
	var stab := Transform3D(Basis.from_euler(Vector3(-0.7 * st, 0.35 * st, 0.0)), Vector3(-0.12 * st, 0.05 * st, -0.3 * st))
	_rec_rot.tick(delta); _rec_pos.tick(delta); _jolt.tick(delta)
	var recoil_t := Transform3D(Basis.from_euler(Vector3(_rec_rot.x.x, _rec_rot.x.y, _rec_rot.x.z)), _rec_pos.x + _jolt.x)
	var acts := Transform3D.IDENTITY.interpolate_with(reload_pose, _ss(0.0, 1.0, _reload_s)).interpolate_with(low_pose, _ss(0.0, 1.0, _low))
	var gun := _to_sk * Transform3D.IDENTITY.interpolate_with(run_lower, _run_s * (1.0 - _reload_s)) * acts * recoil_t * stab * _base
	ik.target = gun
	ik.armed = _weapon != "none"
	ik.rest_right = _to_sk * REST_R
	_left_hand(gun)
	# what the whole view model does on top: follows the look a touch late, rides the gait, breathes
	var steady := 1.0 - 0.72 * aim_s
	var sway_to := (look / maxf(delta, 0.001) * 0.012).limit_length(0.06) * steady * motion
	_sway = _sway.lerp(sway_to, 1.0 - exp(-delta * 12.0))
	_roll = lerpf(_roll, clampf(-local_vel.x * 0.022, -0.05, 0.05) * steady * motion, 1.0 - exp(-delta * 8.0))
	var amp := (0.0025 + 0.0026 * speed) * steady * motion
	var bob := Vector3(cos(bob_phase) * amp * 0.8, (absf(sin(bob_phase)) - 0.5) * amp, 0.0)
	var breathe := sin(_t * lerpf(1.35, 3.6, exert)) * lerpf(0.0014, 0.0034, exert) * steady * motion
	transform = Transform3D(Basis.from_euler(Vector3(_sway.y + breathe * 2.0, _sway.x, _sway.x * 0.5 + _roll)), bob + Vector3(0, breathe - _dip * 0.42, 0))
	rotate_object_local(Vector3.RIGHT, -_dip * 0.6)

## Two-bone IK for both arms: the right hand takes the held weapon's pose, the left goes to left_pos (fore-end,
## belt, door handle). influence fades it out so clips can drive the arms.
class ArmsIK extends SkeletonModifier3D:
	var gun_in_hand := Transform3D.IDENTITY
	var target := Transform3D.IDENTITY            # held weapon, skeleton space
	var left_pos := Vector3.ZERO
	var left_on := true
	var armed := true
	var rest_right := Vector3.ZERO

	func _process_modification() -> void:
		var sk := get_skeleton()
		if sk == null:
			return
		if armed:
			var grip := target * gun_in_hand.affine_inverse()
			_reach(sk, "upperarm_r", "lowerarm_r", "hand_r", grip.origin, Vector3(-0.75, -1.0, -0.2))
			var hr := sk.find_bone("hand_r")
			sk.set_bone_global_pose(hr, Transform3D(grip.basis, sk.get_bone_global_pose(hr).origin))
		else:
			_reach(sk, "upperarm_r", "lowerarm_r", "hand_r", rest_right, Vector3(-0.75, -1.0, -0.2))
		if not left_on:
			return
		_reach(sk, "upperarm_l", "lowerarm_l", "hand_l", left_pos, Vector3(0.75, -1.0, -0.2))
		var hl := sk.find_bone("hand_l")
		var hand := sk.get_bone_global_pose(hl)
		var fingers := (sk.get_bone_global_pose(sk.find_bone("middle_01_l")).origin - hand.origin).normalized()
		var wrap := (target.basis * Vector3(0.55, 0.3, 0.8)).normalized()    # forward, and around the fore-end
		sk.set_bone_global_pose(hl, Transform3D(Basis(Quaternion(fingers, wrap)) * hand.basis, hand.origin))

	## pole: where the elbow points, in skeleton space (+X is his left, +Z his front)
	static func _reach(sk: Skeleton3D, upper: String, lower: String, hand: String, to: Vector3, pole: Vector3) -> void:
		var up := sk.find_bone(upper); var lo := sk.find_bone(lower); var ha := sk.find_bone(hand)
		var a := sk.get_bone_global_pose(up).origin
		var l1 := a.distance_to(sk.get_bone_global_pose(lo).origin)
		var l2 := sk.get_bone_global_pose(lo).origin.distance_to(sk.get_bone_global_pose(ha).origin)
		var dir := (to - a).normalized()
		var d := clampf(a.distance_to(to), absf(l1 - l2) + 0.01, l1 + l2 - 0.01)
		var along := (l1 * l1 + d * d - l2 * l2) / (2.0 * d)
		var side := (pole - dir * pole.dot(dir)).normalized()
		var elbow := a + dir * along + side * sqrt(maxf(l1 * l1 - along * along, 0.0))
		_aim_bone(sk, up, lo, elbow)
		_aim_bone(sk, lo, ha, a + dir * d)

	static func _aim_bone(sk: Skeleton3D, bone: int, child: int, to: Vector3) -> void:
		var g := sk.get_bone_global_pose(bone)
		var cur := (sk.get_bone_global_pose(child).origin - g.origin).normalized()
		sk.set_bone_global_pose(bone, Transform3D(Basis(Quaternion(cur, (to - g.origin).normalized())) * g.basis, g.origin))

## Poses the Rocketbox arms from the driver's joints. Wrists land exactly where the driver's are (so the weapon
## stays in the hand), elbows point the same way, hands and finger joints copy the driver's directions.
class ArmFollow extends SkeletonModifier3D:
	const FINGERS := [["Finger0", "thumb"], ["Finger1", "index"], ["Finger2", "middle"], ["Finger3", "ring"], ["Finger4", "pinky"]]
	var driver: Skeleton3D
	var _pose := {}          # driver bone -> position in this skeleton's space
	var _hand_basis := {}    # side -> [fingers, across] of the driver's hand

	func _ready() -> void:
		driver.skeleton_updated.connect(_read_driver)

	func _read_driver() -> void:
		var sk := get_skeleton()
		if sk == null or not sk.is_inside_tree():
			return
		var to_me := sk.global_transform.affine_inverse() * driver.global_transform
		for side in ["l", "r"]:
			for n in ["lowerarm", "hand"]:
				_pose[n + "_" + side] = to_me * driver.get_bone_global_pose(driver.find_bone(n + "_" + side)).origin
			for f in FINGERS:
				var names := [f[1] + "_01_", f[1] + "_02_", f[1] + "_03_", f[1] + "_04_leaf_"]
				for n in names:
					_pose[n + side] = to_me * driver.get_bone_global_pose(driver.find_bone(n + side)).origin

	func _process_modification() -> void:
		var sk := get_skeleton()
		if sk == null or _pose.is_empty():
			return
		_arm(sk, "l", "L")
		_arm(sk, "r", "R")

	func _arm(sk: Skeleton3D, d: String, t: String) -> void:
		var b := "Bip01 %s " % t
		var a := sk.get_bone_global_pose(sk.find_bone(b + "UpperArm")).origin
		var wrist: Vector3 = _pose["hand_" + d]
		var along := (wrist - a).normalized()
		ArmsIK._reach(sk, b + "UpperArm", b + "Forearm", b + "Hand", wrist, _pose["lowerarm_" + d] - a - along * 0.01)
		var hand_i := sk.find_bone(b + "Hand")
		var hand := sk.get_bone_global_pose(hand_i)
		var cur := _frame(sk.get_bone_global_pose(sk.find_bone(b + "Finger2")).origin - hand.origin,
			sk.get_bone_global_pose(sk.find_bone(b + "Finger1")).origin - sk.get_bone_global_pose(sk.find_bone(b + "Finger4")).origin)
		var want := _frame(_pose["middle_01_" + d] - wrist, _pose["index_01_" + d] - _pose["pinky_01_" + d])
		sk.set_bone_global_pose(hand_i, Transform3D((want * cur.inverse()) * hand.basis, hand.origin))
		for f in FINGERS:
			_finger(sk, b + f[0], f[1], d)

	func _finger(sk: Skeleton3D, root: String, name: String, d: String) -> void:
		var joints := [sk.find_bone(root), sk.find_bone(root + "1"), sk.find_bone(root + "2")]
		for i in 2:
			var dir: Vector3 = _pose["%s_0%d_%s" % [name, i + 2, d]] - _pose["%s_0%d_%s" % [name, i + 1, d]]
			var from := sk.get_bone_global_pose(joints[i]).origin
			ArmsIK._aim_bone(sk, joints[i], joints[i + 1], from + dir.normalized())
		# the last joint has no child to aim at: it carries on along the driver's last segment
		var last := sk.get_bone_global_pose(joints[2])
		var prev := sk.get_bone_global_pose(joints[1])
		var cur: Vector3 = (last.origin - prev.origin).normalized()
		var want: Vector3 = (_pose["%s_04_leaf_%s" % [name, d]] - _pose["%s_03_%s" % [name, d]]).normalized()
		sk.set_bone_global_pose(joints[2], Transform3D(Basis(Quaternion(cur, want)) * last.basis, last.origin))

	static func _frame(fingers: Vector3, across: Vector3) -> Basis:
		var x := fingers.normalized()
		var z := x.cross(across).normalized()
		return Basis(x, z.cross(x), z)
