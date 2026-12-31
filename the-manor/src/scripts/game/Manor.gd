class_name Manor
extends Wrenfield
## The story level: Wrenfield plus everything the player touches. Prologue to the boiler-room key, played as five
## linear acts (docs/level/linear-progression.md); room details from the production bible §4. Positions are the bible's room-local anchors. Everything that happens once goes through
## Story, so a loaded save neither replays it nor restores what was taken.
## Placeholder boxes stand in for props until each room gets its art pass.

const CAR := Vector3(5.0, -20.0, 0.0)

var player: Player
var listener: Listener
var ui: Node
var _props := {}            # entity id -> MeshInstance3D
var _rain: AudioStreamPlayer
var _chair: MeshInstance3D
var _interactions := 0      # distinct things examined since the last dining room visit (S02)
var _chasing := false
var _chase_t := 0.0
var _left_desk_at := -1.0
var _t := 0.0
var _seq := 0               # bumped by begin(): stale scene coroutines stop when it changes
var art: ManorArt
var dress: ManorDress

func _init() -> void:
	super._init()
	world_name = "manor"

# ---------------------------------------------------------------- placement helpers
func P(room: String, x: float, y: float, z := 0.0) -> Vector3:
	var r = _room(room)
	return E(r.x[0] + x, r.y[0] + y, _floor_z(r) + z)

func _prop(id: String, room: String, x: float, y: float, z: float, size: Vector3, color: Color, solid := true) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = size; mi.mesh = bm
	var m := StandardMaterial3D.new(); m.albedo_color = color; m.roughness = 0.85; mi.material_override = m
	mi.position = P(room, x, y, z) + Vector3(0, size.y * 0.5, 0)
	mi.set_meta("box", size)
	if dress:
		dress.set_room_layer(mi, room)
	add_child(mi)
	if dress:
		dress.dress_story_prop(id, mi, size, room)
	if solid:
		var body := get_node_or_null("Props") as StaticBody3D
		if body == null:
			body = StaticBody3D.new(); body.name = "Props"; body.collision_layer = ArtSlice.L_PROP; body.collision_mask = 0; add_child(body)
		var cs := CollisionShape3D.new(); var b := BoxShape3D.new(); b.size = size; cs.shape = b; cs.position = mi.position
		cs.name = "cs_" + id
		body.add_child(cs)
	_props[id] = mi
	return mi

## Something to look at and press F on. action receives the entry.
## Pickups lie on whatever is really under them, and the prompt moves with them.
func _settle_pickups(under: Array) -> void:
	for id in _props:
		var mi: MeshInstance3D = _props[id]
		if not is_instance_valid(mi) or not mi.has_meta("pickup"):
			continue
		var half: float = (mi.get_meta("box") as Vector3).y * 0.5
		var bottom := mi.global_position - Vector3(0, half, 0)
		var room := room_at(bottom + Vector3(0, 0.05, 0))
		if room == "" or bottom.y - P(room, 0, 0, 0).y < 0.05:
			continue
		var top := dress._surface_under(bottom, 0.35, mi, under)
		if top == -INF:
			continue
		var dy := top - bottom.y
		mi.position.y += dy
		for it in interactables:
			if it.get("id", "") == id:
				it.pos = (it.pos as Vector3) + Vector3(0, dy, 0)

func _spot(id: String, room: String, x: float, y: float, z: float, prompt: String, action: Callable, r := 1.2) -> void:
	interactables.append({"id": id, "pos": P(room, x, y, z), "r": r, "prompt": prompt, "text": [], "action": action})

func _inspect(id: String, room: String, x: float, y: float, z: float, lines: String, clue := "") -> void:
	_spot(id, room, x, y, z, "调查", func(_it):
		_examined(id)
		Game.say(lines)
		if clue != "":
			Story.set_flag(clue), 0.9)

func _pickup(id: String, room: String, x: float, y: float, z: float, item: String, n := 1, line := "", after := Callable(), needs := "") -> void:
	var mesh := _prop(id, room, x, y, z - 0.03, Vector3(0.12, 0.06, 0.08), Color(0.42, 0.34, 0.2), false)
	mesh.set_meta("pickup", true)
	dress.pickup_look(item, mesh, room)
	if z > 0.3:
		dress.stand(room, x, y, z - 0.03)
	_spot(id, room, x, y, z, "拾取", func(it):
		if needs != "" and not Game.has(needs):
			Game.say("锁着。需要：" + _key_name(needs))
			return
		if not Game.can_take(item):
			Game.say("背包满了。")
			return
		Game.add_item(item, n)
		Documents.collect(item)
		Story.taken[id] = true
		interactables.erase(it)
		mesh.queue_free()
		player._play(player.snd_misc, "item_get.mp3", -6.0)
		_examined(id)
		Game.say(line if line != "" else "拾取了 %s。" % Game.ITEMS[item].name)
		if after.is_valid():
			after.call(), 0.9)

func _typewriter(id: String, room: String, x: float, y: float) -> void:
	_prop(id + "_desk", room, x, y, 0.0, Vector3(0.8, 0.72, 0.5), Color(0.22, 0.15, 0.1))
	(_props[id + "_desk"] as MeshInstance3D).mesh = null
	dress.place(room, "wooden_table_02", x, y, 0, {"scale": 0.8, "solid": false}, self)
	var machine := _prop(id, room, x, y, 0.64, Vector3(0.3, 0.14, 0.26), Color(0.06, 0.06, 0.06), false)
	machine.mesh = null
	dress.place(room, "typewriter", x, y, 0, {"z": 0.64, "solid": false}, self)
	_spot(id, room, x, y, 0.8, "使用打字机", func(_it): _use_typewriter())

## The typewriter opens the save page. The photograph is taken before the page covers the screen.
func _use_typewriter() -> void:
	if Story.ribbons_needed() and not Game.has("ribbon"):
		Game.say("打字机需要墨带才能记录。")
		return
	var thumb := _snapshot()
	ui.open_save(func(path): save_at_typewriter(path, thumb))

func save_at_typewriter(path := "", thumb: Image = null) -> void:
	if Story.ribbons_needed() and not Game.take("ribbon"):
		return
	if Story.save_game(player, path, "manual", _place_name(), thumb):
		UISfx.play("save")
		Game.say("进度已记录。" + ("（剩余墨带 %d）" % Game.count("ribbon") if Story.ribbons_needed() else ""))

func _place_name() -> String:
	return rooms[current_room].name if rooms.has(current_room) else ""

func _snapshot() -> Image:
	if DisplayServer.get_name() == "headless":
		return null
	var img := get_viewport().get_texture().get_image()
	if img == null or img.is_empty():
		return null
	img.resize(384, 216, Image.INTERPOLATE_BILINEAR)
	return img

