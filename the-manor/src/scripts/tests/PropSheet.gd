extends RefCounted
## Every furniture model on one neutral floor, named, at its calibrated size: catches wrong scale, axis and missing textures
## before they land in a room. --test=props --out=DIR

const PER_PAGE := 18

func run(main: Node, args: Dictionary) -> void:
	var out: String = args.get("out", "user://props")
	DirAccess.make_dir_recursive_absolute(out)
	var tree := main.get_tree()
	var root := Node3D.new()
	main.add_child(root)
	var we := WorldEnvironment.new(); var env := Environment.new(); env.background_mode = Environment.BG_COLOR; env.background_color = Color(0.2, 0.2, 0.22)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.ambient_light_color = Color(1, 1, 1); env.ambient_light_energy = 0.5; we.environment = env; root.add_child(we)
	var sun := DirectionalLight3D.new(); sun.rotation_degrees = Vector3(-55, 30, 0); sun.light_energy = 1.2; root.add_child(sun)
	var ground := MeshInstance3D.new(); var pl := PlaneMesh.new(); pl.size = Vector2(60, 60); ground.mesh = pl; var gm := StandardMaterial3D.new(); gm.albedo_color = Color(0.32, 0.32, 0.32); ground.material_override = gm; root.add_child(ground)
	var cam := Camera3D.new(); cam.fov = 40; root.add_child(cam); cam.current = true
	cam.position = Vector3(6.2, 6.2, 12.5); cam.look_at(Vector3(6.2, 0.6, 3.2))
	var d := ManorDress.new(null)
	d.extra_models = true
	var names: Array = ManorDress.CAL.keys() + ManorDress.PH
	if args.has("names"):
		names = Array(String(args.names).split(","))
	var page := 0
	var i := 0
	while i < names.size():
		var hold := Node3D.new(); root.add_child(hold)
		for k in PER_PAGE:
			if i + k >= names.size():
				break
			var n: String = names[i + k]
			var at := Vector3((k % 6) * 2.5, 0, (k / 6) * 3.2)
			var mdl := d.make(n)
			if mdl:
				mdl.position = at
				hold.add_child(mdl)
			var l := Label3D.new(); l.text = "%s\n%s" % [n, str((mdl.get_meta("size") as Vector3).snappedf(0.01)) if mdl else "MISSING"]; l.font_size = 42; l.pixel_size = 0.0045; l.position = at + Vector3(0, 0.02, 1.25); l.rotation_degrees.x = -40; hold.add_child(l)
		for f in 8:
			await tree.process_frame
		await RenderingServer.frame_post_draw
		main.get_viewport().get_texture().get_image().save_png(out.path_join("props-%02d.png" % page))
		hold.free()
		i += PER_PAGE
		page += 1
	print("[props] %d pages" % page)
