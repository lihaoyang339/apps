class_name ManorArt
extends RefCounted
## The manor's finish, built over the structure without touching it: room-by-room walls, floors and ceilings with their
## joinery, windows, the facade and roofs. Nothing here collides; the structure underneath still decides where you can walk.
## Room furniture and light fixtures are in ManorDress.gd.

# key: [texture (assets/mats folder, or Txxxx from the art slice), tint, metres per repeat, roughness, normal strength, fade, grime, dust, mottle]
# Roughness comes from the art direction's table, per material. The T textures and tints are the art slice's own: this is that look.
const MATS := {
	"oxblood": ["decrepit_wallpaper", Color(0.5, 0.17, 0.15), 2.0, 0.9, 1.0, 0.04, 0.0, 0.0, 0.3],
	"damask_sage": ["decrepit_wallpaper", Color(0.27, 0.33, 0.25), 2.0, 0.9, 1.0, 0.04, 0.0, 0.0, 0.3],
	"damask_gold": ["decrepit_wallpaper", Color(0.42, 0.32, 0.17), 2.0, 0.9, 1.0, 0.04, 0.0, 0.0, 0.3],
	"oxblood_deep": ["decrepit_wallpaper", Color(0.38, 0.13, 0.12), 2.0, 0.9, 1.0, 0.04, 0.0, 0.0, 0.3],
	"sage": ["T0138", Color(0.36, 0.42, 0.33), 3.0, 0.92, 1.0, 0.15, 0.0, 0.0, 0.35],
	"plaster": ["T0138", Color(0.56, 0.52, 0.45), 3.0, 0.92, 1.0, 0.1, 0.25, 0.0, 0.35],
	"plaster_bad": ["T0138", Color(0.6, 0.56, 0.48), 2.6, 0.94, 1.2, 0.1, 0.5, 0.0, 0.6],
	"ceiling": ["T0072", Color(0.56, 0.54, 0.5), 3.5, 0.95, 0.7, 0.1, 0.0, 0.0, 0.25],
	"paper_worn": ["decrepit_wallpaper", Color(0.9, 0.85, 0.74), 2.2, 0.9, 1.0, 0.1, 0.2, 0.0, 0.35],
	"paper_a": ["Wallpaper001A", Color(0.36, 0.33, 0.27), 1.1, 0.9, 0.8, 0.12, 0.1, 0.0, 0.3],
	"paper_b": ["Wallpaper002A", Color(0.34, 0.3, 0.25), 1.1, 0.9, 0.8, 0.12, 0.1, 0.0, 0.3],
	"paper_c": ["Wallpaper001C", Color(0.3, 0.34, 0.27), 1.1, 0.9, 0.8, 0.12, 0.1, 0.0, 0.3],
	"panel": ["T0003", Color(0.48, 0.36, 0.28), 1.6, 0.78, 0.9, 0.0, 0.12, 0.0, 0.15],
	"trim": ["T0003", Color(0.4, 0.3, 0.23), 1.6, 0.78, 0.9, 0.0, 0.0, 0.15, 0.1],
	"beam": ["T0087", Color(0.42, 0.33, 0.27), 1.8, 0.78, 1.0, 0.0, 0.0, 0.2, 0.0],
	"stairwood": ["T0006", Color(0.5, 0.42, 0.36), 2.2, 0.72, 1.0, 0.0, 0.0, 0.0, 0.1],
	"mahogany": ["T0087", Color(0.5, 0.4, 0.34), 1.8, 0.72, 1.0, 0.0, 0.1, 0.1, 0.1],
	"door": ["T0003", Color(0.36, 0.26, 0.19), 2.3, 0.76, 0.8, 0.0, 0.0, 0.0, 0.0],
	"door_frame": ["T0003", Color(0.46, 0.35, 0.27), 2.3, 0.76, 0.8, 0.0, 0.0, 0.0, 0.0],
	"door_service": ["T0006", Color(0.78, 0.72, 0.62), 2.2, 0.78, 1.0, 0.0, 0.2, 0.0, 0.1],
	"parquet": ["T0157", Color(0.5, 0.4, 0.33), 2.0, 0.72, 1.0, 0.0, 0.0, 0.0, 0.25],
	"herringbone": ["T0124", Color(0.5, 0.39, 0.31), 2.0, 0.72, 1.0, 0.08, 0.0, 0.0, 0.25],
	"strip": ["T0198", Color(0.56, 0.46, 0.38), 2.4, 0.72, 1.0, 0.0, 0.0, 0.0, 0.25],
	"planks": ["old_planks_02", Color(0.86, 0.78, 0.68), 2.4, 0.74, 1.0, 0.0, 0.1, 0.0, 0.25],
	"darkplanks": ["T0321", Color(0.72, 0.64, 0.56), 2.4, 0.78, 1.0, 0.0, 0.3, 0.0, 0.2],
	"flags": ["T0066", Color(0.92, 0.88, 0.8), 3.0, 0.82, 1.0, 0.1, 0.2, 0.0, 0.3],
	"marble_hall": ["T0066", Color(0.9, 0.87, 0.8), 3.0, 0.5, 0.8, 0.05, 0.15, 0.0, 0.3, 0.9, Color(0.26, 0.24, 0.23)],
	"quarry": ["T0315", Color(1.0, 0.88, 0.8), 2.0, 0.82, 1.0, 0.0, 0.3, 0.0, 0.3],
	"glazed": ["T0318", Color(0.72, 0.7, 0.62), 1.2, 0.62, 1.2, 0.0, 0.5, 0.0, 0.3],
	"checker_tile": ["checkered_pavement_tiles", Color(0.62, 0.6, 0.56), 2.0, 0.7, 0.8, 0.0, 0.2, 0.0, 0.2],
	"flag": ["large_floor_tiles_02", Color(0.72, 0.7, 0.64), 2.4, 0.82, 1.0, 0.0, 0.3, 0.0, 0.3],
	"carpet": ["dirty_carpet", Color(0.86, 0.36, 0.3), 2.2, 0.95, 1.0, 0.0, 0.0, 0.0, 0.2],
	"velvet": ["velour_velvet", Color(0.26, 0.07, 0.07), 0.8, 0.95, 0.6, 0.0, 0.0, 0.0, 0.0],
	"velvet_green": ["velour_velvet", Color(0.17, 0.24, 0.17), 0.8, 0.95, 0.6, 0.0, 0.0, 0.0, 0.0],
	"linen": ["velour_velvet", Color(0.42, 0.38, 0.32), 0.8, 0.95, 0.4, 0.0, 0.0, 0.0, 0.0],
	"brass": ["rusty_metal_02", Color(0.42, 0.32, 0.16), 1.0, 0.48, 0.5, 0.0, 0.0, 0.0, 0.0],
	"brick": ["castle_brick_01", Color(0.78, 0.7, 0.62), 2.6, 0.88, 1.2, 0.0, 0.4, 0.0, 0.4],
	"mossy": ["mossy_brick", Color(1.0, 1.0, 0.9), 2.6, 0.86, 1.2, 0.0, 0.5, 0.0, 0.4],
	"rock": ["mossy_rock", Color(0.58, 0.58, 0.55), 4.5, 0.86, 1.5, 0.0, 0.3, 0.0, 0.3],
	"concrete": ["concrete_floor_worn_001", Color(0.66, 0.63, 0.58), 3.0, 0.88, 1.0, 0.0, 0.3, 0.0, 0.4],
	"rust": ["rusty_metal_02", Color(0.72, 0.66, 0.6), 2.0, 0.7, 1.0, 0.0, 0.0, 0.0, 0.0],
	"cobble": ["cobblestone_floor_01", Color(0.92, 0.88, 0.82), 3.0, 0.82, 1.0, 0.0, 0.0, 0.0, 0.3],
	"mud": ["brown_mud_rocks_01", Color(0.85, 0.78, 0.66), 5.0, 0.9, 1.0, 0.0, 0.0, 0.0, 0.3],
	"stone_ext": ["rustic_stone_wall", Color(0.95, 0.88, 0.72), 3.2, 0.82, 1.2, 0.0, 0.35, 0.0, 0.4],
	"rubble_ext": ["castle_brick_01", Color(0.66, 0.5, 0.42), 3.0, 0.82, 1.2, 0.0, 0.35, 0.0, 0.4],
	"slate": ["grey_roof_tiles_02", Color(0.5, 0.5, 0.52), 3.0, 0.8, 1.0, 0.0, 0.0, 0.0, 0.3],
}
# floor, wall above the dado, wall below it (null: none), dado height, ceiling, cornice
const STYLE := {
	"G02": ["marble_hall", "oxblood_deep", "panel", 1.05, "ceiling", true],
	"G03": ["parquet", "plaster", "panel", 1.05, "ceiling", true],
	"G04": ["herringbone", "damask_sage", "panel", 1.05, "ceiling", true],
	"G05": ["strip", "damask_gold", "panel", 1.05, "ceiling", true],
	"G06": ["herringbone", "oxblood", "panel", 1.25, "ceiling", true],
	"G07": ["strip", "plaster", "mahogany", 1.0, "ceiling", false],
	"G08": ["marble_hall", "oxblood_deep", "panel", 1.25, "ceiling", true],
	"G09": ["darkplanks", "plaster", "door_service", 1.0, "ceiling", false],
	"G10": ["quarry", "plaster", "glazed", 1.5, "ceiling", false],
	"G11": ["quarry", "plaster", "glazed", 1.5, "ceiling", false],
	"G12": ["quarry", "plaster", "door_service", 1.0, "ceiling", false],
	"G13": ["darkplanks", "plaster", "door_service", 0.95, "ceiling", false],
	"G14": ["quarry", "plaster_bad", null, 0.0, "ceiling", false],
	"G15": ["quarry", "plaster_bad", "door_service", 0.9, "ceiling", false],
	"G16": ["strip", "sage", "mahogany", 1.1, "ceiling", true],
	"G17": ["strip", "sage", "mahogany", 1.1, "ceiling", true],
	"G18": ["darkplanks", "plaster_bad", null, 0.0, "ceiling", false],
	"G20": ["flag", "plaster_bad", "brick", 0.55, "ceiling", false],
	"G21": ["flag", "plaster_bad", "brick", 0.55, "ceiling", false],
	"G22": ["darkplanks", "darkplanks", null, 0.0, "darkplanks", false],
	"G23": ["flag", "plaster_bad", null, 0.0, "ceiling", false],
	"G24": ["darkplanks", "plaster_bad", "door_service", 0.95, "ceiling", false],
	"G25": ["flag", "brick", null, 0.0, "ceiling", false],
	"G26": ["darkplanks", "plaster_bad", null, 0.0, "ceiling", false],
	"U01": ["parquet", "oxblood_deep", "panel", 1.0, "ceiling", true],
	"U02": ["parquet", "paper_a", "panel", 0.95, "ceiling", true],
	"U13": ["parquet", "paper_a", "panel", 0.95, "ceiling", false],
	"U03": ["planks", "paper_b", "door_service", 0.85, "ceiling", false],
	"U04": ["strip", "paper_c", "panel", 0.85, "ceiling", true],
	"U05": ["herringbone", "oxblood", "panel", 0.9, "ceiling", true],
	"U06": ["planks", "paper_c", null, 0.0, "ceiling", false],
	"U07": ["checker_tile", "plaster", "glazed", 1.2, "ceiling", false],
	"U08": ["strip", "damask_gold", "panel", 0.9, "ceiling", true],
	"U09": ["planks", "plaster", null, 0.0, "ceiling", false],
	"U10": ["strip", "sage", "mahogany", 1.1, "ceiling", true],
	"U11": ["planks", "paper_worn", "door_service", 0.8, "ceiling", false],
	"U12": ["darkplanks", "plaster_bad", null, 0.0, "ceiling", false],
}
const ATTIC := ["planks", "darkplanks", null, 0.0, "darkplanks", false]
const CELLAR := ["flag", "brick", null, 0.0, "brick", false]
const WET := ["flag", "mossy", null, 0.0, "mossy", false]
const NATURAL := ["rock", "rock", null, 0.0, "rock", false]
const WET_ROOMS := ["B07", "B10", "B11", "B13"]
const NATURAL_ROOMS := ["B08", "B09"]
# window size per room [width, height, sill, spacing]; rooms not listed take the default for their level
const WINDOWS := {
	"G04": [1.25, 2.7, 0.7, 2.6], "G05": [1.2, 2.6, 0.7, 2.4], "G20": [1.25, 2.3, 0.75, 1.7], "G21": [1.25, 2.5, 0.75, 1.7], "G06": [1.2, 2.5, 0.85, 2.6], "G17": [1.1, 2.8, 0.9, 2.8], "G03": [1.1, 2.3, 0.8, 2.6],
	"G08": [1.5, 3.1, 0.9, 6.0], "U01": [1.5, 2.5, 0.2, 6.0], "G10": [1.0, 1.9, 1.2, 2.6], "G02": [0.0, 0.0, 0.0, 0.0],
}
const NO_WINDOW := ["G02", "G07", "G16", "G18", "G23", "G24", "G25", "G26", "U07", "U09", "U12", "A07"]
# heavy drapes where someone cared how the room looked; working rooms keep bare glass
const DRAPES := {"G03": "velvet_green", "G04": "velvet_green", "G05": "velvet", "G06": "velvet", "G08": "velvet", "G17": "velvet_green", "U01": "velvet", "U02": "velvet_green", "U03": "linen", "U04": "linen", "U05": "velvet", "U06": "linen", "U08": "velvet_green", "U10": "velvet_green", "U11": "linen"}
const GRAND := ["G03", "G04", "G05", "G06", "G08", "G16", "G17", "U01", "U05", "U08", "U10"]
const ROSES := {"G04": [[3.6, 3.0]], "G05": [[3.5, 3.0]], "G06": [[4.0, 3.7]], "G08": [[3.0, 1.2]], "G17": [[3.5, 3.7]], "U01": [[3.0, 8.0]], "U05": [[3.5, 2.6]], "U08": [[2.5, 3.0]], "U10": [[2.5, 2.5]]}
const OUTSIDE := "outside"       # finish on the outer shell: on the moon's layer
const SIDE_LIGHT := Color(0.58, 0.68, 0.86)

