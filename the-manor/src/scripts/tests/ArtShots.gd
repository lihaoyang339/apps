extends RefCounted
## First-person views of the major rooms from the real game camera, flashlight off: what the lighting and materials do on their
## own. --test=art --out=DIR [--only=G06,G17] [--torch=1]

const VIEWS := [
	["O05", 8.0, 22.0, -0.05], ["G01", 3.0, 0.6, 0.0], ["G02", 1.8, 0.7, 0.0], ["G03", 21.0, 1.6, 0.0], ["G04", 7.2, 0.8, 0.0], ["G05", 6.2, 0.8, 0.0],
	["G06", 7.2, 0.8, 0.0], ["G17", 6.2, 0.8, 0.0], ["G10", 6.2, 0.8, 0.0], ["G08", 3.0, 8.6, -0.1], ["U01", 3.0, 8.5, -0.25], ["U05", 6.2, 0.8, 0.0], ["G12", 21.0, 0.9, 0.0],
	["G20", 1.5, 0.8, 0.0], ["G21", 11.0, 0.8, 0.0], ["A04", 8.0, 0.8, 0.0], ["B02", 6.2, 0.8, 0.0], ["B04", 7.2, 0.8, 0.0], ["B08", 9.0, 1.0, 0.0], ["B09", 10.0, 1.0, 0.15],
]

func run(main: Node, args: Dictionary) -> void:
	var out: String = args.get("out", "user://art")
	DirAccess.make_dir_recursive_absolute(out)
	var tree := main.get_tree()
	main.args["soak"] = "1"
	await main.start_level("manor")
	var m: Manor = main.world
	var p: Player = main.player
	main.listener.set_dormant(true)
	m.set_unlocked(true)
	if args.has("closed"):      # doors as the player first meets them, instead of propped open to see through
		for d in m.doors:
			d.open = 0.0; d.target = 0.0; d._apply()
	Game.debug_loadout()
	Game.set_weapon("shotgun")
	p.controls_enabled = false
	p.flashlight_on = args.has("torch")
	if args.has("tonemap"):     # grade comparisons without touching the game's defaults
		m.env.tonemap_mode = {"agx": Environment.TONE_MAPPER_AGX, "filmic": Environment.TONE_MAPPER_FILMIC, "aces": Environment.TONE_MAPPER_ACES}[args.tonemap]
		if args.has("exposure"):
			m.env.tonemap_exposure = float(args.exposure)
	if args.has("debug"):       # normal, unshaded, lighting: what a wrong-looking surface is actually made of
		main.get_viewport().debug_draw = {"normal": Viewport.DEBUG_DRAW_NORMAL_BUFFER, "unshaded": Viewport.DEBUG_DRAW_UNSHADED, "lighting": Viewport.DEBUG_DRAW_LIGHTING}[args.debug]
	var only: PackedStringArray = String(args.get("only", "")).split(",", false)
	var tag: String = args.get("tag", "")
	# --at=ROOM,x,y,tox,toy[,pitch]: one extra view, for looking at something particular
	var extra := []
	if args.has("at"):
		var q: PackedStringArray = String(args.at).split(",")
		extra = [[q[0], float(q[1]), float(q[2]), float(q[5]) if q.size() > 5 else 0.0, float(q[3]), float(q[4])]]
	var views: Array = extra if not extra.is_empty() else VIEWS.duplicate()
	if args.has("all"):         # every room: from just inside its first door, looking at its middle
		var have := {}
		for v in VIEWS:
			have[v[0]] = true
		for r in m.data.ROOMS:
			if r.kind == "outdoor" or have.has(r.id):
				continue
			for d in m.data.DOORS:
				if d.a == r.id or d.b == r.id:
					var mid: float = (d.span[0] + d.span[1]) * 0.5
					var cx: float = (r.x[0] + r.x[1]) * 0.5; var cy: float = (r.y[0] + r.y[1]) * 0.5
					var X: float = float(d.at) + (0.8 if cx > float(d.at) else -0.8) if d.wall == "x" else mid
					var Y: float = mid if d.wall == "x" else float(d.at) + (0.8 if cy > float(d.at) else -0.8)
					views.append([r.id, X - r.x[0], Y - r.y[0], 0.0])
					break
	var costs := {}
	for v in views:
		if not only.is_empty() and not v[0] in only:
			continue
		var r = m._room(v[0])
		var from: Vector3 = m.P(v[0], v[1], v[2], 0.05)
		# looks across the room, through its middle
		var c := Vector3((r.x[0] + r.x[1]) * 0.5, from.y, -(r.y[0] + r.y[1]) * 0.5)
		if v[0] == "O05":
			c = Wrenfield.E(4.0, 0.0, 0.0)
		if v.size() > 4:
			c = m.P(v[0], v[4], v[5], 0.05)
		p.place(Transform3D(Basis.IDENTITY, from))
		var to := c - from
		p.cam_yaw = atan2(-to.x, -to.z)
		p.cam_pitch = v[3]
		p.yaw = p.cam_yaw + PI
		m.set_player_room(v[0])
		m.dress.settle()
		for k in 30:
			await tree.process_frame
		await RenderingServer.frame_post_draw
		if args.has("record"):      # per-room art record: a small picture, what the room costs
			var t1 := Time.get_ticks_usec()
			for k in 30:
				await tree.process_frame
			var frame_ms := (Time.get_ticks_usec() - t1) / 30000.0
			var im := main.get_viewport().get_texture().get_image()
			im.resize(960, 540, Image.INTERPOLATE_LANCZOS)
			im.save_jpg(String(args.record).path_join("%s.jpg" % v[0]), 0.82)
			costs[v[0]] = [frame_ms, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)]
			continue
		if args.has("perf"):        # uncapped frame time, draw calls and triangles from where the player stands: which room costs what
			var t0 := Time.get_ticks_usec()
			for k in 60:
				await tree.process_frame
			var ms := (Time.get_ticks_usec() - t0) / 60000.0
			print("[perf] %s %.1f ms, %d draws, %d tris, %d objects" % [v[0], ms, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME)])
			continue
		main.get_viewport().get_texture().get_image().save_png(out.path_join("art%s-%s.png" % [tag, v[0]]))
	if args.has("record"):
		_write_record(m, String(args.record), costs)
	print("[art] done")

