class_name Door
extends Node3D
## Hinged door: one or two leaves on pivots, each carrying a kinematic collider that swings with it.
## open: 0 closed .. 1 fully open (three.js parity: leaf angle = open * 1.75 rad * side * swing).

signal toggled(open: bool)

var id := ""
var open := 0.0
var target := 0.0
var swing := 1.0
var locked_lines: Array = []   # non-empty => locked; lines are said when tried
var one_way_side := 0.0        # >0: opens only from local +z side, <0 only from -z side
var leaves: Array = []         # [{pivot: Node3D, side: float}]
var speed := 0.9
var feel := {}                 # how this spec of door moves and sounds (ManorDoors.FEEL); empty = the greybox defaults
var _quiet := false            # eased open by a crouching hand: half speed, barely audible
var _closing := false          # the latch sound comes when the leaf actually meets the frame
var width := 1.0
var height := 2.3
var _creak: AudioStreamPlayer3D

func setup(p_id: String, leaf_nodes: Array, sides: Array, p_open: float, p_swing: float, w: float, h: float) -> void:
	id = p_id; open = p_open; target = p_open; swing = p_swing; width = w; height = h
	for i in leaf_nodes.size():
		var pv: Node3D = leaf_nodes[i]
		var body := AnimatableBody3D.new()
		body.collision_layer = World.L_DOOR
		body.collision_mask = 0
		body.sync_to_physics = false
		var cs := CollisionShape3D.new()
		var b := BoxShape3D.new()
		var lw: float = w / leaf_nodes.size()
		b.size = Vector3(lw - 0.02, h - 0.02, 0.06)
		cs.shape = b
		cs.position = Vector3(float(sides[i]) * lw * 0.5, h * 0.5, 0.0)
		body.add_child(cs)
		pv.add_child(body)
		leaves.append({"pivot": pv, "side": float(sides[i]), "shape": cs})
	_creak = AudioStreamPlayer3D.new()
	_creak.bus = "SFX"
	_creak.position = Vector3(0, 1.2, 0)
	_creak.max_distance = 22.0
	add_child(_creak)
	_apply()

func _apply() -> void:
	for l in leaves:
		l.pivot.rotation.y = -open * 1.75 * l.side * swing
		l.shape.disabled = open > 0.3   # a door that is open never traps anyone in a narrow room

## Where a hand goes: the latch side of the first leaf, wherever it has swung to.
func handle_point() -> Vector3:
	var l: Dictionary = leaves[0]
	return l.pivot.global_transform * Vector3(l.side * (width / leaves.size() - 0.08), 1.0, 0.0)

## The point of the doorway nearest to where the player is looking: all of the door counts, not only its centre.
func closest_point(eye: Vector3, view: Vector3) -> Vector3:
	var along := global_basis.x
	var to_c := global_position + Vector3(0, 1.1, 0) - eye
	var t := -to_c.dot(along - view * view.dot(along)) / maxf(1.0 - pow(view.dot(along), 2.0), 0.001)
	return global_position + Vector3(0, 1.1, 0) + along * clampf(t, -width * 0.42, width * 0.42)

func is_open() -> bool:
	return target > 0.3

## Try to open/close from position `from`. Returns false (and the reason lines) when it will not move.
func try_toggle(from: Vector3, actor := "player") -> Array:
	if not locked_lines.is_empty():
		return locked_lines
	if one_way_side != 0.0 and target < 0.3:
		var local := to_local(from)
		if signf(local.z) != signf(one_way_side):
			return ["墙上有一道几乎看不见的缝。", "这边没有把手。"]
	target = 0.0 if target > 0.3 else 0.75
	_quiet = actor == "player_quiet"
	set_physics_process(true)
	var db: float = feel.get("db", -4.0) - (12.0 if _quiet else 0.0)
	if target > 0.3:
		_play(feel.get("open", "door_open_01.mp3"), db, feel.get("open_pitch", 1.0) * randf_range(0.95, 1.05))
		# the only AI listener is The Listener: it must not chase the door it just opened
		if actor.begins_with("player"):
			NoiseBus.emit_noise(global_position + Vector3(0, 1, 0), 1.2 if _quiet else 3.5, "door", self)
	else:
		_closing = true
		_closer = actor
	toggled.emit(target > 0.3)
	return []

var _closer := ""

## The leaf meets the frame: the latch, and on a heavy door the thud through the floor. A door shut normally is heard
## much further off than one opened; one eased shut while crouching hardly at all.
func _shut() -> void:
	_closing = false
	var db: float = feel.get("db", -4.0) - (12.0 if _quiet else 0.0)
	_play(feel.get("close", "door_doorlock.mp3"), db, feel.get("close_pitch", 1.0) * randf_range(0.95, 1.05))
	if feel.get("thud", false) and not _quiet:
		var thud := AudioStreamPlayer3D.new(); thud.bus = "SFX"; thud.stream = Sfx.get_stream("impact_concrete.mp3")
		thud.volume_db = db - 12.0; thud.pitch_scale = 0.5; thud.position = Vector3(0, 0.6, 0)
		add_child(thud); thud.play(); thud.finished.connect(thud.queue_free)
	if _closer.begins_with("player"):
		NoiseBus.emit_noise(global_position + Vector3(0, 1, 0), 1.5 if _quiet else 6.5, "door", self)

func force_open(v: float) -> void:
	target = v
	set_physics_process(true)

func _play(file: String, db := 0.0, pitch := 1.0) -> void:
	if _creak == null:
		return
	var s := Sfx.get_stream(file)
	if s:
		_creak.stream = s
		_creak.volume_db = db
		_creak.pitch_scale = pitch
		_creak.play()

func _physics_process(delta: float) -> void:
	var left := absf(target - open)
	if left > 0.001:
		# eases into the last quarter of its travel instead of stopping dead; heavier specs are slower throughout
		var v: float = speed * (0.5 if _quiet else 1.0) * clampf(left / 0.25, 0.25, 1.0)
		open += signf(target - open) * minf(left, delta * v)
		_apply()
	else:
		if _closing and open < 0.02:
			_shut()
		set_physics_process(false)   # sixty doors, almost all of them at rest
