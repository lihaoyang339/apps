extends RefCounted
## Furniture must never cost the player a route: with everything placed, a capsule can get from each door of a room to every
## other door of it, and reach the things the story needs. Also lists furniture poking through walls. --test=clear --out=DIR

const CELL := 0.2

var space: PhysicsDirectSpaceState3D
var cap: CapsuleShape3D

func run(main: Node, args: Dictionary) -> void:
	var tree := main.get_tree()
	main.args["soak"] = "1"
	await main.start_level("manor")
	var m: Manor = main.world
	main.listener.set_dormant(true)
	m.set_unlocked(true)
	await tree.physics_frame
	await tree.physics_frame
	space = m.get_world_3d().direct_space_state
	cap = CapsuleShape3D.new(); cap.radius = 0.28; cap.height = 1.7
	var fails := []
	var rooms_ok := 0
	for r in m.data.ROOMS:
		if r.kind == "outdoor":
			continue
		var pts := []
		for d in m.data.DOORS:
			if d.a != r.id and d.b != r.id:
				continue
			var at: float = d.at; var mid: float = (d.span[0] + d.span[1]) * 0.5
			var inward: float = 0.55 if ((r.x[0] + r.x[1]) * 0.5 if d.wall == "x" else (r.y[0] + r.y[1]) * 0.5) > at else -0.55
			var X: float = at + inward if d.wall == "x" else mid
			var Y: float = mid if d.wall == "x" else at + inward
			pts.append([d.id, X, Y])
		for it in m.interactables:
			var rid: String = m.room_at(it.pos as Vector3)
			if rid == r.id and it.has("id"):
				pts.append([it.id, (it.pos as Vector3).x, -(it.pos as Vector3).z, true])
		var z: float = m._floor_z(r)
		var seen := _flood(r, z, pts)
		var bad := []
		for p in pts:
			var reach: float = 1.15 if p.size() > 3 else 0.32     # things need only be within arm's reach
			if not _near(seen, p[1], p[2], reach):
				bad.append("%s(%s)" % [p[0], _blocker(p[1], p[2], z)])
		if args.get("map", "") == r.id:
			_dump(r, seen, z)
		if bad.is_empty():
			rooms_ok += 1
		else:
			fails.append("%s %s: cannot reach %s" % [r.id, r.get("zh", ""), bad])
	var poke := []
	for e in m.dress.placed:
		var r = m._room(e.room)
		var s: Vector3 = e.size
		if s.length() < 0.5 or e.get("wall", false):
			continue
		var c := Basis(Vector3.UP, e.yaw)
		var ext := Vector2(absf(c.x.x) * s.x + absf(c.z.x) * s.z, absf(c.x.z) * s.x + absf(c.z.z) * s.z) * 0.5
		var X: float = e.pos.x; var Y: float = -e.pos.z
		var o := maxf(maxf(r.x[0] - (X - ext.x), (X + ext.x) - r.x[1]), maxf(r.y[0] - (Y - ext.y), (Y + ext.y) - r.y[1]))
		if o > 0.1:
			poke.append("%s %s by %.2f m" % [e.room, e.model, o])
	# every model in the tables must load, used or not; a deleted file otherwise only shows as a warning and an empty wall
	var unloadable := m.dress.missing.duplicate()
	for k in ManorDress.CAL.keys() + ManorDress.PH:
		var cal: Array = m.dress._path(k)
		if not cal.is_empty() and not ResourceLoader.exists(cal[0]) and not unloadable.has(k):
			unloadable.append(k)
	var lines := ["# Furniture clearance", "", "%d rooms clear, %d blocked, %d pieces through a wall, %d models missing %s." % [rooms_ok, fails.size(), poke.size(), unloadable.size(), unloadable], ""] + fails + [""] + poke
	var out: String = args.get("out", "user://")
	DirAccess.make_dir_recursive_absolute(out)
	var f := FileAccess.open(out.path_join("godot-clear.md"), FileAccess.WRITE)
	f.store_string("\n".join(lines))
	f.close()
	for l in lines:
		if l != "":
			print("[clear] ", l)