## Chapter breaks save on their own (not on Hardcore, never mid-hunt).
func _on_flag(key: String) -> void:
	if key in ["CH1_DONE", "ch2.done", "ch3.done", "u04.note", "ch5.done"]:
		_autosave(key)

func _autosave(key: String) -> void:
	if not Story.autosaves():
		return
	var seq := _seq
	await get_tree().create_timer(1.5, false).timeout
	while _chasing or (player and player.hiding):
		await get_tree().create_timer(1.0, false).timeout
		if seq != _seq or not is_inside_tree():
			return
	if seq != _seq or player == null or player.dead:
		return
	Story.save_game(player, Story.slot_path("auto"), "auto", _place_name(), _snapshot())

func _examined(id: String) -> void:
	if Story.once("seen_" + id):
		_interactions += 1

func _sfx(file: String, at: Vector3, db := 0.0, pitch := 1.0) -> void:
	var s = load(("res://assets/audio/gen/" if file.ends_with(".wav") else "res://assets/audio/") + file)
	if s == null:
		return
	var a := AudioStreamPlayer3D.new(); a.bus = "SFX"; a.stream = s; a.volume_db = db; a.pitch_scale = pitch; a.max_distance = 40.0
	add_child(a); a.global_position = at; a.play(); a.finished.connect(a.queue_free)

func _wait(seconds: float) -> bool:
	var seq := _seq
	await get_tree().create_timer(seconds, false).timeout
	return seq == _seq and is_inside_tree()

func _door(id: String) -> Door:
	for d in doors:
		if d.id == id:
			return d
	return null

func _line(zh: String, seconds := 0.0) -> void:
	Game.say(zh, seconds)

# the debug dressing of the greybox stays out of the story
func _labels() -> void:
	pass

func _room_lights() -> void:
	pass       # lights belong to the fixtures: ManorDress

## Structure under the finish: only door reveals and the odd edge ever show.
func _mat(kind: String) -> Material:
	var key: String = {"stair": "stairwood", "balustrade": "stairwood", "floor": "concrete", "outdoor": "mud", "ceiling": "ceiling", "ext": "stone_ext", "ladder": "rust", "understair": "panel"}.get(kind, "trim")
	if art == null:
		art = ManorArt.new(self)
	if kind == "ext":      # the low outdoor walls come in quarter-metre pieces
		var low: ShaderMaterial = art.material(key).duplicate()
		low.set_shader_parameter("world_uv", ManorArt.uv_size(key))
		return low
	return art.structural(key)

## A brass knob either side, where the hand goes (Door.handle_point).
var _openings := {}     # door id -> [opening, wall]

func _opening_of(d: Dictionary) -> Array:
	if _openings.is_empty():
		for w in data.layout.walls:
			for o in w.openings:
				if o.door != null:
					_openings[o.door] = [o, w]
	return _openings.get(d.id, [])

## The leaf fills the opening it hangs in.
func _door_height(d: Dictionary) -> float:
	var f := _opening_of(d)
	return float(f[0].h) - 0.01 if not f.is_empty() else 2.05

## Hung on the face of the wall the door opens towards, with the wall's thickness showing as a reveal on the other side.
func _door_inset(d: Dictionary) -> float:
	var f := _opening_of(d)
	if f.is_empty() or d.kind == "hidden":
		return 0.0
	return maxf(float(f[1].t) * 0.5 - 0.035, 0.0)

var doors_kit: ManorDoors

## Each leaf becomes joinery of its spec (ManorDoors); the greybox slab underneath is retired.
func _dress_leaf(pivot: Node3D, side: float, leaf_w: float, d: Dictionary) -> void:
	if d.kind == "hidden":
		return
	if art != null:
		if doors_kit == null:
			doors_kit = ManorDoors.new(art)
		var style := doors_kit.style_of(d, _room(d.a), _room(d.b))
		for c in pivot.get_children():
			if c is MeshInstance3D:
				c.visible = false
		doors_kit.dress_leaf(pivot, side, leaf_w, _door_height(d), style, 1.0, 1)
		var door := pivot.get_parent() as Door
		if door:
			door.feel = ManorDoors.FEEL[style]
			door.speed = door.feel.speed

func _door_material(d: Dictionary) -> Material:
	if art == null:
		art = ManorArt.new(self)
	if d.kind == "hidden":
		return art.material("mahogany" if d.a == "G17" else "plaster_bad")
	return art.material("door" if d.kind != "service" else "door_service")

func _thresholds() -> void:
	pass

# ---------------------------------------------------------------- level content (before the navmesh bakes)
func _before_bake() -> void:
	dress = ManorDress.new(self)
	env.ambient_light_color = Color(0.4, 0.44, 0.54)
	env.fog_light_color = Color(0.012, 0.013, 0.017)
	env.background_color = Color(0.016, 0.02, 0.034)
	art.build_rooms()
	art.build_outside()
	art.commit()
	art.commit_glass()
	dress.build()
	dress.window_lights(art.windows)
	dress.decals()
	art.build_occluders()
	_moon()
	_outdoors()
	_prologue_props()
	_chapter1_props()
	_chapter2_props()
	_chapter3_props()
	_chapter4_props()
	dress.auto_dress()
	# the story's furniture: what took a model, and the plain boxes still standing in for one
	var story_furniture: Array = _props.values().filter(func(h): return h is MeshInstance3D and is_instance_valid(h) and not h.has_meta("pickup") and ((h as MeshInstance3D).mesh == null or (h.get_meta("box", Vector3.ZERO) as Vector3).y > 0.3))
	dress.tidy(story_furniture)
	dress.settle_small(story_furniture)
	_settle_pickups(dress.furniture(story_furniture))

## Enough cold light to find the car and the house by. Only outdoor surfaces see it.
func _moon() -> void:
	var moon := DirectionalLight3D.new()
	moon.name = "Moon"
	moon.rotation_degrees = Vector3(-38, -40, 0)
	moon.light_color = Color(0.56, 0.66, 0.88)
	moon.light_energy = 1.5
	moon.light_specular = 0.2
	moon.light_cull_mask = OUTDOOR_LAYER | Player.BODY_LAYER   # the shadow body too: see ManorDress.light_mask
	add_child(moon)
	# the one lamp left burning at the door: what you walk towards from the car
	var porch := OmniLight3D.new()
	porch.position = E(4.0, -1.2, 2.75)
	porch.light_color = ManorDress.COLORS.warm
	porch.light_energy = 1.8
	porch.omni_range = 8.0
	porch.omni_attenuation = 2.0
	porch.light_specular = 0.16
	porch.light_cull_mask = dress.light_mask("O05")
	add_child(porch)
	var lamp := dress.make("Lantern_01", 1.6)
	if lamp:
		lamp.position = E(4.0, -1.2, 2.42)
		add_child(lamp)

