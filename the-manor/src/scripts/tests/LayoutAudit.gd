extends RefCounted
## Every piece of furniture and dressing in the manor, checked for the faults that make a room read as assets dropped in:
## through a wall, overlapping another piece, floating above or sunk into whatever holds it, hung across a door or window,
## standing in a door's swing. --test=layout --out=DIR [--room=G06]  Writes <out>/layout-audit.md.

var m: Manor
var items: Array = []
var faults: Array = []
var _under: Array = []

func run(main: Node, args: Dictionary) -> void:
	main.args["soak"] = "1"
	await main.start_level("manor")
	m = main.world
	main.listener.set_dormant(true)
	for i in 3:
		await main.get_tree().physics_frame
	for e in m.dress.placed:
		var n: Node3D = e.get("node")
		if n == null or not is_instance_valid(n) or not n.is_inside_tree():
			continue
		_add(e.room, "%s (%s)" % [e.model, e.get("src", "?")], n, e.yaw, e.size, false)
	for id in m._props:
		var h = m._props[id]
		if not is_instance_valid(h) or not (h is MeshInstance3D) or h.mesh != null or h.get_child_count() == 0:
			continue
		var a := _aabb(h)
		if a.size.length() < 0.05:
			continue
		var room: String = m.room_at(a.get_center() + Vector3(0, 0.05 - a.size.y * 0.5, 0))
		_add(room, id, h, 0.0, a.size, true)
	_under = m.dress.furniture(m._props.values().filter(func(h): return h is Node3D and is_instance_valid(h) and (h as MeshInstance3D).mesh == null))
	var only: String = args.get("room", "")
	for it in items:
		if only != "" and it.room != only:
			continue
		_check_walls(it)
		_check_support(it)
		_check_openings(it)
	for i in items.size():
		for j in range(i + 1, items.size()):
			var a: Dictionary = items[i]; var b: Dictionary = items[j]
			if a.room != b.room or (only != "" and a.room != only):
				continue
			_check_pair(a, b)
	faults.sort_custom(func(x, y): return x[0] < y[0])
	var lines := ["# Layout audit", "", "%d pieces checked, %d faults." % [items.size(), faults.size()], "", "| Room | Kind | Piece | Detail |", "|---|---|---|---|"]
	lines += ["", "## Taken out by tidy", "", "| Room | Piece | Why |", "|---|---|---|"]
	for r in m.dress.removed:
		lines.append("| %s | %s | %s |" % r)
	var counts := {}
	for f in faults:
		lines.append("| %s | %s | %s | %s |" % f)
		counts[f[1]] = counts.get(f[1], 0) + 1
	var out: String = args.get("out", "user://")
	DirAccess.make_dir_recursive_absolute(out)
	var fh := FileAccess.open(out.path_join("layout-audit.md"), FileAccess.WRITE)
	fh.store_string("\n".join(lines))
	fh.close()
	print("[layout] %d pieces, %d faults %s" % [items.size(), faults.size(), counts])

func _aabb(n: Node3D) -> AABB:
	var out: Array = [null]
	ManorDress._bounds(n, n.get_parent().global_transform if n.get_parent() is Node3D else Transform3D.IDENTITY, out)
	return out[0] if out[0] != null else AABB(n.global_position, Vector3.ZERO)

func _add(room: String, name: String, n: Node3D, yaw: float, size: Vector3, story: bool) -> void:
	if room == "" or m._room(room) == null:
		return
	var a := _aabb(n)
	var floor_y: float = m.P(room, 0, 0, 0).y
	var c := a.get_center()
	# footprint as an oriented box: the table's yaw and size for dressing, the mesh bounds for story props
	var hx: float = size.x * 0.5; var hz: float = size.z * 0.5
	var rot := yaw
	if story:
		rot = 0.0; hx = a.size.x * 0.5; hz = a.size.z * 0.5
	items.append({"room": room, "name": name, "node": n, "aabb": a, "c": Vector2(c.x, c.z), "yaw": rot, "hx": hx, "hz": hz,
		"bottom": a.position.y, "top": a.end.y, "floor": floor_y, "story": story})

func _fault(room: String, kind: String, name: String, detail: String) -> void:
	faults.append([room, kind, name, detail])

func _corners(it: Dictionary) -> Array:
	var ax := Vector2(cos(it.yaw), -sin(it.yaw))
	var az := Vector2(sin(it.yaw), cos(it.yaw))
	var out := []
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			out.append(it.c + ax * it.hx * sx + az * it.hz * sz)
	return out