# The building's outer shapes, drawn from outside only: [x0, x1, y0, y1, eave, ridge, ridge axis (x, y, p = pyramid), wall]
const BLOCKS := [
	[1.0, 7.0, -5.0, -1.0, 3.4, 6.4, "y", "stone_ext"],
	[1.0, 7.0, -1.15, 3.8, 7.6, 10.4, "x", "stone_ext"],
	[-7.35, 1.0, -3.35, 4.0, 8.2, 13.0, "y", "stone_ext"],
	[-14.35, -7.0, -2.35, 6.3, 7.8, 11.6, "x", "stone_ext"],
	[1.0, 13.35, 3.8, 7.4, 7.8, 10.8, "x", "stone_ext"],
	[7.0, 13.35, -5.35, 4.0, 9.6, 15.0, "y", "stone_ext"],
	[-14.35, 1.0, 7.2, 14.55, 8.0, 12.4, "x", "stone_ext"],
	[1.0, 11.35, 7.4, 14.2, 8.0, 12.2, "x", "stone_ext"],
	[1.0, 8.0, 14.2, 18.05, 5.4, 8.8, "y", "rubble_ext"],
	[-8.85, -3.5, 14.55, 20.55, 3.5, 6.0, "y", "rubble_ext"],
	[-3.5, 1.0, 14.55, 17.55, 3.3, 5.2, "x", "rubble_ext"],
	[-3.5, 8.0, 18.05, 20.85, 3.0, 4.6, "x", "rubble_ext"],
	[8.0, 18.55, 13.7, 20.55, 8.2, 12.0, "x", "rubble_ext"],
	[12.0, 17.35, 20.55, 25.55, 11.8, 16.6, "p", "rubble_ext"],
	[8.0, 12.0, 20.85, 24.85, 3.2, 5.4, "y", "rubble_ext"],
	[17.35, 22.35, 18.0, 24.85, 3.1, 5.2, "y", "rubble_ext"],
	[-22.35, -17.65, 16.3, 19.85, 2.8, 4.6, "x", "rubble_ext"],
]
const GLASS_BLOCKS := [[-17.3, -14.35, -1.3, 9.0, 3.6, 5.3, "y"], [-26.3, -14.35, 9.0, 16.3, 3.8, 6.4, "x"]]
const CHIMNEYS := [[-4.0, -1.5, 14.2], [-12.0, 1.5, 13.0], [-10.0, 11.0, 14.0], [-3.0, 11.0, 14.0], [3.0, 9.0, 13.6], [4.0, 16.0, 10.6], [10.0, 16.0, 13.6], [20.0, 21.0, 7.0], [3.0, 5.6, 12.2]]

var m: Wrenfield
var _st := {}           # "level|material" -> SurfaceTool
var _mat_cache := {}
var _glass: StandardMaterial3D
var _rain: ShaderMaterial
var _pilaster_runs: Array = []
var windows: Array = [] # {room, pos (inside face, engine), into (engine dir), w, h}

func _init(world: Wrenfield) -> void:
	m = world

