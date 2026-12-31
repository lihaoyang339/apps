extends RefCounted
## Looks for the holes a player can actually fall into (headless). Every 0.25 m of every level: is there a floor, and
## can a real capsule walk off an edge into a drop deeper than a stair step? Only reports edges reachable on foot:
## it floods out from the door and route points the walk test uses, with doors open and locks off.
## Writes <out>/godot-map.md, listing each hole by room and position.

const CELL := 0.25
const DROP := 0.7     # more than this below the edge counts as falling, not stepping down

var space: PhysicsDirectSpaceState3D
var cap: CapsuleShape3D

func run(main: Node, args: Dictionary) -> void:
	var tree := main.get_tree()
	var report := []
	await main.start_level("wrenfield")
	var w: Wrenfield = main.world
	w.set_unlocked(true)
	await tree.physics_frame
	await tree.physics_frame
	space = w.get_world_3d().direct_space_state
	cap = CapsuleShape3D.new(); cap.radius = 0.3; cap.height = 1.72
	var seeds := []
	for leg in w.data.paths:
		for q in leg.path:
			seeds.append(Wrenfield.E(q[0], q[1], q[2]))
	print("[map] %d edge guards built" % w.guard_count)
	var holes := await _walk_off(main, _flood(w, seeds, 200000))
	report.append_array(_describe(w, holes, "wrenfield"))
	await main.start_level("artslice")
	var a: ArtSlice = main.world
	a.ensure_all_loaded()
	for d in a.doors:
		d.locked_lines = []
		d.open = 0.75; d.target = 0.75; d._apply()
	for k in 30:
		await tree.physics_frame
	space = a.get_world_3d().direct_space_state
	var seeds2 := []
	for id in a.rooms:
		seeds2.append(a.rooms[id].get("spawn", a.rooms[id].aabb.get_center()))
	report.append_array(_describe(a, await _walk_off(main, _flood(a, seeds2, 120000)), "artslice"))
	var md := ["# Map scan", "", "%d open edges." % report.size(), ""] + report
	var out: String = args.get("out", "user://")
	DirAccess.make_dir_recursive_absolute(out)
	var f := FileAccess.open(out.path_join("godot-map.md"), FileAccess.WRITE)
	f.store_string("\n".join(md))
	f.close()
	for l in report:
		print("[map] ", l)
	print("[map] %d open edges" % report.size())

## Geometry only says a fall looks possible. The real controller walks at it, and only a real fall is reported.
func _walk_off(main: Node, suspects: Array) -> Array:
	var p: Player = main.player
	var tree: SceneTree = main.get_tree()
	var tried := {}
	var fell := []
	for h in suspects:
		var c: Vector3 = h[3]
		var key := Vector3i(roundi(c.x), roundi(c.y), roundi(c.z))
		if tried.has(key):
			continue
		tried[key] = true
		var dir: Vector3 = (h[4] as Vector3).normalized()
		p.place(Transform3D(Basis.IDENTITY, c + Vector3(0, 0.05, 0)))
		await tree.physics_frame
		await tree.physics_frame
		var t := 0.0
		p.autopilot = func(_d):
			var cy: float = p.cam_yaw
			var right := Vector3(cos(cy), 0, -sin(cy))
			var fwd := Vector3(-sin(cy), 0, -cos(cy))
			return {"move": Vector2(dir.dot(right), dir.dot(fwd))}
		while t < 0.9:
			await tree.physics_frame
			t += 1.0 / 60.0
			if p.global_position.y < c.y - DROP:
				break
		p.autopilot = Callable()
		if p.global_position.y < c.y - DROP:
			fell.append(h)
	print("[map] %d suspects, %d spots tried, %d real falls" % [suspects.size(), tried.size(), fell.size()])
	return fell

func _floor(p: Vector3, up := 0.6, down := 0.9) -> Variant:
	var q := PhysicsRayQueryParameters3D.create(p + Vector3(0, up, 0), p - Vector3(0, down, 0), World.L_WORLD | ArtSlice.L_PROP)
	q.hit_from_inside = false
	var h := space.intersect_ray(q)
	return null if h.is_empty() or h.normal.y < 0.6 else h.position.y

func _fits(p: Vector3) -> bool:
	var sq := PhysicsShapeQueryParameters3D.new()
	sq.shape = cap
	sq.transform = Transform3D(Basis.IDENTITY, p + Vector3(0, 0.05 + cap.height * 0.5, 0))
	sq.collision_mask = World.L_WORLD | ArtSlice.L_PROP
	return space.intersect_shape(sq, 1).is_empty()

## Breadth-first over where a capsule can stand. A neighbour that is clear of walls but has no floor under it is a hole.
func _flood(w: World, seeds: Array, limit: int) -> Array:
	var seen := {}
	var open: Array = []
	var holes: Array = []
	for s in seeds:
		var y = _floor(s)
		if y != null:
			open.append(Vector3(snappedf(s.x, CELL), y, snappedf(s.z, CELL)))
	var n := 0
	while not open.is_empty() and n < limit:
		var c: Vector3 = open.pop_back()
		var key := Vector3i(roundi(c.x / CELL), roundi(c.y / 0.2), roundi(c.z / CELL))
		if seen.has(key):
			continue
		seen[key] = true
		n += 1
		for d in [Vector3(CELL, 0, 0), Vector3(-CELL, 0, 0), Vector3(0, 0, CELL), Vector3(0, 0, -CELL)]:
			var t: Vector3 = c + d
			var y = _floor(t, 0.5, DROP)
			if y != null:
				var g := Vector3(t.x, y, t.z)
				if _fits(g):
					open.append(g)
				continue
			# nothing to stand on: is the way clear for the body to go over the edge? (far enough for its centre to pass)
			var edge: Vector3 = c + d * 1.4
			if _fits(Vector3(edge.x, c.y + 0.02, edge.z)):
				var depth = _floor(edge, 0.0, 60.0)
				if depth == null or depth < c.y - DROP:    # floor just out of the ray's start is a seam, not a hole
					holes.append([edge, c.y, depth, c, d])
	print("[map] %s: %d standable cells, %d edge cells" % [w.world_name, n, holes.size()])
	return holes

## Neighbouring cells merged into one hole, located by room.
func _describe(w: World, holes: Array, label: String) -> Array:
	var groups := []
	for h in holes:
		var placed := false
		for g in groups:
			if g.lo.distance_to(h[0]) < 1.5 or g.hi.distance_to(h[0]) < 1.5:
				g.lo = Vector3(minf(g.lo.x, h[0].x), minf(g.lo.y, h[0].y), minf(g.lo.z, h[0].z))
				g.hi = Vector3(maxf(g.hi.x, h[0].x), maxf(g.hi.y, h[0].y), maxf(g.hi.z, h[0].z))
				g.n += 1
				if h[2] != null: g.below = h[2]
				placed = true
				break
		if not placed:
			groups.append({"lo": h[0], "hi": h[0], "n": 1, "y": h[1], "below": h[2]})
	var out := []
	for g in groups:
		var room := w.room_at((g.lo + g.hi) * 0.5 + Vector3(0, 0.4, 0))
		out.append("%s room '%s' floor y %.2f, x %.1f..%.1f z %.1f..%.1f, %d cells, next floor below: %s" % [label, room, g.y, g.lo.x, g.hi.x, g.lo.z, g.hi.z, g.n, str(g.below) if g.below != null else "NONE (abyss)"])
	return out
