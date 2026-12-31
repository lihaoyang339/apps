class_name ManorDoors
extends RefCounted
## The manor's doors as joinery, not slabs: a 48 mm leaf of stiles and rails with real recessed panels (raised fields,
## chamfered sticking round each opening), brass or iron furniture, butt or strap hinges on the hinge edge. Five specs by
## where the door is (docs/level/environment-pass.md): grand, fine (glazed), bedroom, service (ledged and braced), cellar (strapped).
## Built once per size and style and shared; the leaf's origin is its centre, the hinge edge at -side * w / 2.

const T := 0.024              # half the leaf thickness
const STYLE := {
	"D01": "grand", "D02": "grand", "D05": "grand", "D07": "grand",
	"D03": "fine", "D04": "fine", "D16": "fine", "D17": "fine", "D20": "fine", "D21": "fine",
}
# how each spec moves and sounds: seconds to swing open, open/close sound, pitch, volume, how far the latch is heard
const FEEL := {
	"grand":   {"speed": 0.55, "open": "door_creak.mp3", "open_pitch": 0.72, "close": "door_doorlock.mp3", "close_pitch": 0.72, "thud": true, "db": -2.0},
	"fine":    {"speed": 0.75, "open": "door_open_01.mp3", "open_pitch": 1.0, "close": "door_doorlock.mp3", "close_pitch": 0.95, "thud": false, "db": -5.0},
	"bedroom": {"speed": 0.8, "open": "door_open_01.mp3", "open_pitch": 1.08, "close": "door_doorlock.mp3", "close_pitch": 1.05, "thud": false, "db": -6.0},
	"service": {"speed": 0.9, "open": "door_creak.mp3", "open_pitch": 1.15, "close": "door_doorlock.mp3", "close_pitch": 1.25, "thud": false, "db": -5.0},
	"cellar":  {"speed": 0.45, "open": "door_creak.mp3", "open_pitch": 0.6, "close": "metal_slam_01.mp3", "close_pitch": 0.75, "thud": true, "db": -4.0},
}

var art: ManorArt
var _wood := {}               # key -> ArrayMesh
var _parts := {}              # hardware meshes, shared
var _brass: StandardMaterial3D
var _iron: Material
var _glass: StandardMaterial3D
var _keyhole: StandardMaterial3D

func _init(a: ManorArt) -> void:
	art = a
	_brass = StandardMaterial3D.new()
	_brass.albedo_color = Color(0.46, 0.35, 0.17)
	_brass.metallic = 0.45; _brass.roughness = 0.46; _brass.metallic_specular = 0.3
	_iron = art.material("rust")
	_glass = StandardMaterial3D.new()
	_glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_glass.albedo_color = Color(0.1, 0.12, 0.13, 0.38); _glass.roughness = 0.12; _glass.metallic_specular = 0.6
	_keyhole = StandardMaterial3D.new()
	_keyhole.albedo_color = Color(0.01, 0.01, 0.01); _keyhole.roughness = 1.0

## Which spec a doorway gets, from what it joins.
func style_of(d: Dictionary, a: Dictionary, b: Dictionary) -> String:
	if STYLE.has(d.id):
		return STYLE[d.id]
	if a.level in ["B", "N"] or b.level in ["B", "N"] or d.id == "D24":
		return "cellar"
	if d.kind in ["service", "exterior"]:
		return "service"
	return "bedroom" if a.level == "U" or b.level == "U" else "fine"

func wood_key(style: String) -> String:
	return {"grand": "mahogany", "fine": "door", "bedroom": "door", "service": "door_service", "cellar": "darkplanks"}[style]