func _outdoors() -> void:
	# the landslide closes the road behind the car
	for i in 7:
		var x := -3.0 + i * 3.0
		var rock := _prop("rock_%d" % i, "O05", x + 4.0, 5.0 + fmod(i * 2.3, 2.0), 0.0, Vector3(3.2, 2.2 + fmod(i * 0.7, 1.4), 3.0), Color(0.2, 0.19, 0.17))
		rock.rotation.y = i * 0.7

func _prologue_props() -> void:
	var body := MeshInstance3D.new(); var bm := BoxMesh.new(); bm.size = Vector3(1.8, 1.15, 4.4); body.mesh = bm
	var mat := StandardMaterial3D.new(); mat.albedo_color = Color(0.06, 0.07, 0.09); mat.roughness = 0.6; body.material_override = mat
	body.position = E(CAR.x, CAR.y, 0.72); body.rotation.y = 0.25
	body.layers = OUTDOOR_LAYER
	add_child(body)
	add_box(body.position, bm.size, 0.25)
	var car := func(dx: float, dy: float, h: float) -> Vector3: return Vector3(body.position.x + dx, h, body.position.z - dy)
	_car_spot("car_phone", car.call(0.95, 0.5, 0.9), "调查手机", func(_it):
		_examined("car_phone")
		_line("屏幕裂了。NO SERVICE。\n“没有信号，什么都没有。”")
		Story.set_flag("prologue.phone")
		_prologue_check())
	_car_spot("car_engine", car.call(0.0, 2.6, 1.0), "尝试发动", func(_it):
		_examined("car_engine")
		_line("“拜托，启动啊。”\n发动机没有反应。")
		Story.set_flag("prologue.engine")
		_prologue_check())
	_car_spot("car_keys", car.call(-0.95, 0.5, 0.9), "调查", func(_it):
		_examined("car_keys")
		_line("车钥匙还插在中控台上。修不好了。"))
	_car_item("car_flashlight", car.call(0.95, -0.2, 0.9), "打开手套箱", "flashlight", 1, "手套箱里有一支手电筒。")
	_car_item("car_bandage", car.call(0.0, -2.5, 0.9), "打开后备箱", "bandage", 1, "后备箱的急救包里有一卷绷带。")

func _car_spot(id: String, at: Vector3, prompt: String, action: Callable) -> void:
	interactables.append({"id": id, "pos": at, "r": 1.3, "prompt": prompt, "text": [], "action": action})

func _car_item(id: String, at: Vector3, prompt: String, item: String, n: int, line: String) -> void:
	_car_spot(id, at, prompt, func(it):
		Game.add_item(item, n)
		Story.taken[id] = true
		interactables.erase(it)
		player._play(player.snd_misc, "item_get.mp3", -6.0)
		_line(line + ("按 %s 开关。" % Settings.key_name("flashlight") if item == "flashlight" else "")))

func _chapter1_props() -> void:
	# G02 vestibule
	_prop("g02_table", "G02", 0.55, 3.5, 0.0, Vector3(0.9, 0.8, 0.4), Color(0.2, 0.13, 0.09))
	_inspect("g02_portrait", "G02", 3.2, 3.4, 1.6, "家族肖像。画框背面写着 1891。\n“他们看起来……很幸福。”")
	_inspect("g02_umbrella", "G02", 0.6, 2.0, 0.6, "两把破伞，还有一把的空位。")
	_inspect("g02_coat", "G02", 3.2, 2.0, 1.2, "一件旧外套，袖口是湿的。")
	# G03 gallery
	_prop("g03_clock", "G03", 10.8, 2.5, 0.0, Vector3(0.5, 2.1, 0.4), Color(0.16, 0.1, 0.06))
	_inspect("g03_clock_i", "G03", 10.8, 2.3, 1.5, "落地钟，指针停在 10:15。")
	_inspect("g03_photo", "G03", 5.2, 0.45, 0.05, "一张撕开的照片，只剩半张脸。", "CLUE_GALLERY_PHOTO")
	# G04 drawing room
	_prop("g04_fireplace", "G04", 4.0, 6.5, 0.0, Vector3(1.8, 1.3, 0.5), Color(0.24, 0.22, 0.2))
	_prop("g04_sofa", "G04", 2.7, 2.0, 0.0, Vector3(2.1, 0.85, 0.9), Color(0.25, 0.2, 0.17))
	_prop("g04_table", "G04", 3.0, 3.4, 0.0, Vector3(1.1, 0.45, 0.6), Color(0.15, 0.09, 0.06))
	_inspect("g04_ashes", "G04", 4.0, 6.2, 0.8, "灰烬早就冷了。")
	_pickup("g04_poker", "G04", 5.15, 6.35, 0.05, "fire_poker", 1, "壁炉边的火钳。滚轮可以切换手上的东西。", func():
		Game.set_weapon("fire_poker"))
	_pickup("g04_herb", "G04", 7.6, 4.62, 1.25, "herb")
	# G06 dining room
	_prop("g06_table", "G06", 4.0, 3.7, 0.0, Vector3(1.2, 0.76, 3.6), Color(0.2, 0.12, 0.08))
	_chair = _prop("g06_chair", "G06", 4.8, 5.6, 0.0, Vector3(0.45, 0.9, 0.45), Color(0.17, 0.1, 0.07), false)
	_inspect("g06_dust", "G06", 4.0, 5.3, 0.8, "五套餐具，第六个位置只有一圈灰尘印。", "CLUE_DINING_SEAT")
	_inspect("g06_family", "G06", 1.0, 5.8, 1.6, "Wren 一家的合照。")
	_prop("g06_phone_t", "G06", 1.2, 1.0, 0.0, Vector3(0.6, 0.8, 0.6), Color(0.2, 0.13, 0.09))
	_spot("g06_phone", "G06", 1.2, 1.0, 0.85, "调查电话", _dining_phone)
	# G07 housekeeper office (safe room, T1)
	_prop("g07_desk", "G07", 2.5, 3.7, 0.0, Vector3(1.9, 0.74, 0.7), Color(0.22, 0.14, 0.09))
	_prop("g07_cabinet", "G07", 4.5, 2.2, 0.0, Vector3(0.5, 1.5, 0.9), Color(0.2, 0.2, 0.18))
	_prop("g07_tape", "G07", 1.95, 3.8, 0.8, Vector3(0.3, 0.12, 0.2), Color(0.1, 0.09, 0.08), false)
	_props["g07_tape"].set_meta("pickup", true)
	_spot("g07_tape_i", "G07", 1.95, 3.75, 0.9, "播放录音", _play_tape, 0.9)
	_inspect("g07_phone", "G07", 3.3, 3.45, 0.82, "“线路断了。”")
	_inspect("g07_calendar", "G07", 0.9, 4.3, 1.5, "1978 年 10 月的日历，停在 15 日。")
	_pickup("g07_key", "G07", 3.1, 3.55, 0.85, "house_service_key", 1, "抽屉里有一把写着 SERVICE 的钥匙。\n餐厅后面那扇仆人门，用的应该就是它。", _chapter1_check)
	_pickup("g07_ribbon", "G07", 2.8, 3.9, 0.85, "ribbon")
	_typewriter("T1", "G07", 0.8, 1.0)
	# G17 library: the ground plan and the bookcase puzzle
	_prop("g17_shelf", "G17", 6.6, 3.0, 0.0, Vector3(0.6, 2.4, 5.2), Color(0.17, 0.1, 0.06))
	_prop("g17_desk", "G17", 1.9, 2.3, 0.0, Vector3(1.8, 0.75, 0.8), Color(0.2, 0.13, 0.08))
	_pickup("g17_map", "G17", 1.9, 2.1, 0.85, "map_fragment_ground", 1, "局部建筑图。边缘写着 OLD WATER PASSAGE。")
	# G26: the lamp room is the one optional side room of act one
	_pickup("g26_shells", "G26", 2.6, 3.6, 0.9, "shell", 2, "灯具柜底下有两发霰弹。")
	for b in [["a", 1.4, 1.0], ["b", 2.0, 1.35], ["c", 3.4, 1.7]]:
		var bid: String = "g17_book_" + b[0]
		_prop(bid, "G17", 6.2, b[1], b[2], Vector3(0.1, 0.26, 0.05), Color(0.42, 0.3, 0.12), false)
		_spot(bid + "_i", "G17", 6.2, b[1], b[2] + 0.1, "推入书脊", func(it):
			Story.set_flag("library." + b[0])
			interactables.erase(it)
			Story.taken[bid + "_i"] = true
			_sfx("door_doorlock.mp3", it.pos, -14.0, 1.4)
			_library_check(), 0.9)