# ---------------------------------------------------------------- materials
func material(key: String) -> Material:
	if _mat_cache.has(key):
		return _mat_cache[key]
	var d: Array = MATS[key]
	var t: PackedStringArray = _texture_paths(d[0])
	var mat := ShaderMaterial.new()
	mat.shader = load("res://shaders/aged.gdshader")
	mat.set_shader_parameter("albedo_tex", load(t[0])); mat.set_shader_parameter("use_albedo_tex", true)
	mat.set_shader_parameter("albedo_color", d[1])
	mat.set_shader_parameter("normal_tex", load(t[1])); mat.set_shader_parameter("use_normal_tex", true)
	mat.set_shader_parameter("normal_scale", d[4])
	mat.set_shader_parameter("rough_tex", load(t[2])); mat.set_shader_parameter("use_rough_tex", true)
	mat.set_shader_parameter("rough_lock", d[3])
	mat.set_shader_parameter("fast_noise", true); mat.set_shader_parameter("noise_tex", load("res://assets/decals/noise.png"))
	mat.set_shader_parameter("fade", d[5]); mat.set_shader_parameter("grime", d[6]); mat.set_shader_parameter("dust", d[7]); mat.set_shader_parameter("mottle", d[8])
	if d.size() > 9:      # chequered stone: the art slice's foyer treatment
		mat.set_shader_parameter("checker", d[9]); mat.set_shader_parameter("tint2", d[10])
	if key.begins_with("door"):
		mat.set_shader_parameter("uv_swap", true)
	_mat_cache[key] = mat
	return mat

## The same material for the structure's meshes, whose UVs are in metres rather than this table's repeats.
func structural(key: String) -> Material:
	var k := "metres|" + key
	if not _mat_cache.has(k):
		var mat: ShaderMaterial = material(key).duplicate()
		mat.set_shader_parameter("uv_scale", Vector2.ONE / uv_size(key))
		_mat_cache[k] = mat
	return _mat_cache[k]

static func _texture_paths(name: String) -> PackedStringArray:
	if name.begins_with("T0"):
		var n := int(name.substr(1))      # the slice's exporter numbers each set albedo, normal, ORM
		return PackedStringArray([MatLib.TEX_DIR + "T%04d.jpg" % n, MatLib.TEX_DIR + "T%04d.jpg" % (n + 1), MatLib.TEX_DIR + "T%04d.jpg" % (n + 2)])
	var dir := "res://assets/mats/%s/" % name
	return PackedStringArray([dir + "diff.jpg", dir + "nor.jpg", dir + "rough.jpg"])

static func uv_size(key: String) -> float:
	return float(MATS[key][2])

# ---------------------------------------------------------------- mesh building
func _tool(level: String, key: String) -> SurfaceTool:
	var k := level + "|" + key
	if not _st.has(k):
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		_st[k] = st
	return _st[k]

## One rectangle in engine space, a..d around its edge, front side towards n, textured at world scale.
func quad(level: String, key: String, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, flat_uv := false) -> void:
	var st := _tool(level, key)
	var s := uv_size(key)
	var ua: Vector2; var ub: Vector2; var uc: Vector2; var ud: Vector2
	if flat_uv:      # floors and ceilings: world X, Z, so patterns carry on from room to room
		ua = Vector2(a.x, a.z) / s; ub = Vector2(b.x, b.z) / s; uc = Vector2(c.x, c.z) / s; ud = Vector2(d.x, d.z) / s
	else:            # walls: along the wall, up the wall
		var along := (b - a).length()
		var base := a.x + a.z
		ua = Vector2(base, a.y) / s; ub = Vector2(base + along, b.y) / s; uc = Vector2(base + along, c.y) / s; ud = Vector2(base, d.y) / s
	var clockwise := (b - a).cross(c - a).dot(n) > 0.0
	var order := [0, 2, 1, 0, 3, 2] if clockwise else [0, 1, 2, 0, 2, 3]
	var ps := [a, b, c, d]
	var us := [ua, ub, uc, ud]
	for i in order:
		st.set_normal(n); st.set_uv(us[i]); st.add_vertex(ps[i])

## Solid box in spec coordinates (x0..x1, y0..y1, z0..z1), all faces.
func box(level: String, key: String, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float) -> void:
	var E := Wrenfield.E
	var p000: Vector3 = E.call(x0, y0, z0); var p100: Vector3 = E.call(x1, y0, z0); var p110: Vector3 = E.call(x1, y1, z0); var p010: Vector3 = E.call(x0, y1, z0)
	var p001: Vector3 = E.call(x0, y0, z1); var p101: Vector3 = E.call(x1, y0, z1); var p111: Vector3 = E.call(x1, y1, z1); var p011: Vector3 = E.call(x0, y1, z1)
	quad(level, key, p000, p100, p101, p001, Vector3.BACK)
	quad(level, key, p100, p110, p111, p101, Vector3.RIGHT)
	quad(level, key, p110, p010, p011, p111, Vector3.FORWARD)
	quad(level, key, p010, p000, p001, p011, Vector3.LEFT)
	quad(level, key, p001, p101, p111, p011, Vector3.UP, true)
	quad(level, key, p000, p100, p110, p010, Vector3.DOWN, true)

func commit() -> void:
	for k in _st:
		var parts: PackedStringArray = k.split("|")
		var st: SurfaceTool = _st[k]
		st.generate_tangents()
		var mi := MeshInstance3D.new()
		mi.name = "art_%s_%s" % [parts[1], parts[0]]
		mi.mesh = st.commit()
		mi.material_override = material(parts[1])
		_home(parts[0], mi)
	_st.clear()

## Finish meshes are per room, not per level: each room gets frustum culled on its own and can keep its lights to itself.
func _home(owner: String, mi: MeshInstance3D) -> void:
	if m.levels.has(owner):
		m.levels[owner].add_child(mi)
		return
	if owner == OUTSIDE:
		mi.layers = Wrenfield.OUTDOOR_LAYER
		m.levels["G"].add_child(mi)
		return
	var z: float = m._floor_z(m._room(owner))
	mi.layers = m.dress.room_layer(owner)
	m.levels[m._level_of(z + 0.3)].add_child(mi)
	mi.set_instance_shader_parameter("floor_y", z)

# ---------------------------------------------------------------- rooms
func style_of(r: Dictionary) -> Array:
	var id: String = r.id
	if STYLE.has(id):
		return STYLE[id]
	if id in NATURAL_ROOMS:
		return NATURAL
	if id in WET_ROOMS:
		return WET
	if r.level == "A":
		return ATTIC
	return CELLAR

func build_rooms() -> void:
	var L: Dictionary = m.data.layout
	var voids: Array = L.slabs.filter(func(s): return s.kind == "void")
	for r in m.data.ROOMS:
		if r.kind == "outdoor":
			continue
		_floor_and_ceiling(r, voids)
	for w in L.walls:
		var a = m._room(w.room)
		if a.kind != "outdoor":
			_wall_side(w, a)
		if w.neighbour != null:
			var b = m._room(w.neighbour)
			if b.kind != "outdoor" and b.level == a.level:
				_wall_side(w, b)
	for r in m.data.ROOMS:
		if r.kind != "outdoor":
			_ceiling_joinery(r)
	_stair_carpet()
	_pilaster_pass()

## The grand stair's red runner, held at each step; narrow stairs stay bare wood.
func _stair_carpet() -> void:
	for st in m.data.layout.stairs:
		if st.id != "S01":
			continue
		var run: Dictionary = st.run
		var n: int = st.steps
		var mid: float = (float(st.x[0]) + float(st.x[1])) * 0.5
		for i in n:
			var a: float = lerpf(run.from, run.to, float(i) / n); var b: float = lerpf(run.from, run.to, float(i + 1) / n)
			var z: float = maxf(lerpf(st.za, st.zb, float(i) / n), lerpf(st.za, st.zb, float(i + 1) / n))
			box("G", "carpet", mid - 0.55, mid + 0.55, minf(a, b), maxf(a, b), z - 0.17, z + 0.012)

## Where a room's ceiling actually is: the floor of a room above can hang below its nominal height, so the finish comes down to meet it.
func ceiling_top(r: Dictionary) -> float:
	var z: float = m._floor_z(r)
	var top: float = z + r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
	for s in m.data.layout.slabs:
		if s.kind != "floor" or s.get("outdoor", false) or s.room == r.id:
			continue
		var under: float = float(s.z) - float(s.t)
		if under < top - 0.001 and under > z + 1.8 and s.x[0] < r.x[1] - 0.05 and s.x[1] > r.x[0] + 0.05 and s.y[0] < r.y[1] - 0.05 and s.y[1] > r.y[0] + 0.05:
			top = under
	return top

func _level_key(z: float) -> String:
	return m._level_of(z + 0.3)