## A whole leaf, hardware and all, under pivot. side: +1 hinge on the leaf's left (as built by Wrenfield), -1 on its right.
## swing: which face the leaf opens towards (+z or -z), so the hinge knuckles show on that face.
func dress_leaf(pivot: Node3D, side: float, lw: float, h: float, style: String, swing: float, layers: int) -> void:
	var w := lw - 0.02
	var key := "%s|%.2f|%.2f" % [style, w, h]
	if not _wood.has(key):
		_wood[key] = _build(style, w, h)
	var leaf := MeshInstance3D.new()
	leaf.mesh = _wood[key]
	leaf.material_override = art.material(wood_key(style))
	leaf.position = Vector3(side * lw * 0.5, 0, 0)
	leaf.layers = layers
	pivot.add_child(leaf)
	if style == "fine":
		var gl := MeshInstance3D.new()
		gl.mesh = _glazing(w, h)
		gl.material_override = _glass
		gl.position = leaf.position
		gl.layers = layers
		gl.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pivot.add_child(gl)
	var latch := side * (lw - 0.075)      # from the pivot (the hinge edge)
	var add := func(mesh: Mesh, mat: Material, at: Vector3, rot := Vector3.ZERO):
		var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.material_override = mat
		mi.position = at; mi.rotation_degrees = rot; mi.layers = layers
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pivot.add_child(mi)
	if style in ["service", "cellar"]:
		# iron thumb latch on the face, a ring handle on the cellar door, strap hinges running in from the hinge edge
		for f in [1.0, -1.0]:
			add.call(_part("latch_handle"), _iron, Vector3(latch, 1.0, f * (T + 0.016)))
			add.call(_part("latch_bar"), _iron, Vector3(latch - side * 0.12, 1.08, f * (T + 0.006)))
		for y in [0.28, h - 0.3]:
			add.call(_part("strap"), _iron, Vector3(side * 0.27, y, swing * (T + 0.004)))
		if style == "cellar":
			add.call(_part("ring"), _iron, Vector3(latch, 1.02, -swing * (T + 0.02)), Vector3(90, 0, 0))
	else:
		for f in [1.0, -1.0]:
			add.call(_part("rose"), _brass, Vector3(latch, 0.98, f * (T + 0.003)), Vector3(90, 0, 0))
			add.call(_part("knob_neck"), _brass, Vector3(latch, 0.98, f * (T + 0.022)), Vector3(90, 0, 0))
			add.call(_part("knob"), _brass, Vector3(latch, 0.98, f * (T + 0.045)))
			add.call(_part("escutcheon"), _brass, Vector3(latch, 0.86, f * (T + 0.002)))
			add.call(_part("keyhole"), _keyhole, Vector3(latch, 0.855, f * (T + 0.0045)))
			if style == "grand":
				add.call(_part("finger_plate"), _brass, Vector3(latch, 1.3, f * (T + 0.002)))
		for y in [0.22, h * 0.5 + 0.1, h - 0.22]:
			add.call(_part("knuckle"), _brass, Vector3(0.0, y, swing * T))

