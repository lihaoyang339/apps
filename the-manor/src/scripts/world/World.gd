class_name World
extends Node3D
## Common level interface used by the player, The Listener, UI and tests.
## Collision layers: 1 world static, 2 doors, 3 player, 4 enemy, 5 enemy hitboxes.

const L_WORLD := 1
const L_DOOR := 2
const L_PLAYER := 4
const L_ENEMY := 8
const L_HITBOX := 16
const L_NAVBLOCK := 64        # baked into the navmesh, collides with nothing: keeps The Listener out of safe rooms

signal room_changed(room_id: String)

static var _lut: ImageTexture3D

var world_name := ""
var rooms := {}               # id -> {id, name, aabb: AABB, neighbors: [], level, acoustics: [size, wet]}
var doors: Array = []         # Door nodes
var interactables: Array = [] # {pos, r, prompt, text, node}
var spawn := Transform3D.IDENTITY
var nav_region: NavigationRegion3D
var env: Environment
var current_room := ""
var static_body: StaticBody3D
var nav_ready := false
var nav_mask := L_WORLD
var nav_min_region := 1.0     # side of the smallest isolated navmesh island kept, in cells

func room_at(p: Vector3) -> String:
	var best := ""
	var best_vol := INF
	for id in rooms:
		var a: AABB = rooms[id].aabb
		if a.grow(0.05).has_point(p):
			var v := a.get_volume()
			if v < best_vol:
				best_vol = v; best = id
	return best

## What the floor is made of here: wood, stone, carpet, water, metal or dirt.
func surface_at(_p: Vector3) -> String:
	return "wood"

func set_player_room(id: String) -> void:
	if id == "" or id == current_room:
		return
	current_room = id
	var ac: Array = rooms[id].get("acoustics", [0.5, 0.12])
	Settings.set_room_acoustics(ac[0], ac[1])
	room_changed.emit(id)

## Static box collider + optional occluder (walls are perfect occluders for occlusion culling).
func add_box(center: Vector3, size: Vector3, yaw := 0.0, occluder := false, layer := L_WORLD) -> void:
	if static_body == null:
		static_body = StaticBody3D.new()
		static_body.name = "StaticWorld"
		static_body.collision_layer = L_WORLD
		static_body.collision_mask = 0
		add_child(static_body)
	var cs := CollisionShape3D.new()
	var b := BoxShape3D.new()
	b.size = size
	cs.shape = b
	cs.transform = Transform3D(Basis(Vector3.UP, yaw), center)
	static_body.add_child(cs)
	if occluder and size.y > 1.6 and maxf(size.x, size.z) > 0.8:
		var oi := OccluderInstance3D.new()
		var bo := BoxOccluder3D.new()
		bo.size = size * Vector3(0.98, 0.98, 0.98)
		oi.occluder = bo
		oi.transform = cs.transform
		add_child(oi)

## Bake a navmesh for AI from static colliders only (doors are opened by the AI itself).
## agent_r is rounded up to whole cells and eroded from both sides of an opening: keep it a multiple of
## cell small enough that the 0.9 m doors stay open.
func bake_navigation(cell := 0.1, agent_r := 0.3, agent_h := 1.9, climb := 0.45) -> void:
	nav_region = NavigationRegion3D.new()
	nav_region.name = "Nav"
	var nm := NavigationMesh.new()
	nm.cell_size = cell
	nm.cell_height = 0.05
	nm.agent_radius = agent_r
	nm.agent_height = agent_h
	nm.agent_max_climb = climb
	nm.agent_max_slope = 46.0
	nm.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	nm.geometry_collision_mask = nav_mask
	nm.region_min_size = nav_min_region
	nav_region.navigation_mesh = nm
	add_child(nav_region)
	NavigationServer3D.map_set_cell_size(get_world_3d().navigation_map, cell)
	NavigationServer3D.map_set_cell_height(get_world_3d().navigation_map, 0.05)
	_bake_nav()

func _bake_nav() -> void:
	var nm := nav_region.navigation_mesh
	var src := NavigationMeshSourceGeometryData3D.new()
	NavigationServer3D.parse_source_geometry_data(nm, src, self)
	NavigationServer3D.bake_from_source_geometry_data_async(nm, src, func():
		nav_region.navigation_mesh = nm
		nav_ready = true)

## After a lock opens: the old mesh stays valid until the new bake lands.
func rebake_navigation() -> void:
	if nav_region:
		_bake_nav()