func _floor_and_ceiling(r: Dictionary, voids: Array) -> void:
	var st: Array = style_of(r)
	var z: float = m._floor_z(r)
	var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
	var lvl: String = r.id
	var E := Wrenfield.E
	if not r.has("ramp"):
		var rects: Array = [[r.x[0], r.x[1], r.y[0], r.y[1]]]
		for v in voids:
			if absf(float(v.z) - z) < 0.01:
				rects = Wrenfield._subtract(rects, [v.x[0], v.x[1], v.y[0], v.y[1]])
		for c in rects:
			quad(lvl, st[0], E.call(c[0], c[2], z + 0.006), E.call(c[1], c[2], z + 0.006), E.call(c[1], c[3], z + 0.006), E.call(c[0], c[3], z + 0.006), Vector3.UP, true)
	var top: float = ceiling_top(r)
	var over: Array = [[r.x[0], r.x[1], r.y[0], r.y[1]]]
	for v in voids:
		if float(v.z) > top - 0.8 and float(v.z) < top + 0.8:
			over = Wrenfield._subtract(over, [v.x[0], v.x[1], v.y[0], v.y[1]])
	for c in over:
		quad(lvl, st[4], E.call(c[0], c[2], top - 0.006), E.call(c[1], c[2], top - 0.006), E.call(c[1], c[3], top - 0.006), E.call(c[0], c[3], top - 0.006), Vector3.DOWN, true)

## One face of a wall, inside room r: panelling, paper, skirting, dado rail and cornice, cut around its door openings.
func _wall_side(w: Dictionary, r: Dictionary) -> void:
	var st: Array = style_of(r)
	var z0: float = m._floor_z(r)
	var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
	var top: float = ceiling_top(r)
	var lvl: String = r.id
	var is_y: bool = w.axis == "y"
	var center: float = (r.y[0] + r.y[1]) * 0.5 if is_y else (r.x[0] + r.x[1]) * 0.5
	var sgn := 1.0 if center > float(w.at) else -1.0
	var plane: float = float(w.at) + sgn * (float(w.t) * 0.5 + 0.006)
	var rs: Array = r.x if is_y else r.y
	var lo: float = maxf(float(w.s[0]), float(rs[0]))
	var hi: float = minf(float(w.s[1]), float(rs[1]))
	if hi - lo < 0.02:
		return
	var ops: Array = w.openings.duplicate()
	ops.sort_custom(func(a, b): return a.s[0] < b.s[0])
	var cur := lo
	var dado: float = float(st[3])
	for o in ops:
		var a: float = maxf(float(o.s[0]), lo); var b: float = minf(float(o.s[1]), hi)
		if b <= a:
			continue
		_wall_piece(lvl, st, is_y, plane, sgn, cur, a, z0, top, dado)
		var door_top: float = minf(float(o.base[1]) + float(o.h), top)
		_wall_piece(lvl, st, is_y, plane, sgn, a, b, door_top, top, dado if z0 + dado > door_top else 0.0, z0)
		if o.kind != "hidden":
			_casing(lvl, is_y, plane, sgn, a, b, z0, door_top)
		cur = b
	_wall_piece(lvl, st, is_y, plane, sgn, cur, hi, z0, top, dado)
	# joinery runs the wall's length, broken at the doors
	var pieces: Array = []
	cur = lo
	for o in ops:
		pieces.append([cur, maxf(float(o.s[0]) - 0.09, cur)]); cur = minf(float(o.s[1]) + 0.09, hi)
	pieces.append([cur, hi])
	var wood := "trim" if r.level != "B" and r.level != "N" else ""
	if wood != "" and st[1] != "plaster_bad" or st[2] != null:
		for p in pieces:
			if p[1] - p[0] < 0.05:
				continue
			_strip(lvl, "trim", is_y, plane, sgn, p[0], p[1], z0, z0 + 0.16, 0.025)
			if dado > 0.0:
				_strip(lvl, "trim", is_y, plane, sgn, p[0], p[1], z0 + dado - 0.03, z0 + dado + 0.04, 0.035)
				if st[2] in ["panel", "mahogany"]:
					_panelling(lvl, is_y, plane, sgn, p[0], p[1], z0, dado)
	if st[5]:
		if r.id in GRAND:
			_cornice(lvl, is_y, plane, sgn, lo, hi, top)
			if dado > 0.0:
				for p in pieces:
					_pilaster_runs.append([lvl, is_y, plane, sgn, p[0], p[1], z0 + dado + 0.04, top - 0.34, r.id])
		else:
			_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.2, top, 0.07)
			_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.3, top - 0.2, 0.03)
	if w.get("exterior", false) and (float(w.t) > 0.3 or r.id in ["G20", "G21"]) and not (r.id in NO_WINDOW) and r.level in ["G", "U", "S", "A"]:
		_windows(w, r, is_y, plane, sgn, lo, hi, ops, z0, top, lvl)

## Real frame-and-panel below the rail: stiles and rails proud of the panel, a thin moulding inside each one.
func _panelling(lvl: String, is_y: bool, plane: float, sgn: float, a: float, b: float, z0: float, dado: float) -> void:
	const STILE := 0.085
	var run := b - a
	if run < 0.3:
		return
	var n := maxi(1, roundi(run / 0.72))
	var step := run / n
	var lo := z0 + 0.16; var hi := z0 + dado - 0.03
	_strip(lvl, "trim", is_y, plane, sgn, a, b, lo, lo + 0.07, 0.016)
	_strip(lvl, "trim", is_y, plane, sgn, a, b, hi - 0.07, hi, 0.016)
	for i in n + 1:
		var c := a + step * i
		_strip(lvl, "trim", is_y, plane, sgn, clampf(c - STILE * 0.5, a, b - STILE), clampf(c + STILE * 0.5, a + STILE, b), lo + 0.07, hi - 0.07, 0.016)
	const M := 0.014
	for i in n:
		var c0 := a + step * i + STILE * 0.5 + 0.022; var c1 := a + step * (i + 1) - STILE * 0.5 - 0.022
		var z_lo := lo + 0.07 + 0.022; var z_hi := hi - 0.07 - 0.022
		if c1 - c0 < 0.1 or z_hi - z_lo < 0.1:
			continue
		_strip(lvl, "trim", is_y, plane, sgn, c0, c1, z_lo, z_lo + M, 0.008)
		_strip(lvl, "trim", is_y, plane, sgn, c0, c1, z_hi - M, z_hi, 0.008)
		_strip(lvl, "trim", is_y, plane, sgn, c0, c0 + M, z_lo + M, z_hi - M, 0.008)
		_strip(lvl, "trim", is_y, plane, sgn, c1 - M, c1, z_lo + M, z_hi - M, 0.008)

## A run of moulding you can read as joinery: frieze, dentils, then steps out to the ceiling.
func _cornice(lvl: String, is_y: bool, plane: float, sgn: float, lo: float, hi: float, top: float) -> void:
	_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.36, top - 0.22, 0.02)
	_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.22, top - 0.19, 0.04)
	_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.13, top - 0.07, 0.085)
	_strip(lvl, "trim", is_y, plane, sgn, lo, hi, top - 0.07, top, 0.12)
	var x := lo + 0.04
	while x < hi - 0.08:
		_strip(lvl, "trim", is_y, plane, sgn, x, x + 0.05, top - 0.19, top - 0.13, 0.065)
		x += 0.115

## Pilasters carry the eye from the panelling to the cornice, at a rhythm that fits each stretch of wall and steps round the windows.
func _pilaster_pass() -> void:
	for run in _pilaster_runs:
		var lvl: String = run[0]; var is_y: bool = run[1]; var plane: float = run[2]; var sgn: float = run[3]
		var a: float = run[4]; var b: float = run[5]; var z0: float = run[6]; var z1: float = run[7]
		if b - a < 1.1:
			continue
		var n := maxi(1, roundi((b - a) / 1.75))
		for i in n + 1:
			var c := lerpf(a + 0.1, b - 0.1, float(i) / n)
			var blocked := false
			for w in windows:
				if w.room != run[8]:
					continue
				var wp: Vector3 = w.pos
				var ws: float = wp.x if is_y else -wp.z
				var wn: float = -wp.z if is_y else wp.x
				if absf(wn - plane) < 0.5 and absf(ws - c) < float(w.w) * 0.5 + 0.6:
					blocked = true
			if blocked:
				continue
			const HW := 0.085
			_strip(lvl, "trim", is_y, plane, sgn, c - HW, c + HW, z0, z1, 0.035)
			_strip(lvl, "panel", is_y, plane, sgn, c - HW + 0.025, c + HW - 0.025, z0 + 0.12, z1 - 0.16, 0.042)
			_strip(lvl, "trim", is_y, plane, sgn, c - HW - 0.025, c + HW + 0.025, z0, z0 + 0.09, 0.05)
			_strip(lvl, "trim", is_y, plane, sgn, c - HW - 0.03, c + HW + 0.03, z1 - 0.12, z1, 0.055)