func _chapter2_props() -> void:
	_inspect("g09_bell", "G09", 3.4, 1.2, 1.35, "呼叫铃面板。西侧的铃标签被人撕掉了。", "CLUE_BELL_PANEL")
	_pickup("g09_fuse", "G09", 2.8, 2.2, 0.8, "generator_fuse", 1, "抽屉里有一只旧保险丝。")
	_prop("g10_stove", "G10", 2.0, 5.5, 0.0, Vector3(1.8, 0.9, 0.7), Color(0.13, 0.13, 0.13))
	_prop("g10_table", "G10", 4.3, 3.0, 0.0, Vector3(1.8, 0.85, 0.9), Color(0.25, 0.18, 0.12))
	_spot("g10_log", "G10", 6.1, 4.8, 0.8, "打开储物柜", func(_it):
		if not Game.has("house_service_key"):
			Game.say("柜门锁着。需要：仆役门钥匙")
			return
		_examined("g10_log")
		Documents.collect("staff_log")
		Game.say("员工值班记录：10 月 12 日之后，西侧的铃反复自己响。")
		Story.set_flag("kitchen.investigated"))
	_inspect("g10_bell", "G10", 1.1, 1.0, 1.2, "铃位灯。有一盏还亮着。")
	_prop("g11_sink", "G11", 2.1, 0.42, 0.0, Vector3(1.6, 0.85, 0.7), Color(0.4, 0.4, 0.38))
	_pickup("g11_wrench", "G11", 3.3, 2.5, 0.75, "pipe_wrench", 1, "工具柜里有一把管钳。")
	_inspect("g11_chain", "G11", 3.9, 1.3, 1.2, "这扇门用铁链锁着，门后是向下的楼梯。")
	_prop("g11_tube", "G11", 3.93, 3.0, 1.4, Vector3(0.1, 0.14, 0.14), Color(0.45, 0.34, 0.16), false)
	_inspect("g11_tube_i", "G11", 3.9, 3.0, 1.5, "墙上的铜传声管。管口贴着一张褪色的标签：BOILER。")
	_prop("g13_desk", "G13", 0.5, 2.4, 0.0, Vector3(0.8, 0.74, 1.6), Color(0.22, 0.15, 0.1))
	_pickup("g13_diagram", "G13", 2.0, 3.3, 0.8, "bell_diagram_a", 1, "铃线图残页。")
	_inspect("g13_rota", "G13", 0.7, 3.2, 1.3, "员工值班表。")
	_pickup("g13_ribbon", "G13", 2.8, 3.1, 0.8, "ribbon")
	_typewriter("T2", "G13", 1.0, 1.0)
	_prop("g15_bench", "G15", 2.0, 3.2, 0.0, Vector3(1.6, 0.45, 0.4), Color(0.2, 0.13, 0.08))

## G14: the wardrobe is the room's reason to exist. Seen when the bolt cutters are picked up beside it, hidden in during
## the first hunt (Eleanor hid here in 1978 and left the back-stair key), and torn open in the last act.
func _chapter3_props() -> void:
	_prop("g14_washer1", "G14", 1.2, 3.4, 0.0, Vector3(0.8, 0.95, 0.7), Color(0.45, 0.45, 0.42))
	_prop("g14_washer2", "G14", 2.8, 3.4, 0.0, Vector3(0.8, 0.95, 0.7), Color(0.45, 0.45, 0.42))
	_prop("g14_table", "G14", 1.6, 1.4, 0.0, Vector3(1.8, 0.85, 0.8), Color(0.25, 0.18, 0.12))
	_inspect("g14_washer_i", "G14", 1.2, 3.1, 0.9, "老式洗衣机。滚筒里什么也没有。")
	_pickup("g14_cutters", "G14", 1.7, 1.55, 0.88, "bolt_cutters", 1, "一把断线钳。\n旁边那个大衣柜的门开着一道缝，里面是空的，够藏一个人。", _cutters_taken)
	# a big panelled oak press with doors, back to the east wall, clear of the boot room door
	_wardrobe = dress.place("G14", "GothicCabinet_01", 4.49, 3.0, -90, {"scale": 0.85, "backed": true}, self)
	var front := P("G14", 3.6, 3.0, 0.05)
	var inside := P("G14", 4.49, 3.0, 0.0)
	if _wardrobe:
		inside = Vector3(_wardrobe.position.x, inside.y, _wardrobe.position.z)
	_hide_spot("g14_wardrobe", "G14", 3.9, 3.0, 1.2, "躲进衣柜", inside, front, PI * 0.5, 1.5)