func _dump(r: Dictionary, seen: Dictionary, z: float) -> void:
	var ys := range(roundi(r.y[1] / CELL), roundi(r.y[0] / CELL) - 1, -1)
	for j in ys:
		var line := ""
		for i in range(roundi(r.x[0] / CELL), roundi(r.x[1] / CELL) + 1):
			line += "." if seen.has(Vector2i(i, j)) else ("o" if _fits(i * CELL, j * CELL, z) else "#")
		print("[map] ", line)
	# what's in the way
	var named := {}
	for j in ys:
		for i in range(roundi(r.x[0] / CELL), roundi(r.x[1] / CELL) + 1):
			var sq := PhysicsShapeQueryParameters3D.new()
			sq.shape = cap
			sq.transform = Transform3D(Basis.IDENTITY, Wrenfield.E(i * CELL, j * CELL, z) + Vector3(0, 0.12 + cap.height * 0.5, 0))
			sq.collision_mask = World.L_WORLD | ArtSlice.L_PROP
			for h in space.intersect_shape(sq, 4):
				var owner_shape: Node = h.collider.get_child(h.shape) if h.collider.get_child_count() > h.shape else h.collider
				var key := "%s/%s" % [h.collider.name, owner_shape.name]
				if not named.has(key) and owner_shape is CollisionShape3D:
					named[key] = "%s at %s size %s" % [key, Wrenfield.E(owner_shape.global_position.x, -owner_shape.global_position.z, owner_shape.global_position.y) if false else owner_shape.global_position.snappedf(0.1), owner_shape.shape.size.snappedf(0.1) if owner_shape.shape is BoxShape3D else ""]
	for k in named:
		print("[map] ", named[k])

## What stands on a spot: furniture by name, structure as "wall", nothing as "?" (then the way there is what's cut off).
func _blocker(x: float, y: float, z: float) -> String:
	var sq := PhysicsShapeQueryParameters3D.new()
	sq.shape = cap
	sq.transform = Transform3D(Basis.IDENTITY, Wrenfield.E(x, y, z) + Vector3(0, 0.12 + cap.height * 0.5, 0))
	sq.collision_mask = World.L_WORLD | ArtSlice.L_PROP
	var names := []
	for h in space.intersect_shape(sq, 4):
		var s: Node = h.collider.get_child(h.shape) if h.shape < h.collider.get_child_count() else h.collider
		names.append(String(s.name) if h.collider.name == "Props" else "wall")
	return "+".join(names) if not names.is_empty() else "?"

func _fits(x: float, y: float, z: float) -> bool:
	var sq := PhysicsShapeQueryParameters3D.new()
	sq.shape = cap
	sq.transform = Transform3D(Basis.IDENTITY, Wrenfield.E(x, y, z) + Vector3(0, 0.12 + cap.height * 0.5, 0))
	sq.collision_mask = World.L_WORLD | ArtSlice.L_PROP
	return space.intersect_shape(sq, 1).is_empty()

func _flood(r: Dictionary, z: float, pts: Array) -> Dictionary:
	var seen := {}
	var door := pts.filter(func(p): return p.size() == 3)
	if door.is_empty():
		return seen
	var open: Array = []
	for p in door:      # from the first door that stands clear; one that doesn't will be reported as unreached
		if _fits(p[1], p[2], z):
			open.append(Vector2i(roundi(p[1] / CELL), roundi(p[2] / CELL)))
			break
	while not open.is_empty():
		var c: Vector2i = open.pop_back()
		if seen.has(c):
			continue
		var x := c.x * CELL; var y := c.y * CELL
		if x < r.x[0] or x > r.x[1] or y < r.y[0] or y > r.y[1]:
			continue
		if not _fits(x, y, z):
			continue
		seen[c] = true
		for d in [Vector2i(1, 0), Vector2i(-1, 0), Vector2i(0, 1), Vector2i(0, -1)]:
			open.append(c + d)
	return seen

func _near(seen: Dictionary, x: float, y: float, reach: float) -> bool:
	var c := Vector2i(roundi(x / CELL), roundi(y / CELL))
	var n := ceili(reach / CELL)
	for i in range(-n, n + 1):
		for j in range(-n, n + 1):
			if seen.has(c + Vector2i(i, j)) and Vector2(i, j).length() * CELL <= reach:
				return true
	return false