## Spec rectangle of the room in engine x/z: x is X, z is -Y.
func _rect(room: String) -> Rect2:
	var r = m._room(room)
	return Rect2(Vector2(r.x[0], -r.y[1]), Vector2(r.x[1] - r.x[0], r.y[1] - r.y[0]))

func _check_walls(it: Dictionary) -> void:
	if it.hx * it.hz < 0.0004:
		return
	var rect := _rect(it.room)
	var worst := 0.0
	for p in _corners(it):
		worst = maxf(worst, maxf(maxf(rect.position.x - p.x, p.x - rect.end.x), maxf(rect.position.y - p.y, p.y - rect.end.y)))
	if worst > 0.06:
		_fault(it.room, "through wall", it.name, "%.0f cm" % (worst * 100.0))

func _wall_gap(it: Dictionary) -> float:
	var rect := _rect(it.room)
	var g := INF
	for p in _corners(it):
		g = minf(g, minf(minf(p.x - rect.position.x, rect.end.x - p.x), minf(p.y - rect.position.y, rect.end.y - p.y)))
	return g

func _covers(o: Dictionary, p: Vector2, margin := 0.02) -> bool:
	var d: Vector2 = p - (o.c as Vector2)
	var ax := Vector2(cos(o.yaw), -sin(o.yaw))
	var az := Vector2(sin(o.yaw), cos(o.yaw))
	return absf(d.dot(ax)) <= o.hx + margin and absf(d.dot(az)) <= o.hz + margin

## Off the floor it must stand on something: the top of a piece under its middle, a ledge the physics can find, or a wall.
func _check_support(it: Dictionary) -> void:
	var lift: float = it.bottom - it.floor
	if lift < -0.04:
		_fault(it.room, "sunk into floor", it.name, "%.0f cm" % (-lift * 100.0))
		return
	if lift <= 0.04:
		return
	# what is really under its middle: the highest upward face of the furniture there, as the settle pass sees it
	var below := m.dress._surface_under(Vector3(it.c.x, it.bottom, it.c.y), 0.03, it.node, _under)
	var above := m.dress._surface_under(Vector3(it.c.x, it.bottom + 0.2, it.c.y), 0.17, it.node, _under)
	var best: float = below
	if above > it.bottom + 0.03 and it.top - it.bottom < 0.8:
		_fault(it.room, "sunk into", it.name, "%.0f cm below the surface it stands in" % ((above - it.bottom) * 100.0))
		return
	if best > -INF:
		return
	var space := m.get_world_3d().direct_space_state
	var from := Vector3(it.c.x, it.bottom + 0.01, it.c.y)
	var q := PhysicsRayQueryParameters3D.create(from, from - Vector3(0, 3.0, 0), World.L_WORLD | ArtSlice.L_PROP)
	var h := space.intersect_ray(q)
	if not h.is_empty():
		best = maxf(best, h.position.y)
	best = maxf(best, it.floor)
	var gap: float = it.bottom - best
	if gap > 0.03 and not _hung(it):
		_fault(it.room, "floating", it.name, "%.0f cm above what is under it" % (gap * 100.0))

## Hanging from the ceiling, or fixed to a wall within a hand's breadth of its back.
func _hung(it: Dictionary) -> bool:
	var r = m._room(it.room)
	if it.top > m.art.ceiling_top(r) - 0.25:
		return true
	var space := m.get_world_3d().direct_space_state
	var c := Vector3(it.c.x, (it.bottom + it.top) * 0.5, it.c.y)
	var reach: float = maxf(it.hx, it.hz) + 0.15
	for d in [Vector3.RIGHT, Vector3.LEFT, Vector3.FORWARD, Vector3.BACK]:
		var q := PhysicsRayQueryParameters3D.create(c, c + d * reach, World.L_WORLD)
		if not space.intersect_ray(q).is_empty():
			return true
	return false