## Round plaster ceiling rose: stepped discs, what a chandelier hangs from.
func ceiling_rose(lvl: String, x: float, y: float, top: float, radius: float) -> void:
	var E := Wrenfield.E
	for step in [[1.0, 0.02], [0.66, 0.045], [0.3, 0.08]]:
		var rr: float = radius * float(step[0]); var d: float = step[1]
		const N := 20
		for i in N:
			var a0 := TAU * i / N; var a1 := TAU * (i + 1) / N
			var p0: Vector3 = E.call(x + cos(a0) * rr, y + sin(a0) * rr, top - d); var p1: Vector3 = E.call(x + cos(a1) * rr, y + sin(a1) * rr, top - d)
			var q0: Vector3 = E.call(x + cos(a0) * rr, y + sin(a0) * rr, top - 0.001); var q1: Vector3 = E.call(x + cos(a1) * rr, y + sin(a1) * rr, top - 0.001)
			var mid: Vector3 = (p0 + p1) * 0.5 - (E.call(x, y, top - d) as Vector3)
			quad(lvl, "ceiling", p0, p1, q1, q0, (mid.normalized() + Vector3.DOWN * 1.6).normalized(), true)    # shaded like a chamfer, not a dark wall
			var c: Vector3 = E.call(x, y, top - d)
			quad(lvl, "ceiling", c, p0, p1, p1, Vector3.DOWN, true)

## One-off joinery: boxes in a local frame, merged by material. Returns the instances under a new node.
func built(parts: Array) -> Node3D:
	var root := Node3D.new()
	for p in parts:
		box("_built", p[0], p[1], p[2], p[3], p[4], p[5], p[6])
	for k in _st.keys():
		if k.begins_with("_built|"):
			var st: SurfaceTool = _st[k]
			st.generate_tangents()
			var mi := MeshInstance3D.new(); mi.mesh = st.commit()
			mi.material_override = material(k.split("|")[1])
			root.add_child(mi)
			_st.erase(k)
	return root

func _wall_piece(lvl: String, st: Array, is_y: bool, plane: float, sgn: float, a: float, b: float, z0: float, z1: float, dado: float, floor_z := INF) -> void:
	if b - a < 0.01 or z1 - z0 < 0.01:
		return
	var base: float = z0 if floor_z == INF else floor_z
	var split: float = base + dado
	if dado > 0.0 and st[2] != null and split > z0 and split < z1:
		_flat(lvl, st[2], is_y, plane, sgn, a, b, z0, split)
		_flat(lvl, st[1], is_y, plane, sgn, a, b, split, z1)
	else:
		_flat(lvl, st[1], is_y, plane, sgn, a, b, z0, z1)

func _flat(lvl: String, key: String, is_y: bool, plane: float, sgn: float, a: float, b: float, z0: float, z1: float) -> void:
	var E := Wrenfield.E
	var n := Vector3(0, 0, -sgn) if is_y else Vector3(sgn, 0, 0)
	if is_y:
		quad(lvl, key, E.call(a, plane, z0), E.call(b, plane, z0), E.call(b, plane, z1), E.call(a, plane, z1), n)
	else:
		quad(lvl, key, E.call(plane, a, z0), E.call(plane, b, z0), E.call(plane, b, z1), E.call(plane, a, z1), n)

## A moulding standing proud of the wall by depth.
func _strip(lvl: String, key: String, is_y: bool, plane: float, sgn: float, a: float, b: float, z0: float, z1: float, depth: float) -> void:
	var p0 := minf(plane, plane + sgn * depth); var p1 := maxf(plane, plane + sgn * depth)
	if is_y:
		box(lvl, key, a, b, p0, p1, z0, z1)
	else:
		box(lvl, key, p0, p1, a, b, z0, z1)

## The door frame. Real geometry: it is what makes a doorway read at a glance.
func _casing(lvl: String, is_y: bool, plane: float, sgn: float, a: float, b: float, z0: float, door_top: float) -> void:
	const W := 0.13        # architrave
	const HEAD := 0.17
	_strip(lvl, "trim", is_y, plane, sgn, a - W, a, z0, door_top + HEAD, 0.03)
	_strip(lvl, "trim", is_y, plane, sgn, b, b + W, z0, door_top + HEAD, 0.03)
	_strip(lvl, "trim", is_y, plane, sgn, a - 0.025, a, z0, door_top, 0.05)      # bead against the opening
	_strip(lvl, "trim", is_y, plane, sgn, b, b + 0.025, z0, door_top, 0.05)
	_strip(lvl, "trim", is_y, plane, sgn, a - 0.025, b + 0.025, door_top, door_top + 0.025, 0.05)
	_strip(lvl, "trim", is_y, plane, sgn, a - W, b + W, door_top, door_top + HEAD, 0.03)
	_strip(lvl, "trim", is_y, plane, sgn, a - W - 0.04, b + W + 0.04, door_top + HEAD, door_top + HEAD + 0.035, 0.07)   # cornice
	_strip(lvl, "trim", is_y, plane, sgn, a - W - 0.015, b + W + 0.015, door_top + HEAD - 0.025, door_top + HEAD, 0.05)
	_strip(lvl, "panel", is_y, plane, sgn, a - W - 0.012, a + 0.012, z0, z0 + 0.26, 0.05)    # plinth blocks take the skirting
	_strip(lvl, "panel", is_y, plane, sgn, b - 0.012, b + W + 0.012, z0, z0 + 0.26, 0.05)

func _ceiling_joinery(r: Dictionary) -> void:
	var z: float = m._floor_z(r)
	var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
	var top: float = ceiling_top(r)
	var lvl: String = r.id
	var w: float = r.x[1] - r.x[0]; var d: float = r.y[1] - r.y[0]
	if ROSES.has(r.id):
		for at in ROSES[r.id]:
			ceiling_rose(lvl, r.x[0] + at[0], r.y[0] + at[1], top, 0.55)
	if r.id in ["G03", "G06", "G17", "G16", "G04"]: # coffered: heavy beams, the room's weight overhead
		var n := roundi(w / 2.0)
		for i in range(1, n):
			var x: float = r.x[0] + w * i / n
			box(lvl, "beam", x - 0.09, x + 0.09, r.y[0], r.y[1], top - 0.24, top)
		var k := roundi(d / 2.0)
		for i in range(1, k):
			var y: float = r.y[0] + d * i / k
			box(lvl, "beam", r.x[0], r.x[1], y - 0.07, y + 0.07, top - 0.16, top)
	elif r.level == "A":                           # the roof's own timbers, low enough to feel
		var n := maxi(2, roundi(w / 1.5))
		for i in range(1, n):
			var x: float = r.x[0] + w * i / n
			box(lvl, "darkplanks", x - 0.09, x + 0.09, r.y[0], r.y[1], top - 0.32, top)
		var mid: float = (r.y[0] + r.y[1]) * 0.5
		if d > 3.0:
			box(lvl, "darkplanks", r.x[0], r.x[1], mid - 0.12, mid + 0.12, top - 0.45, top - 0.3)
			var posts := maxi(1, roundi(w / 3.0))
			for i in posts:
				var x: float = r.x[0] + w * (i + 0.5) / posts
				if absf(mid - r.y[0]) > 1.2:
					box(lvl, "darkplanks", x - 0.09, x + 0.09, mid - 0.09, mid + 0.09, z, top - 0.45)
	elif r.id in ["G20", "G21"]:                   # iron glazing ribs, what's left of the roof's structure
		var n := maxi(3, roundi(maxf(w, d) / 1.3))
		for i in range(1, n):
			if w > d:
				var x: float = r.x[0] + w * i / n
				box(lvl, "rust", x - 0.025, x + 0.025, r.y[0], r.y[1], top - 0.09, top)
			else:
				var y: float = r.y[0] + d * i / n
				box(lvl, "rust", r.x[0], r.x[1], y - 0.025, y + 0.025, top - 0.09, top)
		var mid_x: float = (r.x[0] + r.x[1]) * 0.5; var mid_y: float = (r.y[0] + r.y[1]) * 0.5
		if w > d:
			box(lvl, "rust", r.x[0], r.x[1], mid_y - 0.04, mid_y + 0.04, top - 0.15, top)
		else:
			box(lvl, "rust", mid_x - 0.04, mid_x + 0.04, r.y[0], r.y[1], top - 0.15, top)
	elif r.id in ["G10", "G11", "G14"]:            # working rooms: plain joists
		var n := maxi(2, roundi(w / 1.2))
		for i in range(1, n):
			var x: float = r.x[0] + w * i / n
			box(lvl, "darkplanks", x - 0.06, x + 0.06, r.y[0], r.y[1], top - 0.16, top)
	elif r.level == "B" and not (r.id in NATURAL_ROOMS):
		var n := maxi(2, roundi(w / 2.4))         # brick piers and ribs
		for i in range(1, n):
			var x: float = r.x[0] + w * i / n
			box(lvl, "brick", x - 0.16, x + 0.16, r.y[0], r.y[1], top - 0.22, top)