## Stiles, rails and muntins as solid timber; panels sunk between them. The layout per spec, from the bottom up:
## rows of [height share, columns, glazed].
func _build(style: String, w: float, h: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	if style in ["service", "cellar"]:
		_boarded(st, w, h, style == "cellar")
	else:
		var narrow := w < 0.7
		var stile := 0.11 if style == "grand" else 0.1
		var rails := [0.24, 0.2, 0.13]          # bottom, lock, top
		var rows: Array
		if style == "grand" and narrow:          # one leaf of a pair: three tall-to-short panels stacked
			rows = [[0.3, 1], [0.55, 1], [0.15, 1]]
		elif style == "grand":
			rows = [[0.3, 2], [0.55, 2], [0.15, 2]]
		else:
			rows = [[0.38, 1 if narrow else 2], [0.62, 1 if narrow else 2]]
		var x0 := -w * 0.5; var x1 := w * 0.5
		var mun := 0.09
		# frame: two stiles full height, rails between them
		_box(st, x0, x0 + stile, 0.0, h, -T, T, true)
		_box(st, x1 - stile, x1, 0.0, h, -T, T, true)
		var inner_h: float = h - rails[0] - rails[2] - rails[1] * (rows.size() - 1)
		var y := 0.0
		_box(st, x0 + stile, x1 - stile, 0.0, rails[0], -T, T, false)
		y = rails[0]
		for i in rows.size():
			var rh: float = inner_h * float(rows[i][0])
			var cols: int = rows[i][1]
			var cw: float = (w - stile * 2.0 - mun * (cols - 1)) / cols
			for c in cols:
				var px0: float = x0 + stile + c * (cw + mun)
				if c > 0:
					_box(st, px0 - mun, px0, y, y + rh, -T, T, true)
				var glazed := style == "fine" and i == rows.size() - 1
				_panel(st, px0, px0 + cw, y, y + rh, style == "grand", glazed)
			y += rh
			var rail: float = rails[2] if i == rows.size() - 1 else rails[1]
			_box(st, x0 + stile, x1 - stile, y, y + rail, -T, T, false)
			y += rail
	st.generate_tangents()
	return st.commit()

## One opening in the frame: chamfered sticking round its edge, a 15 mm-sunk panel with a raised field (or glass).
func _panel(st: SurfaceTool, x0: float, x1: float, y0: float, y1: float, bolection: bool, glazed: bool) -> void:
	const CH := 0.012         # chamfer of the sticking
	const P := 0.009          # half the panel's thickness
	for f in [1.0, -1.0]:
		var zf: float = f * T; var zc: float = f * (T - CH)
		# chamfers running down into the opening, then the opening's sides down to the panel face
		_quad(st, Vector3(x0, y0, zf), Vector3(x1, y0, zf), Vector3(x1 - CH, y0 + CH, zc), Vector3(x0 + CH, y0 + CH, zc), false, Vector3(0, 1, f))
		_quad(st, Vector3(x1, y1, zf), Vector3(x0, y1, zf), Vector3(x0 + CH, y1 - CH, zc), Vector3(x1 - CH, y1 - CH, zc), false, Vector3(0, -1, f))
		_quad(st, Vector3(x0, y1, zf), Vector3(x0, y0, zf), Vector3(x0 + CH, y0 + CH, zc), Vector3(x0 + CH, y1 - CH, zc), true, Vector3(1, 0, f))
		_quad(st, Vector3(x1, y0, zf), Vector3(x1, y1, zf), Vector3(x1 - CH, y1 - CH, zc), Vector3(x1 - CH, y0 + CH, zc), true, Vector3(-1, 0, f))
		var zp: float = f * P
		_quad(st, Vector3(x0 + CH, y0 + CH, zc), Vector3(x1 - CH, y0 + CH, zc), Vector3(x1 - CH, y0 + CH, zp), Vector3(x0 + CH, y0 + CH, zp), false, Vector3.UP)
		_quad(st, Vector3(x1 - CH, y1 - CH, zc), Vector3(x0 + CH, y1 - CH, zc), Vector3(x0 + CH, y1 - CH, zp), Vector3(x1 - CH, y1 - CH, zp), false, Vector3.DOWN)
		_quad(st, Vector3(x0 + CH, y1 - CH, zc), Vector3(x0 + CH, y0 + CH, zc), Vector3(x0 + CH, y0 + CH, zp), Vector3(x0 + CH, y1 - CH, zp), true, Vector3.RIGHT)
		_quad(st, Vector3(x1 - CH, y0 + CH, zc), Vector3(x1 - CH, y1 - CH, zc), Vector3(x1 - CH, y1 - CH, zp), Vector3(x1 - CH, y0 + CH, zp), true, Vector3.LEFT)
		if glazed:
			# glazing bars instead of a panel: a narrow bead round the glass and a cross of bars
			var ax0 := x0 + CH; var ax1 := x1 - CH; var ay0 := y0 + CH; var ay1 := y1 - CH
			_box(st, ax0, ax1, ay0, ay0 + 0.018, -P, P, false)
			_box(st, ax0, ax1, ay1 - 0.018, ay1, -P, P, false)
			_box(st, ax0, ax0 + 0.018, ay0, ay1, -P, P, true)
			_box(st, ax1 - 0.018, ax1, ay0, ay1, -P, P, true)
			_box(st, (ax0 + ax1) * 0.5 - 0.01, (ax0 + ax1) * 0.5 + 0.01, ay0, ay1, -P, P, true)
			continue
		# the panel: flat margin, then a field raised on four bevels
		var m := 0.045
		var fx0 := x0 + CH + m; var fx1 := x1 - CH - m; var fy0 := y0 + CH + m; var fy1 := y1 - CH - m
		var zr: float = f * (P + 0.007)
		_quad(st, Vector3(x0 + CH, y0 + CH, zp), Vector3(x1 - CH, y0 + CH, zp), Vector3(fx1, fy0, zr), Vector3(fx0, fy0, zr), false, Vector3(0, -1, f))
		_quad(st, Vector3(x1 - CH, y1 - CH, zp), Vector3(x0 + CH, y1 - CH, zp), Vector3(fx0, fy1, zr), Vector3(fx1, fy1, zr), false, Vector3(0, 1, f))
		_quad(st, Vector3(x0 + CH, y1 - CH, zp), Vector3(x0 + CH, y0 + CH, zp), Vector3(fx0, fy0, zr), Vector3(fx0, fy1, zr), true, Vector3(-1, 0, f))
		_quad(st, Vector3(x1 - CH, y0 + CH, zp), Vector3(x1 - CH, y1 - CH, zp), Vector3(fx1, fy1, zr), Vector3(fx1, fy0, zr), true, Vector3(1, 0, f))
		_quad(st, Vector3(fx0, fy0, zr), Vector3(fx1, fy0, zr), Vector3(fx1, fy1, zr), Vector3(fx0, fy1, zr), true, Vector3(0, 0, f))
		if bolection:
			# a raised moulding planted round the opening, standing proud of the frame
			var b := 0.022; var hgt := 0.012
			for e in [[x0 - b * 0.4, x1 + b * 0.4, y0 - b * 0.4, y0 + b * 0.6], [x0 - b * 0.4, x1 + b * 0.4, y1 - b * 0.6, y1 + b * 0.4]]:
				_box(st, e[0], e[1], e[2], e[3], minf(zf, zf + f * hgt), maxf(zf, zf + f * hgt), false)
			for e in [[x0 - b * 0.4, x0 + b * 0.6], [x1 - b * 0.6, x1 + b * 0.4]]:
				_box(st, e[0], e[1], y0 + b * 0.6, y1 - b * 0.6, minf(zf, zf + f * hgt), maxf(zf, zf + f * hgt), true)

## Ledged and braced: tongued boards with a V at every joint on the face, three ledges and two braces behind.
func _boarded(st: SurfaceTool, w: float, h: float, heavy: bool) -> void:
	var n := maxi(4, roundi(w / 0.13))
	var bw := w / n
	var front := T * 0.45
	for i in n:
		var bx0 := -w * 0.5 + i * bw + 0.0025; var bx1 := bx0 + bw - 0.005
		var sag := 0.004 * sin(float(i) * 2.3)      # old boards never sit quite level
		_box(st, bx0, bx1, 0.004 + sag, h - 0.004, -front, front, true)
	var back := -front
	for y in [0.18, h * 0.5 - 0.08, h - 0.33]:
		_box(st, -w * 0.5 + 0.04, w * 0.5 - 0.04, y, y + 0.15, back - 0.026, back, false)
	_brace(st, w, 0.33, h * 0.5 - 0.08, back)
	_brace(st, w, h * 0.5 + 0.07, h - 0.33, back)
	if heavy:
		for y in [0.4, h * 0.5, h - 0.45]:      # iron straps across the face, studded
			_box(st, -w * 0.5 + 0.02, w * 0.5 - 0.02, y, y + 0.055, front, front + 0.006, false)

func _brace(st: SurfaceTool, w: float, y0: float, y1: float, z: float) -> void:
	var a := Vector2(-w * 0.5 + 0.12, y0); var b := Vector2(w * 0.5 - 0.12, y1)
	var dir := (b - a).normalized(); var nrm := Vector2(-dir.y, dir.x) * 0.06
	var zb := z - 0.024
	_quad(st, Vector3(a.x - nrm.x, a.y - nrm.y, zb), Vector3(b.x - nrm.x, b.y - nrm.y, zb), Vector3(b.x + nrm.x, b.y + nrm.y, zb), Vector3(a.x + nrm.x, a.y + nrm.y, zb), false, Vector3.FORWARD)
	_quad(st, Vector3(a.x - nrm.x, a.y - nrm.y, z), Vector3(b.x - nrm.x, b.y - nrm.y, z), Vector3(b.x - nrm.x, b.y - nrm.y, zb), Vector3(a.x - nrm.x, a.y - nrm.y, zb), false, Vector3(-nrm.x, -nrm.y, 0))
	_quad(st, Vector3(b.x + nrm.x, b.y + nrm.y, z), Vector3(a.x + nrm.x, a.y + nrm.y, z), Vector3(a.x + nrm.x, a.y + nrm.y, zb), Vector3(b.x + nrm.x, b.y + nrm.y, zb), false, Vector3(nrm.x, nrm.y, 0))

## The glass in a fine door's upper openings (the bars are part of the leaf).
func _glazing(w: float, h: float) -> ArrayMesh:
	var key := "glass|%.2f|%.2f" % [w, h]
	if _parts.has(key):
		return _parts[key]
	var st := SurfaceTool.new(); st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var narrow := w < 0.7
	var stile := 0.1
	var rails := [0.24, 0.2, 0.13]
	var inner_h: float = h - rails[0] - rails[2] - rails[1]
	var y0: float = rails[0] + inner_h * 0.38 + rails[1]
	var y1: float = y0 + inner_h * 0.62
	var cols := 1 if narrow else 2
	var cw: float = (w - stile * 2.0 - 0.09 * (cols - 1)) / cols
	for c in cols:
		var x0: float = -w * 0.5 + stile + c * (cw + 0.09)
		_box(st, x0 + 0.012, x0 + cw - 0.012, y0 + 0.012, y1 - 0.012, -0.003, 0.003, true)
	_parts[key] = st.commit()
	return _parts[key]

func _part(name: String) -> Mesh:
	if _parts.has(name):
		return _parts[name]
	var m: Mesh
	match name:
		"knob":
			var s := SphereMesh.new(); s.radius = 0.028; s.height = 0.05; s.radial_segments = 16; s.rings = 8; m = s
		"knob_neck":
			var c := CylinderMesh.new(); c.top_radius = 0.009; c.bottom_radius = 0.012; c.height = 0.032; c.radial_segments = 10; c.rings = 1; m = c
		"rose":
			var c := CylinderMesh.new(); c.top_radius = 0.027; c.bottom_radius = 0.032; c.height = 0.006; c.radial_segments = 16; c.rings = 1; m = c
		"escutcheon":
			var b := BoxMesh.new(); b.size = Vector3(0.032, 0.07, 0.004); m = b
		"keyhole":
			var b := BoxMesh.new(); b.size = Vector3(0.008, 0.022, 0.002); m = b
		"finger_plate":
			var b := BoxMesh.new(); b.size = Vector3(0.075, 0.3, 0.003); m = b
		"knuckle":
			var c := CylinderMesh.new(); c.top_radius = 0.008; c.bottom_radius = 0.008; c.height = 0.1; c.radial_segments = 8; c.rings = 1; m = c
		"latch_handle":
			var b := BoxMesh.new(); b.size = Vector3(0.022, 0.16, 0.026); m = b
		"latch_bar":
			var b := BoxMesh.new(); b.size = Vector3(0.26, 0.016, 0.008); m = b
		"strap":
			var b := BoxMesh.new(); b.size = Vector3(0.52, 0.045, 0.006); m = b
		"ring":
			var t := TorusMesh.new(); t.inner_radius = 0.035; t.outer_radius = 0.047; t.rings = 12; t.ring_segments = 6; m = t
	_parts[name] = m
	return m

# ---------------------------------------------------------------- geometry
## A box with timber UVs: grain runs up the piece when vertical, across it otherwise (UVs in metres, like the house's own).
func _box(st: SurfaceTool, x0: float, x1: float, y0: float, y1: float, z0: float, z1: float, vertical: bool) -> void:
	var p := [Vector3(x0, y0, z0), Vector3(x1, y0, z0), Vector3(x1, y1, z0), Vector3(x0, y1, z0), Vector3(x0, y0, z1), Vector3(x1, y0, z1), Vector3(x1, y1, z1), Vector3(x0, y1, z1)]
	_quad(st, p[4], p[5], p[6], p[7], vertical, Vector3.BACK)
	_quad(st, p[1], p[0], p[3], p[2], vertical, Vector3.FORWARD)
	_quad(st, p[0], p[4], p[7], p[3], true, Vector3.LEFT)
	_quad(st, p[5], p[1], p[2], p[6], true, Vector3.RIGHT)
	_quad(st, p[3], p[7], p[6], p[2], false, Vector3.UP)
	_quad(st, p[0], p[1], p[5], p[4], false, Vector3.DOWN)

## a b c d round a face; hint points out of the solid. Godot's front faces are clockwise, so once the winding agrees
## with the hint (counter-clockwise from outside) the triangles go out reversed. UVs from the face's two long axes.
func _quad(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, vertical: bool, hint: Vector3) -> void:
	var n := (b - a).cross(c - a)
	if n.length() < 1e-9:
		n = (c - a).cross(d - a)
	if n.dot(hint) < 0.0:
		var t := b; b = d; d = t
		n = -n
	n = n.normalized()
	var axis := 2 if absf(n.z) > 0.6 else (0 if absf(n.x) > 0.6 else 1)
	for v in [a, c, b, a, d, c]:
		var uv: Vector2
		match axis:
			2: uv = Vector2(v.x, v.y) if vertical else Vector2(v.y, v.x)
			0: uv = Vector2(v.z, v.y)
			_: uv = Vector2(v.x, v.z)
		st.set_normal(n)
		st.set_uv(uv)
		st.add_vertex(v)