## Hung on a wall across a door or a window, or standing where a door leaf swings.
func _check_openings(it: Dictionary) -> void:
	var rect := _rect(it.room)
	var hung: bool = it.bottom - it.floor > 0.9 and _wall_gap(it) < 0.15
	for d in m.data.DOORS:
		if d.a != it.room and d.b != it.room:
			continue
		var on_x: bool = d.wall == "x"
		var at_e: float = float(d.at) if on_x else -float(d.at)
		# along the wall in engine terms: an x wall runs along engine z, which is minus spec y
		var lo: float = -float(d.span[1]) if on_x else float(d.span[0])
		var hi: float = -float(d.span[0]) if on_x else float(d.span[1])
		var ext := _extent(it, on_x)       # [lo, hi] along the wall, [lo, hi] across it
		var across: float = minf(absf(ext[2] - at_e), absf(ext[3] - at_e))
		var overlap: float = minf(ext[1], hi + 0.12) - maxf(ext[0], lo - 0.12)
		if hung and across < 0.25 and overlap > 0.02 and it.top > it.floor + 1.0:
			_fault(it.room, "over a door", it.name, "%s, %.0f cm into the opening" % [d.id, overlap * 100.0])
		elif not hung and it.top - it.bottom > 0.3 and it.bottom - it.floor < 0.1:
			var depth: float = (float(d.span[1]) - float(d.span[0])) * (0.5 if d.kind == "double" else 1.0)
			var near: float = minf(absf(ext[2] - at_e), absf(ext[3] - at_e))
			var inside: bool = (ext[2] < at_e and ext[3] > at_e) or near < depth + 0.1
			if inside and overlap > 0.08:
				_fault(it.room, "in a doorway", it.name, "%s, %.0f cm across, %.0f cm from the wall" % [d.id, overlap * 100.0, near * 100.0])
	if hung:
		for w in m.art.windows:
			if w.room != it.room:
				continue
			var wp: Vector3 = w.pos
			var into: Vector3 = w.into
			var on_x: bool = absf(into.x) > 0.5
			var ext := _extent(it, on_x)
			var along: float = wp.z if on_x else wp.x
			var plane: float = wp.x if on_x else wp.z
			var overlap: float = minf(ext[1], along + float(w.w) * 0.5 + 0.12) - maxf(ext[0], along - float(w.w) * 0.5 - 0.12)
			var across: float = minf(absf(ext[2] - plane), absf(ext[3] - plane))
			if across < 0.35 and overlap > 0.02 and it.bottom < float(w.top) and it.top > float(w.top) - float(w.h):
				_fault(it.room, "over a window", it.name, "%.0f cm across the glass" % (overlap * 100.0))

## [along_lo, along_hi, across_lo, across_hi] of the footprint, for a wall running along engine z (on_x) or engine x.
func _extent(it: Dictionary, on_x: bool) -> Array:
	var cs := _corners(it)
	var a0 := INF; var a1 := -INF; var c0 := INF; var c1 := -INF
	for p in cs:
		var along: float = p.y if on_x else p.x
		var across: float = p.x if on_x else p.y
		a0 = minf(a0, along); a1 = maxf(a1, along); c0 = minf(c0, across); c1 = maxf(c1, across)
	return [a0, a1, c0, c1]

## Two pieces in the same space: how far one would have to move to clear the other (separating axes on the footprints).
func _check_pair(a: Dictionary, b: Dictionary) -> void:
	if a.top <= b.bottom + 0.02 or b.top <= a.bottom + 0.02:
		return      # one sits on the other
	var small_a: bool = a.top - a.bottom < 0.3 and a.hx * a.hz < 0.03
	var small_b: bool = b.top - b.bottom < 0.3 and b.hx * b.hz < 0.03
	if small_a and small_b:
		return
	# a thing standing on the other one, inside its rim or under its crest: resting, not overlapping
	for pr in [[a, b], [b, a]]:
		var u: Dictionary = pr[0]; var o: Dictionary = pr[1]
		if u.bottom > o.bottom + 0.2 and u.top - u.bottom < 0.7 and u.bottom - u.floor > 0.05:
			return
	var pen := INF
	for o in [a, b]:
		for ax in [Vector2(cos(o.yaw), -sin(o.yaw)), Vector2(sin(o.yaw), cos(o.yaw))]:
			var pa := _project(a, ax); var pb := _project(b, ax)
			pen = minf(pen, minf(pa[1], pb[1]) - maxf(pa[0], pb[0]))
	var limit := 0.03 if (small_a or small_b) else 0.06
	if pen > limit:
		_fault(a.room, "overlap", "%s / %s" % [a.name, b.name], "%.0f cm" % (pen * 100.0))

func _project(it: Dictionary, ax: Vector2) -> Array:
	var lo := INF; var hi := -INF
	for p in _corners(it):
		var d: float = p.dot(ax)
		lo = minf(lo, d); hi = maxf(hi, d)
	return [lo, hi]