## Act four: the first floor, through its locked landing door, and the guest room. Act five reuses act two's rooms.
## The attic stays optional, reached by the linen-room hatch.
func _chapter4_props() -> void:
	_inspect("a04_board", "A04", 0.15, 3.0, 1.4, "铃位板。每个房间一根铃线、一根铜传声管，全都通到这里。\n通往洗衣间的那根，被人用布塞死了。")
	_pickup("u02_shotgun", "U02", 11.5, 1.85, 0.78, "shotgun", 1, "走廊尽头的小桌上横着一把老式双管猎枪，枪口对着楼梯门。\n枪托上刻着 T. BELL。他在这里守过什么东西。", func():
		Game.mag = Game.mag_size
		Game.set_weapon("shotgun"))
	_pickup("u02_shells", "U02", 11.2, 1.85, 0.78, "shell", 4)
	_pickup("a02_herb", "A02", 4.0, 3.0, 0.05, "herb")
	_pickup("a02_ribbon", "A02", 4.6, 3.2, 0.05, "ribbon")
	_spot("a03_diary", "A03", 2.65, 3.5, 0.66, "阅读日记", func(_it):
		_examined("a03_diary")
		Documents.collect("eleanor_diary")
		Game.say("Eleanor 的日记，1978 年 10 月 14 日：\n“老爷让人锁上了楼梯口那扇门，钥匙交给我。今晚所有人睡楼上。\n我把 Alice 安顿在客房。如果它来了，我教过她躲在哪儿。”", 7.0)
		if Story.once("A03_DIARY"):
			Story.set_objective("去二楼的客房。"))
	_inspect("u13_doors", "U13", 4.0, 1.0, 1.2, "家庭区的几扇门都锁着。")
	_typewriter("T5", "A03", 1.2, 2.6)
	_typewriter("T3", "U09", 1.2, 3.0)
	_hide_spot("u04_bed", "U04", 3.0, 3.0, 0.45, "躲到床底下", P("U04", 3.8, 3.4, 0.0), P("U04", 2.3, 2.4, 0.05), PI, 0.28)
	_spot("u04_under", "U04", 4.6, 3.0, 0.4, "查看床底", func(_it):
		if Story.flag("u04.note"):
			Game.say("床底下只有灰。")
			return
		_take_note())

# ---------------------------------------------------------------- hiding places
var _wardrobe: Node3D
var _hidden_in := ""

func _hide_spot(id: String, room: String, x: float, y: float, z: float, prompt: String, inside: Vector3, out: Vector3, look_yaw: float, eye: float) -> void:
	_spot(id, room, x, y, z, prompt, func(_it):
		if id == "g14_wardrobe" and Story.flag("u04.note") and not Game.has("boiler_room_key"):
			_open_back_panel()
			return
		player.hide_in(inside + Vector3(0, eye, 0), out, look_yaw, eye)
		_hidden_in = id
		player._play(player.snd_misc, "cloth_%d.wav" % (randi() % 3), -8.0)
		if id == "g14_wardrobe" and Story.fired.has("C3_CHASE") and not Game.has("upstairs_key"):
			Game.add_item("upstairs_key")
			Documents.collect("wardrobe_scratch")
			Game.say("黑暗里，手碰到一把挂在钉子上的钥匙。木牌上写着：FIRST FLOOR — GUEST ROOM。\n门板内侧有人用指甲刻了字：IT HEARS. — E.S.", 6.0), 1.4)

func _set_wardrobe_prompt() -> void:
	for it in interactables:
		if it.get("id", "") == "g14_wardrobe":
			it.prompt = "拆开衣柜背板" if Story.flag("u04.note") and not Game.has("boiler_room_key") else "躲进衣柜"

# ---------------------------------------------------------------- flow
func begin(p: Player, l: Listener, u: Node, from_save: bool) -> void:
	player = p; listener = l; ui = u
	_seq += 1
	listener.set_dormant(true)
	listener.died.connect(func(): Story.set_flag("listener.dead"))
	_make_rain()
	room_changed.connect(_on_room)
	if from_save:
		var pl: Dictionary = Story.load_game()
		_apply_saved()
		Story.flag_changed.connect(_on_flag)
		if pl.get("relocate", false):
			player.place(Transform3D(Basis(Vector3.UP, PI), P("G07", 2.5, 1.5, 0.05)))
			return
		player.place(Transform3D(Basis.IDENTITY, Vector3(pl.x, pl.y, pl.z)))
		player.cam_yaw = pl.yaw; player.cam_pitch = pl.pitch
		player.yaw = pl.yaw + PI
		return
	Story.reset()
	_apply_saved()
	Story.flag_changed.connect(_on_flag)
	await _prologue_intro()

func _apply_saved() -> void:
	apply_saved_locks()
	var keep := []
	for it in interactables:
		if not Story.taken.has(it.get("id", "")):
			keep.append(it)
		elif _props.has(it.id):
			_props[it.id].queue_free()
	interactables = keep
	for id in Story.taken:
		if _props.has(id) and is_instance_valid(_props[id]):
			_props[id].queue_free()
	if Story.fired.has("S02"):
		_chair.position.z += 0.12
	_set_wardrobe_prompt()
	# a hunt cannot be resumed from a typewriter: it counts as survived
	for c in [["C3_CHASE", "ch3.done"], ["C4_HUNT", "ch4.done"], ["FINAL", "ch5.done"]]:
		if Story.fired.has(c[0]) and not Story.flag(c[1]):
			Story.set_flag(c[1])
	if Story.flag("listener.dead"):
		listener.remove_dead()
	elif Story.flag("ch3.done") and not Story.fired.has("U02_UP"):
		_prowl_service_wing(P("G12", 8.0, 0.9, 0.05))

func _make_rain() -> void:
	_rain = AudioStreamPlayer.new(); _rain.bus = "Ambience"
	_rain.stream = load("res://assets/audio/gen/rain_loop.wav"); _rain.volume_db = -10.0; add_child(_rain); _rain.play()

var flash := 0.0     # lightning's share of the ambient, on top of the room's own (ManorDress.tick)