func door_near(p: Vector3, max_d := 1.8) -> Node:
	var best: Node = null
	var bd := max_d
	for d in doors:
		var dd: float = d.global_position.distance_to(Vector3(p.x, d.global_position.y, p.z))
		if dd < bd:
			bd = dd; best = d
	return best

## How much a sound travelling from a to b is muffled by solid geometry (0 = clear, 1 = fully blocked).
func occlusion_between(a: Vector3, b: Vector3) -> float:
	var q := PhysicsRayQueryParameters3D.create(a, b, L_WORLD | L_DOOR)
	var space := get_world_3d().direct_space_state
	var hits := 0
	var from := a
	for i in 3:
		q.from = from
		var r := space.intersect_ray(q)
		if r.is_empty():
			break
		hits += 1
		from = r.position + (b - a).normalized() * 0.4
	return clampf(hits * 0.45, 0.0, 1.0)

func make_environment() -> WorldEnvironment:
	var we := WorldEnvironment.new()
	env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color(0.008, 0.008, 0.01)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.reflected_light_source = Environment.REFLECTION_SOURCE_DISABLED
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.45
	env.glow_enabled = true
	env.glow_intensity = 0.22
	env.glow_bloom = 0.02
	env.glow_hdr_threshold = 1.2
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SOFTLIGHT
	env.ssao_enabled = true
	env.ssao_radius = 1.1
	env.ssao_intensity = 2.4
	env.ssao_power = 1.7
	env.ssao_detail = 0.6
	env.ssao_ao_channel_affect = 0.3
	env.ssao_light_affect = 0.18
	env.adjustment_enabled = true
	env.adjustment_color_correction = grade_lut()
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.volumetric_fog_density = 0.018
	env.volumetric_fog_albedo = Color(0.72, 0.76, 0.82)
	env.volumetric_fog_anisotropy = 0.35
	env.volumetric_fog_length = 26.0
	we.environment = env
	add_child(we)
	_make_film_layer()
	return we

func _make_film_layer() -> void:
	var layer := CanvasLayer.new(); layer.name = "Film"; layer.layer = -1
	var r := ColorRect.new()
	r.set_anchors_preset(Control.PRESET_FULL_RECT)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var m := ShaderMaterial.new(); m.shader = load("res://shaders/film.gdshader"); r.material = m
	layer.add_child(r)
	add_child(layer)
	# screen effects intensity (accessibility): grain and vignette scale with it, 0 turns them off
	var fx := func():
		var k: float = Settings.get_v("screen_fx")
		m.set_shader_parameter("vignette", 0.46 * k)
		m.set_shader_parameter("grain", 0.055 * k)
	fx.call()
	var on_change := func(key): if key == "screen_fx": fx.call()
	Settings.changed.connect(on_change)
	tree_exiting.connect(func(): if Settings.changed.is_connected(on_change): Settings.changed.disconnect(on_change))

## Colour grade baked into a 3D LUT: desaturated, slightly crushed blacks, cold shadows, warm only in the
## highlights, so candlelight is the one warm thing in a frame.
static func grade_lut() -> Texture3D:
	if _lut:
		return _lut
	const N := 17
	var layers: Array[Image] = []
	for b in N:
		var img := Image.create_empty(N, N, false, Image.FORMAT_RGB8)
		for g in N:
			for r in N:
				img.set_pixel(r, g, _grade(Color(r / (N - 1.0), g / (N - 1.0), b / (N - 1.0))))
		layers.append(img)
	_lut = ImageTexture3D.new()
	_lut.create(Image.FORMAT_RGB8, N, N, N, false, layers)
	return _lut

static func _grade(c: Color) -> Color:
	var v := Vector3(c.r, c.g, c.b)
	var l := v.dot(Vector3(0.2126, 0.7152, 0.0722))
	v = Vector3(l, l, l).lerp(v, 0.74)
	var curve := func(x: float) -> float:
		x = pow(x, 1.03)
		return lerpf(x, x * x * (3.0 - 2.0 * x), 0.22)
	v = Vector3(curve.call(v.x), curve.call(v.y), curve.call(v.z))
	var shadows := Vector3(0.9, 0.98, 1.08)
	var highs := Vector3(1.05, 1.0, 0.92)
	v *= shadows.lerp(highs, smoothstep(0.08, 0.62, l))
	return Color(clampf(v.x, 0.0, 1.0), clampf(v.y, 0.0, 1.0), clampf(v.z, 0.0, 1.0))