# ---------------------------------------------------------------- occlusion
## Walls, floors and ceilings as occluders: furnished rooms behind a wall or under a floor aren't drawn. Runtime boxes, since the
## level is generated; door openings stay open so sightlines through doorways still work.
func build_occluders() -> void:
	var L: Dictionary = m.data.layout
	var put := func(lvl: String, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float):
		if x1 - x0 < 0.05 or y1 - y0 < 0.05 or z1 - z0 < 0.05:
			return
		var o := OccluderInstance3D.new()
		var b := BoxOccluder3D.new()
		b.size = Vector3(x1 - x0, z1 - z0, y1 - y0)
		o.occluder = b
		o.position = Wrenfield.E((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5)
		(m.levels.get(lvl, m) as Node3D).add_child(o)
	for w in L.walls:
		var r = m._room(w.room)
		if r.kind == "outdoor":
			continue
		var lvl := _level_key(m._floor_z(r))
		var ops: Array = w.openings.duplicate()
		ops.sort_custom(func(a, b): return a.s[0] < b.s[0])
		var cur: float = w.s[0]
		var t: float = float(w.t) * 0.5 * 0.7
		var piece := func(a: float, b: float, z0: float, z1: float):
			if w.axis == "y":
				put.call(lvl, a, b, float(w.at) - t, float(w.at) + t, z0, z1)
			else:
				put.call(lvl, float(w.at) - t, float(w.at) + t, a, b, z0, z1)
		for o in ops:
			piece.call(cur, float(o.s[0]), float(w.z0), float(w.z1))
			var top: float = float(o.base[1]) + float(o.h)
			piece.call(float(o.s[0]), float(o.s[1]), top + 0.02, float(w.z1))
			cur = float(o.s[1])
		piece.call(cur, float(w.s[1]), float(w.z0), float(w.z1))
	var voids: Array = L.slabs.filter(func(q): return q.kind == "void")
	for q in L.slabs:
		if q.kind == "void" or q.get("outdoor", false):
			continue
		var rects: Array = [[q.x[0], q.x[1], q.y[0], q.y[1]]]
		for v in voids:
			if absf(float(v.z) - float(q.z)) < 0.3:
				rects = Wrenfield._subtract(rects, [v.x[0], v.x[1], v.y[0], v.y[1]])
		for c in rects:
			var under := float(q.z) - float(q.t)
			put.call(_level_key(float(q.z)), c[0], c[1], c[2], c[3], under + 0.02, float(q.z) - 0.02)

# ---------------------------------------------------------------- windows
func _windows(w: Dictionary, r: Dictionary, is_y: bool, plane: float, sgn: float, lo: float, hi: float, ops: Array, z0: float, top: float, lvl: String) -> void:
	var spec: Array = WINDOWS.get(r.id, [0.65, 0.8, 1.15, 2.6] if r.level == "A" else ([0.8, 1.25, 1.1, 2.4] if r.kind != "room" or r.id.begins_with("G") else [1.05, 2.0, 0.8, 2.6]))
	var ww: float = spec[0]; var wh: float = spec[1]; var sill: float = spec[2]; var gap: float = spec[3]
	if ww <= 0.0:
		return
	var run := hi - lo
	var n := int(floor(run / gap))
	if n < 1:
		if run < ww + 0.5:
			return
		n = 1
	for i in n:
		var c := lo + run * (i + 0.5) / n
		var clash := false
		for o in ops:
			if c + ww * 0.5 + 0.25 > float(o.s[0]) and c - ww * 0.5 - 0.25 < float(o.s[1]):
				clash = true
		if clash:
			continue
		var z1: float = minf(z0 + sill + wh, top - 0.35)
		_one_window(w, r, is_y, plane, sgn, c, ww, z0 + sill, z1, lvl)

func _one_window(w: Dictionary, r: Dictionary, is_y: bool, plane: float, sgn: float, c: float, ww: float, z0: float, z1: float, lvl: String) -> void:
	var E := Wrenfield.E
	var a := c - ww * 0.5; var b := c + ww * 0.5
	# the frame stands into the room, the glass stays at the wall: reads as a deep reveal from any angle
	const FRAME := 0.09
	const DEEP := 0.14
	_strip(lvl, "trim", is_y, plane, sgn, a - FRAME, a, z0 - 0.06, z1 + FRAME, DEEP)
	_strip(lvl, "trim", is_y, plane, sgn, b, b + FRAME, z0 - 0.06, z1 + FRAME, DEEP)
	_strip(lvl, "trim", is_y, plane, sgn, a - FRAME, b + FRAME, z1, z1 + FRAME, DEEP)
	_strip(lvl, "trim", is_y, plane, sgn, a - FRAME - 0.04, b + FRAME + 0.04, z0 - 0.09, z0, DEEP + 0.07)
	# glazing bars
	_strip(lvl, "trim", is_y, plane, sgn, c - 0.025, c + 0.025, z0, z1, 0.05)
	var rows := maxi(2, roundi((z1 - z0) / 0.7))
	for i in range(1, rows):
		var z := z0 + (z1 - z0) * i / rows
		_strip(lvl, "trim", is_y, plane, sgn, a, b, z - 0.018, z + 0.018, 0.05)
	var n := Vector3(0, 0, -sgn) if is_y else Vector3(sgn, 0, 0)
	var at_plane := plane + sgn * 0.004
	var pts: Array = [E.call(a, at_plane, z0), E.call(b, at_plane, z0), E.call(b, at_plane, z1), E.call(a, at_plane, z1)] if is_y else [E.call(at_plane, a, z0), E.call(at_plane, b, z0), E.call(at_plane, b, z1), E.call(at_plane, a, z1)]
	_add_glass(lvl, pts, n)
	var mid: Vector3 = (pts[0] + pts[2]) * 0.5
	windows.append({"room": r.id, "pos": mid, "into": n, "w": ww, "h": z1 - z0, "top": z1})
	if DRAPES.has(r.id):
		var room_floor: float = m._floor_z(r)
		var cloth: String = DRAPES[r.id]
		_drape(lvl, cloth, is_y, plane, sgn, a - 0.42, a + 0.1, room_floor + 0.04, z1 + 0.1, 0.6)
		_drape(lvl, cloth, is_y, plane, sgn, b - 0.1, b + 0.42, room_floor + 0.04, z1 + 0.1, 2.4)
		_strip(lvl, "brass", is_y, plane + sgn * 0.115, sgn, a - 0.5, b + 0.5, z1 + 0.09, z1 + 0.125, 0.03)
	# from outside: a dark pane in a stone surround on the wall's outer face
	var out: float = _outer_face(float(w.at) - sgn * (float(w.t) * 0.5 + 0.03), -sgn, is_y, c, z0)
	var key := "stone_ext"
	var o0 := minf(out, out - sgn * 0.08); var o1 := maxf(out, out - sgn * 0.08)
	if is_y:
		box(lvl, key, a - 0.14, b + 0.14, o0, o1, z1, z1 + 0.18)
		box(lvl, key, a - 0.16, b + 0.16, o0, o1, z0 - 0.14, z0)
		box(lvl, key, a - 0.14, a, o0, o1, z0, z1)
		box(lvl, key, b, b + 0.14, o0, o1, z0, z1)
		box(lvl, "trim", c - 0.025, c + 0.025, o0, o1 - 0.02 if sgn < 0.0 else o1, z0, z1)
	else:
		box(lvl, key, o0, o1, a - 0.14, b + 0.14, z1, z1 + 0.18)
		box(lvl, key, o0, o1, a - 0.16, b + 0.16, z0 - 0.14, z0)
		box(lvl, key, o0, o1, a - 0.14, a, z0, z1)
		box(lvl, key, o0, o1, b, b + 0.14, z0, z1)
	var op: Array = [E.call(a, out, z0), E.call(b, out, z0), E.call(b, out, z1), E.call(a, out, z1)] if is_y else [E.call(out, a, z0), E.call(out, b, z0), E.call(out, b, z1), E.call(out, a, z1)]
	_add_pane(lvl, op, -n)

## A curtain hanging in folds. Real geometry: a sine ribbon a little way off the wall, with normals that follow the folds.
func _drape(lvl: String, key: String, is_y: bool, plane: float, sgn: float, s0: float, s1: float, z0: float, z1: float, phase: float) -> void:
	const SEG := 18
	const FOLDS := 3.5
	const DEPTH := 0.035
	var E := Wrenfield.E
	var st := _tool(lvl, key)
	var size := uv_size(key)
	var wall := Vector3(0, 0, -sgn) if is_y else Vector3(sgn, 0, 0)
	var along := Vector3(1, 0, 0) if is_y else Vector3(0, 0, -1)
	var off := func(t: float) -> float:
		return 0.1 + DEPTH * sin(t * TAU * FOLDS + phase) * (0.5 + 0.5 * sin(t * PI))
	var nrm := func(t: float) -> Vector3:
		var slope: float = (float(off.call(t + 0.01)) - float(off.call(t - 0.01))) / (0.02 * (s1 - s0))
		return (wall - along * slope * 1.4).normalized()
	var pos := func(t: float, z: float) -> Vector3:
		var s := lerpf(s0, s1, t)
		var o: float = plane + sgn * float(off.call(t))
		return E.call(s, o, z) if is_y else E.call(o, s, z)
	for i in SEG:
		var t0 := float(i) / SEG; var t1 := float(i + 1) / SEG
		var p: Array = [pos.call(t0, z0), pos.call(t1, z0), pos.call(t1, z1), pos.call(t0, z1)]
		var ns: Array = [nrm.call(t0), nrm.call(t1), nrm.call(t1), nrm.call(t0)]
		var us: Array = [Vector2(t0 * (s1 - s0), z0) / size, Vector2(t1 * (s1 - s0), z0) / size, Vector2(t1 * (s1 - s0), z1) / size, Vector2(t0 * (s1 - s0), z1) / size]
		var clockwise: bool = (p[1] - p[0]).cross(p[2] - p[0]).dot(wall) > 0.0
		for k in ([0, 2, 1, 0, 3, 2] if clockwise else [0, 1, 2, 0, 2, 3]):
			st.set_normal(ns[k]); st.set_uv(us[k]); st.add_vertex(p[k])

## The shell's face over a window, so the frame and pane sit proud of the facade rather than behind it.
func _outer_face(start: float, outward: float, is_y: bool, along: float, z: float) -> float:
	var best := start
	for b in BLOCKS:
		var lo: float = b[0] if is_y else b[2]
		var hi: float = b[1] if is_y else b[3]
		if along < lo or along > hi or z > b[4]:
			continue
		var face: float = ((b[2] - 0.03) if outward < 0.0 else (b[3] + 0.03)) if is_y else ((b[0] - 0.03) if outward < 0.0 else (b[1] + 0.03))
		if (face - best) * outward > -0.01 and absf(face - start) < 0.7:
			best = face + outward * 0.03
	return best

var _glass_mesh := {}    # level -> SurfaceTool
var _pane_mesh := {}

func _add_glass(lvl: String, p: Array, n: Vector3) -> void:
	if not _glass_mesh.has(lvl):
		var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); _glass_mesh[lvl] = st
	_emit(_glass_mesh[lvl], p, n)