func _lightning() -> void:
	flash = 1.4
	RenderingServer.global_shader_parameter_set("storm_flash", 1.0)
	_sfx("thunder_%d.wav" % (randi() % 3), player.global_position + Vector3(20, 25, -30), -2.0)
	await get_tree().create_timer(0.12, false).timeout
	flash = 0.3
	RenderingServer.global_shader_parameter_set("storm_flash", 0.15)
	await get_tree().create_timer(0.1, false).timeout
	flash = 0.9
	RenderingServer.global_shader_parameter_set("storm_flash", 0.6)
	await get_tree().create_timer(0.14, false).timeout
	flash = 0.0
	RenderingServer.global_shader_parameter_set("storm_flash", 0.0)

func _prologue_intro() -> void:
	ui.fade(1.0)
	player.controls_enabled = false
	player.place(Transform3D(Basis(Vector3.UP, PI), E(CAR.x + 1.5, CAR.y + 0.6, 0.05)))
	Story.set_objective("")
	# four seconds of rain and wipers in the dark, then the rockfall (P0-01)
	if not await _wait(4.0): return
	_line("前方有什么东西滚下来了——", 1.5)
	if not await _wait(1.6): return
	_sfx("impact_concrete.mp3", player.global_position, 6.0, 0.55)
	player.jolt_view(1.2)
	_line("“该死！”", 1.6)
	if not await _wait(2.5): return
	await ui.fade(0.0, 2.5)
	player.controls_enabled = true
	Story.set_objective("检查汽车，想办法联系外界。")

func _prologue_check() -> void:
	if Story.flag("prologue.phone") and Story.flag("prologue.engine") and Story.once("SH02"):
		await _lightning()
		_line("闪电照亮了山坡上的轮廓。\n“上面有栋房子。”", 4.0)
		Story.set_objective("找到避雨的地方，联系外界。")

func _on_room(id: String) -> void:
	Story.explored[id] = true
	if _rain:
		_rain.volume_db = -8.0 if rooms[id].kind == "outdoor" else -20.0
	match id:
		"G02": _enter_vestibule()
		"G06": _enter_dining()
		"B01":
			if Story.once("B01_DOOR"):      # the coal store stands open: what is in there can be seen from the cellar
				_door("D45").force_open(0.75)
		"U02":
			if Story.flag("ch3.done") and Story.once("U02_UP"):
				_leave_below()
		"U04": _enter_guest_room()
		"G08":
			if Story.flag("u04.note") and not Story.fired.has("FINAL") and Story.once("G08_BACK"):
				await get_tree().create_timer(1.5, false).timeout
				_sfx("metal_slam_01.mp3", P("G12", 18.0, 0.9, 1.2), -2.0, 0.7)
				_line("仆人区那边传来一声闷响。", 2.6)

func _enter_vestibule() -> void:
	if not Story.once("SH03"):
		return
	var d := _door("D01")
	await get_tree().create_timer(1.1, false).timeout
	d.target = 0.0
	_sfx("door_doorlock.mp3", d.global_position, 2.0, 0.8)
	player.jolt_view(0.35)
	await get_tree().create_timer(1.2, false).timeout
	_line("“有人吗？”", 2.5)
	Story.set_objective("寻找电话或通信设备，弄清楚庄园里有没有人。")

func _play_tape(_it: Dictionary) -> void:
	_examined("g07_tape_i")
	Documents.collect("tape_1978")
	if not Story.once("C1_TAPE"):
		Game.say("磁带卡住了，只剩静电。")
		return
	var at := P("G07", 1.95, 3.8, 0.9)
	_sfx("tape_static.wav", at, -6.0)
	_line("“If you can hear this...”\n（如果你能听到这段话……）", 3.0)
	if not await _wait(3.2): return
	_line("……", 1.8)
	if not await _wait(2.0): return
	_line("“...the basement...”\n（……地下室……）", 2.6)
	if not await _wait(2.8): return
	_sfx("door_doorlock.mp3", at, -10.0, 1.6)
	if not await _wait(0.6): return
	_line("“喂？你是谁？”", 2.2)
	Story.set_flag("story.radioMessageHeard")
	Story.set_objective("寻找录音的来源。")
	_left_desk_at = _t
	_chapter1_check()

func _chapter1_check() -> void:
	if Game.has("house_service_key") and Story.flag("story.radioMessageHeard") and Story.once("CH1_DONE"):
		Story.set_objective("录音提到了地下室。用仆役门钥匙，从餐厅后面进仆人区。")

func _library_check() -> void:
	if Story.flag("library.a") and Story.flag("library.b") and Story.flag("library.c") and not Story.unlocked.has("library_books_puzzle"):
		unlock("library_books_puzzle")
		_sfx("door_unlockdoor.mp3", P("G17", 6.0, 6.8, 1.0), 0.0, 0.7)
		_line("书架后面传来机括松开的声音。")

func _enter_dining() -> void:
	# S02: only on a later visit, and only after something else was examined
	if Story.fired.has("g06_visited") and _interactions >= 1 and Story.once("S02"):
		await get_tree().create_timer(1.6, false).timeout
		var tw := create_tween()
		tw.tween_property(_chair, "position:z", _chair.position.z + 0.12, 0.7)
		_sfx("door_creak.mp3", _chair.global_position, -8.0, 1.5)
	Story.once("g06_visited")
	# S03: the dead telephone rings once the kitchen has been looked at
	if Story.flag("kitchen.investigated") and Story.once("S03"):
		await get_tree().create_timer(1.0, false).timeout
		var at := P("G06", 1.2, 1.0, 0.85)
		for i in 3:
			_sfx("phone_ring.wav", at, -2.0)
			await get_tree().create_timer(2.6, false).timeout
		Story.set_flag("s03.rang")

func _dining_phone(_it: Dictionary) -> void:
	_examined("g06_phone")
	if Story.flag("s03.rang") and Story.once("S03_ANSWER"):
		_sfx("tape_static.wav", P("G06", 1.2, 1.0, 0.85), -10.0)
		if not await _wait(2.0): return
		_line("（女人的低语）“...can you hear me?”", 2.6)
		if not await _wait(2.8): return
		_sfx("listener_breath_0.wav", P("G06", 1.2, 1.0, 0.85), -6.0)
		_line("呼吸声。金属敲击声。\n电话断了。", 3.0)
		return
	Game.say("“线路断了。”")

func _cutters_taken() -> void:
	Story.set_objective("用断线钳剪开洗涤间那扇门上的铁链。")

## Act two's second mention of the basement, through the house's own speaking tube by the chained door.
func _tube_voice() -> void:
	Documents.collect("tube_boiler")
	var at := P("G11", 3.93, 3.0, 1.45)
	_sfx("tape_static.wav", at, -8.0, 0.9)
	if not await _wait(1.2): return
	_line("（传声管里，一个女人的声音）“……地下室……锅炉房……”", 3.2)
	if not await _wait(3.4): return
	_line("“……别出声。”", 2.2)
	if not await _wait(2.4): return
	_line("“……是磁带里那个声音。”", 2.4)
	Story.set_flag("ch2.done")
	Story.set_objective("剪断铁链，下到地下室。")

