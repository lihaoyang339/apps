extends RefCounted
## Long run on the V3 map (furnished story level, no story): the real controller walks every route leg in a loop
## with the flashlight on and The Listener live, recording frame times. Answers "does it hold up for 10 minutes".
##   --test=soak --minutes=10 --out=DIR [--quality=N --upscaler=NAME --scale=F --fps=N --vsync=0|1]

func run(main: Node, args: Dictionary) -> void:
	var tree := main.get_tree()
	var minutes := float(args.get("minutes", "2"))
	main.args["soak"] = "1"
	await main.start_level("manor")
	var w: Wrenfield = main.world
	var p: Player = main.player
	var l: Listener = main.listener
	w.set_unlocked(true)
	Game.debug_loadout()
	p.flashlight_on = true
	l.set_dormant(false)
	while not w.nav_ready:
		await tree.process_frame
	var label := "soak-%s-q%d-%s-%.2f" % [args.get("tag", "run"), Settings.get_v("quality"), Settings.get_v("upscaler"), Settings.get_v("render_scale")]
	await tree.create_timer(2.0).timeout
	Perf.start_recording(label)
	var t0 := Time.get_ticks_msec()
	var legs: Array = w.data.paths
	var li := 0
	var deaths := 0
	var stuck := 0
	while (Time.get_ticks_msec() - t0) / 60000.0 < minutes:
		var leg: Dictionary = legs[li % legs.size()]
		li += 1
		var pts := PackedVector3Array()
		for q in leg.path:
			pts.append(Wrenfield.E(q[0], q[1], q[2]))
		p.place(Transform3D(Basis.IDENTITY, pts[0] + Vector3(0, 0.05, 0)))
		var pilot := Pilot.new(p, pts.slice(1), li % 3 != 0)
		p.autopilot = pilot.step
		var sim := 0.0
		while not pilot.done and not pilot.stuck and sim < 30.0 and (Time.get_ticks_msec() - t0) / 60000.0 < minutes:
			await tree.process_frame
			sim += tree.root.get_process_delta_time()
			Game.hp = Game.max_hp
			if p.dead:
				deaths += 1
				p.revive()
		if pilot.stuck:
			stuck += 1
			print("[soak] stuck in %s at %s, leg %d" % [main.world.room_at(p.global_position + Vector3(0, 0.5, 0)), p.global_position.snappedf(0.1), li])
	p.autopilot = Callable()
	var r := Perf.stop_recording()
	r["legs_walked"] = li
	r["legs_stuck"] = stuck
	var out: String = args.get("out", "")
	if out != "":
		DirAccess.make_dir_recursive_absolute(out)
		var f := FileAccess.open(out.path_join(label + ".json"), FileAccess.WRITE)
		f.store_string(JSON.stringify(r, "  "))
		f.close()
		DirAccess.copy_absolute(Perf.last_report_path().get_basename() + ".csv", out.path_join(label + ".csv"))
	print("[soak] %s avg %.1f fps, 1%% low %.1f, p99 %.1f ms, cpu %.2f ms, gpu %.2f ms, render cpu %.2f ms, hitches %d, %s" % [label, r.avg_fps, r.one_pct_low_fps, r.frame_ms_p99, r.cpu_ms_avg, r.gpu_ms_avg, r.render_thread_cpu_ms_avg, r.hitches, r.resolution])