func _add_pane(lvl: String, p: Array, n: Vector3) -> void:
	if not _pane_mesh.has(lvl):
		var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES); _pane_mesh[lvl] = st
	_emit(_pane_mesh[lvl], p, n)

func _emit(st: SurfaceTool, p: Array, n: Vector3) -> void:
	var uv := [Vector2(0, 1), Vector2(1, 1), Vector2(1, 0), Vector2(0, 0)]
	var clockwise: bool = (p[1] - p[0]).cross(p[2] - p[0]).dot(n) > 0.0
	for i in ([0, 2, 1, 0, 3, 2] if clockwise else [0, 1, 2, 0, 2, 3]):
		st.set_normal(n); st.set_uv(uv[i]); st.add_vertex(p[i])

## Night and rain beyond the glass: a dim cold pane from inside, with running water over it.
func commit_glass() -> void:
	var sky := ShaderMaterial.new()      # the art slice's night: sky and swaying trees, lit by the lightning
	sky.shader = load("res://shaders/storm_backdrop.gdshader")
	sky.set_shader_parameter("map", load(MatLib.TEX_DIR + "T0009.jpg"))
	var rain := ShaderMaterial.new()
	rain.shader = load("res://shaders/rain_glass.gdshader")
	var dark := StandardMaterial3D.new()
	dark.albedo_color = Color(0.03, 0.035, 0.045)
	dark.roughness = 0.3
	dark.metallic_specular = 0.5
	for lvl in _glass_mesh:
		var mi := MeshInstance3D.new(); mi.name = "window_glass_" + lvl
		mi.mesh = _glass_mesh[lvl].commit()
		mi.material_override = sky
		mi.material_overlay = rain
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_home(lvl, mi)
	for lvl in _pane_mesh:
		var mi := MeshInstance3D.new(); mi.name = "window_pane_" + lvl
		mi.mesh = _pane_mesh[lvl].commit()
		mi.material_override = dark
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_home(lvl, mi)
	_glass_mesh.clear(); _pane_mesh.clear()

# ---------------------------------------------------------------- outside
## True when a point is anywhere a wall of this block would be seen from inside, or buried in another block.
func _covered(x: float, y: float, z: float, skip: Array) -> bool:
	for r in m.data.ROOMS:
		if r.kind == "outdoor":
			continue
		var fz: float = m._floor_z(r)
		var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
		if x > r.x[0] - 0.3 and x < r.x[1] + 0.3 and y > r.y[0] - 0.3 and y < r.y[1] + 0.3 and z > fz - 0.2 and z < fz + h + 0.2:
			return true
	for b in BLOCKS:
		if b != skip and x > b[0] and x < b[1] and y > b[2] and y < b[3] and z < b[4]:
			return true
	return false

func build_outside() -> void:
	const LVL := OUTSIDE
	const STEP := 0.5
	var E := Wrenfield.E
	for b in BLOCKS:
		var key: String = b[7]
		var sides := [[0, b[2] - 0.03, b[0], b[1], Vector3.BACK], [0, b[3] + 0.03, b[0], b[1], Vector3.FORWARD], [1, b[0] - 0.03, b[2], b[3], Vector3.LEFT], [1, b[1] + 0.03, b[2], b[3], Vector3.RIGHT]]
		for s in sides:
			var is_y: bool = s[0] == 0
			var plane: float = s[1]
			var out := 0.45 if s[4] in [Vector3.FORWARD, Vector3.RIGHT] else -0.45
			var a: float = s[2]
			while a < s[3] - 0.01:
				var a1: float = minf(a + STEP, s[3])
				var z := 0.0
				while z < b[4] - 0.01:
					var z1: float = minf(z + STEP, b[4])
					var cx: float = (a + a1) * 0.5 if is_y else plane + out
					var cy: float = plane + out if is_y else (a + a1) * 0.5
					if not _covered(cx, cy, (z + z1) * 0.5, b):
						if is_y:
							quad(LVL, key, E.call(a, plane, z), E.call(a1, plane, z), E.call(a1, plane, z1), E.call(a, plane, z1), s[4])
						else:
							quad(LVL, key, E.call(plane, a, z), E.call(plane, a1, z), E.call(plane, a1, z1), E.call(plane, a, z1), s[4])
					z = z1
				a = a1
		_roof(b, LVL)
	for c in CHIMNEYS:
		box(LVL, "rubble_ext", c[0] - 0.42, c[0] + 0.42, c[1] - 0.42, c[1] + 0.42, c[2] - 3.5, c[2])
		box(LVL, "stone_ext", c[0] - 0.5, c[0] + 0.5, c[1] - 0.5, c[1] + 0.5, c[2], c[2] + 0.14)
	_glasshouses()
	# ground beyond the walls: the storm's mud, no collision (the edge barriers stop you first)
	quad(LVL, "mud", E.call(-70.0, -60.0, -0.03), E.call(70.0, -60.0, -0.03), E.call(70.0, 60.0, -0.03), E.call(-70.0, 60.0, -0.03), Vector3.UP, true)
	quad(LVL, "cobble", E.call(1.0, -5.0, 0.008), E.call(7.0, -5.0, 0.008), E.call(7.0, 0.0, 0.008), E.call(1.0, 0.0, 0.008), Vector3.UP, true)
	quad(LVL, "mud", E.call(-6.0, -35.0, 0.008), E.call(14.0, -35.0, 0.008), E.call(14.0, -5.0, 0.008), E.call(-6.0, -5.0, 0.008), Vector3.UP, true)