# ---------------------------------------------------------------- the Listener: three encounters
func _process(delta: float) -> void:
	super._process(delta)
	if dress:
		dress.tick(delta)
	if player == null:
		return
	_t += delta
	Story.playtime += delta
	# S01: three knocks behind the filing cabinet, four seconds after the tape stops
	if _left_desk_at >= 0.0 and _t - _left_desk_at > 4.0 and Story.once("S01"):
		_left_desk_at = -1.0
		_s01_knocks()
	if current_room == "G11" and Game.has("bolt_cutters") and Story.once("C2_TUBE"):
		_tube_voice()
	# S04: breathing behind the storage door, only while close
	if current_room == "G12" and player.global_position.distance_to(P("G12", 11.0, 0.1, 1.2)) < 1.8 and Story.once("S04"):
		_sfx("listener_breath_1.wav", P("G12", 11.0, -0.2, 1.2), -8.0)
	# C3: passing the open coal store door, he sees it
	if current_room == "B02" and player.global_position.distance_to(P("B02", 5.0, 3.0, 0.05)) < 1.6 and Story.once("C3_CHASE"):
		_basement_encounter()
	if _hidden_in != "" and not player.hiding:
		_hidden_in = ""
	if _chasing:
		_tick_chase(delta)

func _s01_knocks() -> void:
	var at := P("G07", 4.3, 2.2, 1.0)
	for i in 3:
		_sfx("door_lockeddoorhandlejiggle.mp3", at, -4.0, 0.7)
		await get_tree().create_timer(0.55, false).timeout

## C3: it is crouched in the coal store with its back to the door. He freezes, steps back, and an empty can rolls off
## the rack under his heel. The sound is his: it goes into the NoiseBus like any other.
func _basement_encounter() -> void:
	listener.appear(P("B03", 2.0, 3.0, 0.05), PI)
	listener.pose.head_tilt = 0.3
	if not await _wait(2.4): return
	_line("（极轻）“……那是什么？”", 2.2)
	if not await _wait(2.2): return
	var heel := player.global_position + Vector3(0, 0.2, 0)
	_sfx("metal_falling_01.mp3", heel, 2.0, 1.1)
	NoiseBus.emit_noise(heel, 14.0, "object", player)
	listener._face_point(player.global_position)
	listener.yaw = atan2(player.global_position.x - listener.global_position.x, player.global_position.z - listener.global_position.z)
	if not await _wait(1.0): return
	_line("“衣柜……洗衣间那个衣柜！”", 2.4)
	# the way back up is the way he came: every door on it is still standing open behind him
	for id in ["D44", "D24", "D11", "D13"]:
		_door(id).force_open(0.75)
	_start_chase("basement")

func _start_chase(kind: String) -> void:
	listener.start_hunt()
	_chase_kind = kind
	_chasing = true
	_chase_t = 0.0
	_lost_t = 0.0
	_searching = false
	Story.set_objective("躲起来。")

var _chase_kind := "basement"
var _lost_t := 0.0
var _searching := false

func _tick_chase(delta: float) -> void:
	if listener.dead:
		_end_chase()
		return
	_chase_t += delta
	if _searching:
		return
	if player.hiding and _hidden_in in ["g14_wardrobe", "u04_bed"]:
		_search(_hidden_in)
		return
	if _chase_kind == "final" and listener.hp <= Listener.HP_MAX * 0.5:
		_end_chase()
		return
	var dist := listener.global_position.distance_to(player.global_position)
	_lost_t = 0.0 if listener._can_see_player() or dist < 10.0 else _lost_t + delta
	if is_safe_room(current_room) or _lost_t > 12.0 or _chase_t > 180.0:
		_end_chase()

## It comes to the hiding place, stands at it and listens. The first two times it gives up; the last time it doesn't.
func _search(spot: String) -> void:
	_searching = true
	var seq := _seq
	var front: Vector3 = P("G14", 3.6, 3.0, 0.05) if spot == "g14_wardrobe" else P("U04", 2.5, 3.2, 0.05)
	await _walk(front, "hunt")
	if seq != _seq or not _chasing:
		return
	if not player.hiding:
		_searching = false
		listener.start_hunt()
		return
	listener.stand_listening()
	listener._face_point(P("G14", 4.62, 3.0, 1.2) if spot == "g14_wardrobe" else P("U04", 3.8, 3.4, 0.3))
	if _chase_kind == "final":
		if not await _wait(1.2): return
		_tear_open()
		return
	for i in 3:
		_sfx("listener_click_%d.wav" % (randi() % 4), listener.global_position + Vector3(0, 1.8, 0), -2.0)
		if not await _wait(1.6): return
		if not player.hiding:
			_searching = false
			listener.start_hunt()
			return
	_end_chase()

func _on_nav(p: Vector3) -> Vector3:
	return NavigationServer3D.map_get_closest_point(get_world_3d().navigation_map, p)

func _walk(to: Vector3, how: String) -> void:
	var done := [false]
	listener.walk_to(to, how, func(): done[0] = true)
	var t := 0.0
	while not done[0] and t < 60.0 and not listener.dead and is_inside_tree():
		await get_tree().process_frame
		t += get_process_delta_time()

## The last act: the wardrobe no longer protects him. It rips the door off and drags him out.
func _tear_open() -> void:
	_sfx("metal_slam_01.mp3", P("G14", 4.62, 3.0, 1.2), 4.0, 0.8)
	_sfx("zombie_growl_%d.mp3" % (1 + randi() % 16), listener.global_position + Vector3(0, 1.8, 0), 4.0, 0.8)
	if _wardrobe:
		var tw := create_tween()
		tw.tween_property(_wardrobe, "rotation:z", _wardrobe.rotation.z + 0.08, 0.12)
		tw.tween_property(_wardrobe, "rotation:z", _wardrobe.rotation.z, 0.2)
	player.leave_hiding()
	player.take_damage(18.0, listener.global_position)
	player.jolt_view(0.8)
	_line("“不——！”", 1.6)
	_searching = false
	listener.start_hunt()