## docs/art/README.md: per room, what it's made of, where each piece came from, and what it costs from where the player stands.
func _write_record(m: Manor, dir: String, costs: Dictionary) -> void:
	var lines := ["# Environment art record", "", "Generated by `--test=art --all=1 --record=DIR`, do not edit by hand. Frame time, draw calls and triangles are measured from the view pictured, at the game's default settings. Licences and authors are in `ASSETS.md`.", ""]
	for r in m.data.ROOMS:
		if r.kind == "outdoor" and r.id != "O05":
			continue
		var head: String = "## %s %s" % [r.id, r.get("zh", r.get("name", ""))]
		lines.append(head)
		lines.append("")
		if costs.has(r.id):
			lines.append("![%s](%s.jpg)" % [r.id, r.id])
			lines.append("")
			lines.append("Cost: %.1f ms, %d draws, %d triangles." % [costs[r.id][0], costs[r.id][1], costs[r.id][2]])
		if r.kind != "outdoor":
			var st: Array = m.art.style_of(r)
			lines.append("Finish: floor `%s`, walls `%s`%s, ceiling `%s`." % [st[0], st[1], (", dado `%s` to %.2f m" % [st[2], st[3]]) if st[2] != null else "", st[4]])
		var counts := {}
		for e in m.dress.placed:
			if e.room == r.id:
				counts[e.model] = counts.get(e.model, 0) + 1
		var items := []
		for k in counts:
			var cal: Array = m.dress._path(k)
			var src: String = "CC BY, Fab" if not cal.is_empty() and String(cal[0]).contains("/fab/") else "CC0, Poly Haven"
			items.append("%s%s (%s)" % [k, " x%d" % counts[k] if counts[k] > 1 else "", src])
		lines.append("Furniture: " + (", ".join(items) if not items.is_empty() else "none, by design") + ".")
		var lights: Array = ManorDress.LIGHTS.get(r.id, []).map(func(e): return e[0])
		lines.append("Lights: " + (", ".join(lights) if not lights.is_empty() else "fill only") + ".")
		var win := m.art.windows.filter(func(w): return w.room == r.id).size()
		if win > 0:
			lines.append("Windows: %d, cold spill from up to 2." % win)
		lines.append("")
	var f := FileAccess.open(dir.path_join("README.md"), FileAccess.WRITE)
	f.store_string("\n".join(lines))
	f.close()