func _roof(b: Array, lvl: String) -> void:
	var E := Wrenfield.E
	var x0: float = b[0] - 0.35; var x1: float = b[1] + 0.35; var y0: float = b[2] - 0.35; var y1: float = b[3] + 0.35
	var e: float = b[4]; var r: float = b[5]
	var key := "slate"
	match b[6]:
		"x":
			var my: float = (b[2] + b[3]) * 0.5
			var ns := Vector3(0, y1 - my, -(r - e)).normalized()   # engine z = -Y: the south slope leans towards +z
			ns = Vector3(0, (my - y0), (r - e)).normalized()
			var nn := Vector3(0, (y1 - my), -(r - e)).normalized()
			for i in ceili((x1 - x0) / 0.5):      # in strips, so slopes that pass through a taller room's walls can be left out
				var a := x0 + i * 0.5; var c := minf(a + 0.5, x1)
				if not _covered((a + c) * 0.5, (y0 + my) * 0.5, (e + r) * 0.5, b):
					quad(lvl, key, E.call(a, y0, e), E.call(c, y0, e), E.call(c, my, r), E.call(a, my, r), ns)
				if not _covered((a + c) * 0.5, (y1 + my) * 0.5, (e + r) * 0.5, b):
					quad(lvl, key, E.call(c, y1, e), E.call(a, y1, e), E.call(a, my, r), E.call(c, my, r), nn)
			if not _covered(b[0], my, e + (r - e) * 0.4, b):
				_gable(lvl, b[7], E.call(b[0], b[2], e), E.call(b[0], b[3], e), E.call(b[0], my, r), Vector3.LEFT)
			if not _covered(b[1], my, e + (r - e) * 0.4, b):
				_gable(lvl, b[7], E.call(b[1], b[3], e), E.call(b[1], b[2], e), E.call(b[1], my, r), Vector3.RIGHT)
		"y":
			var mx: float = (b[0] + b[1]) * 0.5
			var nw := Vector3(-(r - e), (mx - x0), 0).normalized()
			var ne := Vector3((r - e), (x1 - mx), 0).normalized()
			for i in ceili((y1 - y0) / 0.5):
				var a := y0 + i * 0.5; var c := minf(a + 0.5, y1)
				if not _covered((x0 + mx) * 0.5, (a + c) * 0.5, (e + r) * 0.5, b):
					quad(lvl, key, E.call(x0, c, e), E.call(x0, a, e), E.call(mx, a, r), E.call(mx, c, r), nw)
				if not _covered((x1 + mx) * 0.5, (a + c) * 0.5, (e + r) * 0.5, b):
					quad(lvl, key, E.call(x1, a, e), E.call(x1, c, e), E.call(mx, c, r), E.call(mx, a, r), ne)
			if not _covered(mx, b[2], e + (r - e) * 0.4, b):
				_gable(lvl, b[7], E.call(b[0], b[2], e), E.call(b[1], b[2], e), E.call(mx, b[2], r), Vector3.BACK)
			if not _covered(mx, b[3], e + (r - e) * 0.4, b):
				_gable(lvl, b[7], E.call(b[1], b[3], e), E.call(b[0], b[3], e), E.call(mx, b[3], r), Vector3.FORWARD)
		"p":
			var t: Vector3 = E.call((b[0] + b[1]) * 0.5, (b[2] + b[3]) * 0.5, r)
			var c: Array = [E.call(x0, y0, e), E.call(x1, y0, e), E.call(x1, y1, e), E.call(x0, y1, e)]
			for i in 4:
				var p: Vector3 = c[i]; var q: Vector3 = c[(i + 1) % 4]
				var n := (q - p).cross(t - p).normalized()
				if n.y < 0.0:
					n = -n
				quad(lvl, key, p, q, t, t, n)

func _gable(lvl: String, key: String, a: Vector3, b: Vector3, top: Vector3, n: Vector3) -> void:
	quad(lvl, key, a, b, top, top, n)

## The later iron-and-glass additions: bars you can see, glass you can see through, cold light.
func _glasshouses() -> void:
	const LVL := "G"
	var E := Wrenfield.E
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for b in GLASS_BLOCKS:
		var x0: float = b[0]; var x1: float = b[1]; var y0: float = b[2]; var y1: float = b[3]
		var e: float = b[4]; var r: float = b[5]
		for i in range(0, int((x1 - x0) / 1.0) + 1):
			var x := x0 + i * 1.0
			box(LVL, "rust", x - 0.025, x + 0.025, y0 - 0.02, y0 + 0.02, 0.5, e)
			box(LVL, "rust", x - 0.025, x + 0.025, y1 - 0.02, y1 + 0.02, 0.5, e)
		for i in range(0, int((y1 - y0) / 1.0) + 1):
			var y := y0 + i * 1.0
			box(LVL, "rust", x0 - 0.02, x0 + 0.02, y - 0.025, y + 0.025, 0.5, e)
			box(LVL, "rust", x1 - 0.02, x1 + 0.02, y - 0.025, y + 0.025, 0.5, e)
		box(LVL, "rust", x0, x1, y0 - 0.03, y0 + 0.03, e - 0.05, e + 0.05)
		box(LVL, "rust", x0, x1, y1 - 0.03, y1 + 0.03, e - 0.05, e + 0.05)
		box(LVL, "rust", x0 - 0.03, x0 + 0.03, y0, y1, e - 0.05, e + 0.05)
		box(LVL, "rust", x1 - 0.03, x1 + 0.03, y0, y1, e - 0.05, e + 0.05)
		box(LVL, "brick", x0 - 0.12, x1 + 0.12, y0 - 0.12, y0 + 0.12, 0.0, 0.5)
		box(LVL, "brick", x0 - 0.12, x1 + 0.12, y1 - 0.12, y1 + 0.12, 0.0, 0.5)
		box(LVL, "brick", x0 - 0.12, x0 + 0.12, y0, y1, 0.0, 0.5)
		box(LVL, "brick", x1 - 0.12, x1 + 0.12, y0, y1, 0.0, 0.5)
		var along_y: bool = b[6] == "y"
		if along_y:
			var mx := (x0 + x1) * 0.5
			for i in range(0, int((y1 - y0) / 1.0) + 1):
				var y := y0 + i * 1.0
				_rafter(LVL, E.call(x0, y, e), E.call(mx, y, r))
				_rafter(LVL, E.call(x1, y, e), E.call(mx, y, r))
			box(LVL, "rust", mx - 0.04, mx + 0.04, y0, y1, r - 0.04, r + 0.04)
			_emit(st, [E.call(x0, y0, e), E.call(x0, y1, e), E.call(mx, y1, r), E.call(mx, y0, r)], Vector3(-(r - e), mx - x0, 0).normalized())
			_emit(st, [E.call(x1, y1, e), E.call(x1, y0, e), E.call(mx, y0, r), E.call(mx, y1, r)], Vector3(r - e, x1 - mx, 0).normalized())
		else:
			var my := (y0 + y1) * 0.5
			for i in range(0, int((x1 - x0) / 1.0) + 1):
				var x := x0 + i * 1.0
				_rafter(LVL, E.call(x, y0, e), E.call(x, my, r))
				_rafter(LVL, E.call(x, y1, e), E.call(x, my, r))
			box(LVL, "rust", x0, x1, my - 0.04, my + 0.04, r - 0.04, r + 0.04)
			_emit(st, [E.call(x0, y0, e), E.call(x1, y0, e), E.call(x1, my, r), E.call(x0, my, r)], Vector3(0, my - y0, r - e).normalized())
			_emit(st, [E.call(x1, y1, e), E.call(x0, y1, e), E.call(x0, my, r), E.call(x1, my, r)], Vector3(0, y1 - my, -(r - e)).normalized())
	var mi := MeshInstance3D.new(); mi.name = "glasshouse_roof"
	mi.mesh = st.commit()
	mi.material_override = _dirty_glass()
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	(m.levels["G"] as Node3D).add_child(mi)

func _rafter(lvl: String, a: Vector3, b: Vector3) -> void:
	var st := _tool(lvl, "rust")
	var up := Vector3.UP * 0.03
	var side := (b - a).cross(Vector3.UP).normalized() * 0.022
	if side.length() < 0.001:
		return
	var n := Vector3.UP
	var s := uv_size("rust")
	for tri in [[a - side + up, b - side + up, b + side + up], [a - side + up, b + side + up, a + side + up]]:
		for i in [0, 2, 1]:
			st.set_normal(n); st.set_uv(Vector2(tri[i].x, tri[i].z) / s); st.add_vertex(tri[i])

static func _dirty_glass() -> StandardMaterial3D:
	var g := StandardMaterial3D.new()
	g.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	g.albedo_color = Color(0.2, 0.26, 0.28, 0.32)
	g.roughness = 0.35
	g.metallic_specular = 0.45
	g.cull_mode = BaseMaterial3D.CULL_DISABLED
	return g