func _end_chase() -> void:
	_chasing = false
	_searching = false
	match _chase_kind:
		"basement":
			Story.set_flag("ch3.done")
			Story.set_objective("它还在仆人区里转。绕前厅回主楼梯，用钥匙打开二楼的门，去客房。" if Game.has("upstairs_key") else "它还在仆人区里转。衣柜里好像挂着什么东西。")
			if not listener.dead:
				# out through the boot room, the way the final act brings it back
				_door("D58").force_open(0.75)
				listener.walk_to(P("G15", 2.0, 2.0, 0.05), "patrol", func(): _prowl_service_wing(P("G12", 8.0, 0.9, 0.05)))
		"upstairs":
			Story.set_flag("ch4.done")
			if not listener.dead:
				listener.walk_to(P("G08", 3.0, 8.0, 0.05), "patrol", func(): listener.set_dormant(true))
			if player.hiding and _hidden_in == "u04_bed" and not Story.flag("u04.note"):
				await get_tree().create_timer(2.0, false).timeout
				_take_note()
			elif not Story.flag("u04.note"):
				Story.set_objective("它走了。客房的床底下好像有东西。")
		"final":
			Story.set_flag("ch5.done")
			Story.set_objective("用锅炉房钥匙打开锅炉房。地下室煤仓里那扇门。")
			if not listener.dead:
				_line("它踉跄着退开，从洗涤间的楼梯逃回了地下。", 3.0)
				listener.walk_to(P("B01", 3.0, 2.0, 0.05), "retreat", func(): listener.set_dormant(true))

## After the first hunt it prowls the service wing: free to hear and hunt, but its patrols stay between him and the way back.
func _prowl_service_wing(at: Vector3) -> void:
	if listener.dead:
		return
	if listener.process_mode == Node.PROCESS_MODE_DISABLED:
		listener.appear(at, 0.0)
	listener.leash = ["G12", "G11", "G23", "G10", "G09"]
	listener.release(15.0)

## Upstairs, for a while, it is only a sound: a door slams somewhere below and the house goes quiet.
func _leave_below() -> void:
	if listener.dead:
		return
	listener.leash = []
	listener.set_dormant(true)
	await get_tree().create_timer(2.0, false).timeout
	_sfx("door_doorlock.mp3", P("G12", 9.0, 0.9, 1.2), -4.0, 0.7)

## C4: it follows him up the main stair, through the door he left unlocked.
func _enter_guest_room() -> void:
	if not Story.flag("ch3.done") or Story.flag("listener.dead") or not Story.once("C4_HUNT"):
		return
	if not await _wait(3.0): return
	listener.appear(_on_nav(P("G08", 3.0, 8.0, 0.05)), PI)
	_sfx("zombie_moan_%d.mp3" % (1 + randi() % 17), listener.global_position + Vector3(0, 1.8, 0), 0.0, 0.8)
	_line("楼梯上传来沉重的脚步声。", 2.4)
	if not await _wait(2.0): return
	_line("“它上来了……”", 2.0)
	_start_chase("upstairs")

## Under the bed slats, taped where only someone lying there would find it.
func _take_note() -> void:
	if not Story.once("U04_NOTE"):
		return
	Game.add_item("eleanor_note")
	Documents.collect("eleanor_note")
	Story.set_flag("u04.note")
	Game.say("床板底下用胶带粘着一张纸条：\n“它没在洗衣间的衣柜里找到我。锅炉房的钥匙，我塞在那个衣柜的背板后面。\n如果有人读到这个——下去，把它关掉。 — E.S.”", 8.0)
	Story.set_objective("回洗衣间，拆开衣柜的背板。")
	_set_wardrobe_prompt()

## C5: the key behind the back panel, then it comes back through the boot room door it left by.
func _open_back_panel() -> void:
	_sfx("door_unlockdoor.mp3", P("G14", 4.62, 3.0, 1.0), -4.0, 1.3)
	Game.add_item("boiler_room_key")
	_examined("g14_panel")
	Game.say("背板是松的。后面的夹层里，用布包着一把钥匙：BOILER ROOM。", 3.5)
	_set_wardrobe_prompt()
	if Story.flag("listener.dead") or not Story.once("FINAL"):
		return
	if not await _wait(4.0): return
	_sfx("step_%d.mp3" % (1 + randi() % 7), P("G15", 1.5, 2.9, 0.1), 0.0, 0.7)
	if not await _wait(1.4): return
	listener.appear(P("G15", 1.5, 2.9, 0.05), -PI * 0.5)
	_door("D58").force_open(0.75)
	_sfx("metal_slam_01.mp3", _door("D58").global_position, 4.0, 0.6)
	_line("“……它回来了。”", 1.8)
	_chase_kind = "final"
	_chasing = true
	_chase_t = 0.0
	_lost_t = 0.0
	_searching = false
	Story.set_objective("活下去。")
	if player.hiding and _hidden_in == "g14_wardrobe":
		_search("g14_wardrobe")
	else:
		listener.start_hunt()

func _opens_from_here(lock: String) -> bool:
	var here := current_room
	match lock:
		"kitchen_latch": return here == "G23"
		"music_salon_latch": return here == "G05"
		"back_porch_latch": return here == "G15"
	return false

## Locks that no key opens say why instead of naming a key.
func _lock_lines(lock: String) -> Array:
	match lock:
		"salon_jammed": return ["门板受潮胀死了，推不动。"]
		"g18_blocked": return ["暗门后面被什么重东西顶住了。"]
		"roof_hatch": return ["检修口外面是暴雨里的屋顶。不能出去。"]
		"back_stair_bolt": return ["门从楼梯那一侧闩住了。"]
		"clock_room_rusted": return ["钟室的门锁锈死了，钥匙孔里塞满了铁锈。"]
		"service_walk_nailed": return ["维修走道的门被人从这一侧钉死了。"]
	return super._lock_lines(lock)

## The boiler room is as far as this build goes: opening it ends the run.
func unlock(lock: String) -> void:
	super.unlock(lock)
	if lock == "boiler_room_key" and ui and Story.once("SLICE_END"):
		_end_of_slice()

func _end_of_slice() -> void:
	if not await _wait(1.6): return
	await ui.fade(1.0, 2.0)
	var killed: bool = Story.flag("listener.dead")
	ui.show_ending({"id": "slice_killed" if killed else "slice_driven",
		"name": "锅炉房" if not killed else "寂静的房子",
		"text": ("它死在了这栋房子里。锅炉房的门开了，楼下只剩下水管的声音。\nEleanor 说的“把它关掉”，指的是什么，还要往下走才知道。" if killed else
			"它逃回了地下。锅炉房的门在你身后打开，热气和铁锈的味道涌上来。\nEleanor 说的“把它关掉”，就在这下面。") +
			"\n\n这是本版本的终点。之后的章节还在制作中。"})
	ui.fade(0.0)
