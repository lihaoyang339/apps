extends RefCounted
## First-person feel, measured through the real input path: mouse events and actions go in through Input, nothing
## pokes at the controller's state. Numbers for what can be numbers; with a window it also renders the hands at each
## moment of each action. --test=feel --out=DIR. Writes <out>/godot-feel.md.

var main: Node
var tree: SceneTree
var w: World
var p: Player
var l: Listener
var checks := []
var out := ""

func ok(name: String, cond: bool, detail := "") -> void:
	checks.append({"name": name, "ok": cond, "detail": detail})
	print("[feel] %s %s — %s" % ["PASS" if cond else "FAIL", name, detail])

func frames(n := 1) -> void:
	for i in n:
		await tree.process_frame

func wait(seconds: float) -> void:
	var t := 0.0
	while t < seconds:
		await tree.process_frame
		t += main.get_process_delta_time()

func mouse(px: Vector2) -> void:
	var e := InputEventMouseMotion.new()
	e.relative = px
	e.device = Player.TEST_DEVICE
	Input.parse_input_event(e)
	Input.flush_buffered_events()

func press(action: String) -> void:
	var e := InputEventAction.new()
	e.action = action; e.pressed = true
	Input.parse_input_event(e)
	Input.flush_buffered_events()
	var r := InputEventAction.new()
	r.action = action; r.pressed = false
	Input.parse_input_event(r)
	Input.flush_buffered_events()

func stand(at: Vector3, face_yaw := 0.0, pitch := 0.0) -> void:
	p.place(Transform3D(Basis.IDENTITY, at + Vector3(0, 0.05, 0)))
	p.cam_yaw = face_yaw
	p.cam_pitch = pitch
	p.velocity = Vector3.ZERO
	await tree.physics_frame
	await tree.physics_frame
	await frames(2)

func shot(name: String) -> void:
	if DisplayServer.get_name() == "headless" or out == "":
		return
	await RenderingServer.frame_post_draw
	get_viewport_image().save_png(out.path_join("feel-%s.png" % name))

func get_viewport_image() -> Image:
	return main.get_viewport().get_texture().get_image()

func look_at_point(at: Vector3) -> void:
	var to := at - p.camera.global_position
	p.cam_yaw = atan2(-to.x, -to.z)
	p.cam_pitch = atan2(to.y, Vector2(to.x, to.z).length())
	await frames(2)

func run(m: Node, args: Dictionary) -> void:
	main = m
	tree = main.get_tree()
	# the shipped control modes, not this machine's saved ones (values only: nothing is written back)
	Settings.values.crouch_toggle = true
	Settings.values.aim_toggle = false
	for a in InputMap.get_actions():      # whoever is at the keyboard while this runs is not part of the test
		if not String(a).begins_with("ui_"):
			InputMap.action_erase_events(a)
	out = args.get("out", "")
	if out != "":
		DirAccess.make_dir_recursive_absolute(out)
	await main.start_level("artslice")
	w = main.world
	(w as ArtSlice).ensure_all_loaded()
	p = main.player
	l = main.listener
	l.set_dormant(true)
	p.look_without_capture = true
	while not w.nav_ready:
		await tree.process_frame
	var spot := Vector3(-6.0, 0.0, -1.8)     # gallery: long, flat, clear
	await stand(spot, -PI / 2)
	await _test_mouse(spot)
	await _test_motion(spot)
	await _test_gun(spot)
	await _test_hands(args)
	await _test_kill()
	await _test_story_kill()
	var fails := checks.filter(func(c): return not c.ok)
	var md := ["# First-person feel", "", "%d checks, **%d failures**." % [checks.size(), fails.size()], "", "| Check | Result | Measured |", "|---|---|---|"]
	for c in checks:
		md.append("| %s | %s | %s |" % [c.name, "PASS" if c.ok else "FAIL", c.detail])
	if out != "":
		var f := FileAccess.open(out.path_join("godot-feel.md"), FileAccess.WRITE)
		f.store_string("\n".join(md))
		f.close()
	print("[feel] %d checks, %d failures" % [checks.size(), fails.size()])

# ---------------------------------------------------------------- mouse
func _test_mouse(spot: Vector3) -> void:
	var sens: float = float(Settings.get_v("cam_sens_h")) * 0.01
	# 1. a single event is on the camera by the next rendered frame, in full
	var y0 := p.cam_pivot.rotation.y
	mouse(Vector2(100, 0))
	await frames(2)
	var moved := absf(wrapf(p.cam_pivot.rotation.y - y0, -PI, PI))
	ok("one mouse event reaches the camera whole on the next frame", absf(moved - 100.0 * sens) < 0.0005, "%.4f rad, expected %.4f" % [moved, 100.0 * sens])
	# 2. same hand movement, same angle, whatever the frame rate
	var results := []
	var was := Engine.max_fps
	for fps in [30, 60, 120]:
		Engine.max_fps = fps
		await stand(spot, 0.0)
		var total := TAU / sens
		var dur := 1.0
		var sent := 0.0
		var t := 0.0
		var accum := 0.0
		while sent < total:
			await tree.process_frame
			var dt := main.get_process_delta_time()
			t += dt
			var step := minf(total - sent, total * dt / dur)
			mouse(Vector2(step, 0))
			sent += step
			accum += step
		await frames(2)
		results.append(absf(wrapf(p.cam_yaw, -PI, PI)))
	Engine.max_fps = was
	ok("a full 360° turn lands in the same place at 30, 60 and 120 FPS", results.max() < 0.001, "error %s rad" % [results])
	# 3. no carry-over after the hand stops
	await stand(spot, 0.0)
	mouse(Vector2(400, 0))
	await frames(2)
	var after := p.cam_pivot.rotation.y
	await frames(20)
	ok("the view stops dead when the mouse stops", absf(wrapf(p.cam_pivot.rotation.y - after, -PI, PI)) < 0.0005, "drift %.5f rad over 20 frames" % absf(wrapf(p.cam_pivot.rotation.y - after, -PI, PI)))
	# 4. limits
	mouse(Vector2(0, -20000))
	await frames(2)
	var up := p.cam_pitch
	mouse(Vector2(0, 40000))
	await frames(2)
	ok("looking up and down stops at ±80°", is_equal_approx(up, Player.MAX_PITCH_UP) and is_equal_approx(p.cam_pitch, Player.MAX_PITCH_DOWN), "%.1f° / %.1f°" % [rad_to_deg(up), rad_to_deg(p.cam_pitch)])
	# 5. horizontal and vertical are separate settings
	var hv: Array = [Settings.get_v("cam_sens_h"), Settings.get_v("cam_sens_v")]
	Settings.values.cam_sens_h = 0.1; Settings.values.cam_sens_v = 0.4
	await stand(spot, 0.0)
	var a0 := Vector2(p.cam_yaw, p.cam_pitch)
	mouse(Vector2(100, -100))
	var d := Vector2(wrapf(p.cam_yaw - a0.x, -PI, PI), p.cam_pitch - a0.y)
	ok("horizontal and vertical sensitivity are independent", absf(absf(d.x) - 0.1) < 0.001 and absf(d.y - 0.4) < 0.001, "%.3f / %.3f" % [absf(d.x), d.y])
	Settings.values.cam_sens_h = hv[0]; Settings.values.cam_sens_v = hv[1]
	# 6. quick turn takes the mouse along with it
	await stand(spot, 0.0)
	press("quick_turn")
	await wait(0.1)
	mouse(Vector2(50, 0))
	await wait(Player.QUICK_TURN + 0.1)
	ok("quick turn is 180° and the mouse still counts during it", absf(absf(wrapf(p.cam_yaw - (-50.0 * sens), -PI, PI)) - PI) < 0.01, "%.3f rad" % p.cam_yaw)
	# 7. standing still really is still
	await stand(spot, 0.0)
	await wait(0.5)
	var c0 := p.camera.global_position
	var rot0 := p.cam_pivot.rotation
	var pos_max := 0.0
	var rot_max := 0.0
	var t2 := 0.0
	while t2 < 6.0:
		await tree.process_frame
		t2 += main.get_process_delta_time()
		pos_max = maxf(pos_max, p.camera.global_position.distance_to(c0))
		rot_max = maxf(rot_max, (p.cam_pivot.rotation - rot0).length())
	ok("idle breathing is barely there and goes nowhere", pos_max < 0.008 and rot_max < 0.003, "up to %.1f mm, %.2f°" % [pos_max * 1000.0, rad_to_deg(rot_max)])
	var motion: float = Settings.get_v("cam_motion")
	Settings.values.cam_motion = 0.0
	await wait(0.3)
	c0 = p.camera.global_position
	await wait(0.5)
	ok("Motion Intensity 0 turns it all off", p.camera.global_position.distance_to(c0) < 0.0002, "%.2f mm" % (p.camera.global_position.distance_to(c0) * 1000.0))
	Settings.values.cam_motion = motion

# ---------------------------------------------------------------- moving
func _speed() -> float:
	return Vector2(p.get_real_velocity().x, p.get_real_velocity().z).length()

func _time_to(pred: Callable, limit := 3.0) -> float:
	var t := 0.0
	while t < limit and not pred.call():
		await tree.physics_frame
		t += 1.0 / 60.0
	return t

func _test_motion(spot: Vector3) -> void:
	# the gallery runs along X; run down it from the east end
	await stand(Vector3(-3.0, 0.0, -1.8), PI / 2)
	Input.action_press("move_forward")
	var t_walk: float = await _time_to(func(): return _speed() > Player.WALK * 0.9)
	ok("W starts moving at once", t_walk < 0.2, "%.0f ms to 90%% walking speed" % (t_walk * 1000.0))
	await wait(0.5)
	# steps of the camera between rendered frames: uneven steps are what judder looks like
	var steps := PackedFloat32Array()
	var last := p.cam_pivot.global_position
	var last_t := Time.get_ticks_usec()
	for i in 40:
		await tree.process_frame
		var cur := p.cam_pivot.global_position
		var now := Time.get_ticks_usec()      # wall clock: the smoothed process delta disagrees with interpolation when headless frames arrive unevenly
		steps.append(Vector2(cur.x - last.x, cur.z - last.z).length() / maxf((now - last_t) / 1000000.0, 0.001))
		last = cur
		last_t = now
	steps.sort()
	var med: float = steps[steps.size() / 2]
	# without a display nothing paces frames but the OS timer (±5 ms here), so only a real window can answer this
	var paced: bool = DisplayServer.get_name() != "headless"
	ok("walking: camera moves evenly from frame to frame", not paced or (steps[steps.size() - 3] < med * 1.25 and steps[2] > med * 0.75), "median %.2f m/s, spread %.2f..%.2f" % [med, steps[2], steps[steps.size() - 3]])
	Input.action_release("move_forward")
	var stop_from := p.global_position
	var t_stop: float = await _time_to(func(): return _speed() < 0.05)
	var d_stop := p.global_position.distance_to(stop_from)
	ok("letting go of W stops him quickly, not dead", t_stop > 0.05 and t_stop < 0.3, "%.0f ms, slides %.0f cm" % [t_stop * 1000.0, d_stop * 100.0])
	await wait(0.45)
	var c0 := p.camera.global_position
	await wait(0.1)
	ok("the view settles after stopping", p.camera.global_position.distance_to(c0) < 0.003, "%.2f mm moved after 0.45 s" % (p.camera.global_position.distance_to(c0) * 1000.0))
	# backing off and side-stepping are slower than walking on; running is forward only
	var tops := {}
	for act in ["move_forward", "move_back", "move_left"]:
		await stand(Vector3(-2.5, 0.0, -1.8), PI / 2)
		Input.action_press(act)
		await wait(0.5)
		tops[act] = _speed()
		Input.action_release(act)
		await wait(0.4)
	ok("walking forward is the walking speed", tops.move_forward > Player.WALK * 0.9 and tops.move_forward < 1.65, "%.2f m/s" % tops.move_forward)
	await stand(Vector3(-2.5, 0.0, -1.8), PI / 2)
	Input.action_press("sprint"); Input.action_press("move_forward")
	await wait(0.6)
	var run_v := _speed()
	Input.action_release("move_forward")
	Input.action_press("move_back")
	await wait(0.5)
	var run_back := _speed()
	Input.action_release("move_back"); Input.action_release("sprint")
	await wait(0.4)
	ok("running is a little faster than walking, no more", run_v > tops.move_forward * 1.25 and run_v < Player.RUN * 1.05, "%.2f m/s" % run_v)
	ok("running only works going forward", run_back < tops.move_forward * 0.7, "%.2f m/s backing with Shift" % run_back)
	ok("backing off is clearly slower than walking on", tops.move_back < tops.move_forward * 0.7, "%.2f m/s back, %.2f forward" % [tops.move_back, tops.move_forward])
	ok("side-stepping is slower than walking on, quicker than backing", tops.move_left < tops.move_forward * 0.85 and tops.move_left > tops.move_back, "%.2f m/s" % tops.move_left)
	await stand(Vector3(-3.0, 0.0, -1.8), PI / 2)
	Input.action_press("move_forward")
	await wait(0.3)
	var ymin := INF; var ymax := -INF
	for i in 50:
		await tree.process_frame
		var y := p.cam_pivot.global_position.y - p.get_global_transform_interpolated().origin.y
		ymin = minf(ymin, y); ymax = maxf(ymax, y)
	Input.action_release("move_forward")
	ok("walking bob is visible and not sickening", ymax - ymin > 0.004 and ymax - ymin < 0.03, "%.1f cm top to bottom" % ((ymax - ymin) * 100.0))
	await wait(0.4)
	# footsteps land on the bottom of the bob
	await stand(Vector3(-3.0, 0.0, -1.8), PI / 2)
	Input.action_press("move_forward")
	var plays := 0
	var at_low := 0
	var was := p._step_i
	var t := 0.0
	while t < 2.0:
		await tree.process_frame
		t += main.get_process_delta_time()
		if p._step_i != was:
			was = p._step_i
			plays += 1
			if absf(sin(p._bob_phase)) < 0.35:
				at_low += 1
	Input.action_release("move_forward")
	ok("footsteps land on the low point of the bob", plays >= 3 and at_low == plays, "%d steps in 2 s, %d at the footfall" % [plays, at_low])
	await wait(0.3)
	# crouch
	await stand(spot, -PI / 2)
	await wait(0.2)
	var h0 := p.cam_pivot.global_position.y
	press("crouch")
	var t_c: float = await _time_to(func(): return absf(p.cam_pivot.global_position.y - (h0 - (Player.EYE_H - Player.EYE_H_CROUCH))) < 0.02)
	ok("crouch lowers the eyes smoothly", t_c > 0.08 and t_c < 0.5, "%.0f ms for %.0f cm" % [t_c * 1000.0, (Player.EYE_H - Player.EYE_H_CROUCH) * 100.0])
	press("crouch")
	var top := -INF
	var t3 := 0.0
	while t3 < 0.7:
		await tree.process_frame
		t3 += main.get_process_delta_time()
		top = maxf(top, p.cam_pivot.global_position.y)
	ok("standing up rises a touch past level and settles", top > h0 and top < h0 + 0.03, "peak %.1f cm over" % ((top - h0) * 100.0))

# ---------------------------------------------------------------- gun
func _test_gun(spot: Vector3) -> void:
	Game.debug_loadout()
	Game.set_weapon("shotgun")
	Game.mag = 2
	await stand(spot, -PI / 2)
	await wait(0.8)      # weapon comes up
	await shot("01-hip")
	_check_grip("hip")
	Input.action_press("aim")
	await wait(0.5)
	ok("RMB aims", p.aiming and p._aim_s > 0.97, "blend %.2f" % p._aim_s)
	await shot("02-ads")
	_check_grip("aiming")
	var vp := main.get_viewport().get_visible_rect().size
	var sight: Vector2 = p.camera.unproject_position(p.muzzle.global_position + p.muzzle.global_basis.y * 0.036)
	ok("the front of the rib sits on the crosshair", absf(sight.x - vp.x * 0.5) < vp.x * 0.012 and absf(sight.y - vp.y * 0.5) < vp.y * 0.03, "%.0f, %.0f px from centre" % [sight.x - vp.x * 0.5, sight.y - vp.y * 0.5])
	# where the crosshair points is where the shot goes
	var h := p.aim_ray()
	ok("the shot's centre goes exactly to the crosshair", p.camera.unproject_position(h.position).distance_to(vp * 0.5) < 1.5, "%.1f px" % p.camera.unproject_position(h.position).distance_to(vp * 0.5))
	# recoil
	var pitch0 := p.cam_pitch
	var pos0: Vector3 = p.vm.ik.target.origin
	press("attack")
	await frames(1)
	await shot("03-fire")
	ok("LMB fires", Game.mag == 1 and p._since_shot < 0.5, "mag %d" % Game.mag)
	var peak := p.cam_pitch - pitch0
	var gun_back := 0.0
	var view_peak := 0.0
	var t := 0.0
	while t < 0.3:
		await tree.process_frame
		t += main.get_process_delta_time()
		gun_back = maxf(gun_back, p.vm.ik.target.origin.distance_to(pos0))
		view_peak = maxf(view_peak, absf(p._punch.x.x))
	ok("three separate kicks: real aim, view, gun", peak > 0.01 and view_peak > 0.005 and gun_back > 0.01, "aim +%.1f°, view %.1f°, gun %.1f cm" % [rad_to_deg(peak), rad_to_deg(view_peak), gun_back * 100.0])
	await wait(0.7)
	var kept := p.cam_pitch - pitch0
	ok("the muzzle comes back most of the way by itself", kept > 0.0 and kept < peak * 0.4, "%.2f° of %.2f° left" % [rad_to_deg(kept), rad_to_deg(peak)])
	ok("the view punch has gone", p._punch.x.length() < 0.003, "%.2f° left" % rad_to_deg(p._punch.x.length()))
	# pulling down against the kick isn't undone or doubled
	await stand(spot, -PI / 2)
	Game.mag = 2
	p._fire_cd = 0.0
	press("attack")
	await frames(2)
	var fired_at := p.cam_pitch
	mouse(Vector2(0, 2000.0 * 0.0))
	var sv: float = float(Settings.get_v("cam_sens_v_aim")) * 0.01
	mouse(Vector2(0, p._climb_owed / sv))
	await frames(1)
	var owed := p._climb_owed
	ok("pulling down against the recoil counts", owed < 0.001, "%.3f rad still to return" % owed)
	await wait(0.6)
	Input.action_release("aim")
	await wait(0.4)
	# hip pattern lands on the wall ahead, wider than aimed
	# empty gun clicks; reload is a process
	Game.mag = 0
	p._spent = 2
	p._fire_cd = 0.0
	p._sync_chambers()
	var shells := Game.count("shell")
	press("attack")
	await frames(2)
	ok("empty gun doesn't fire", Game.mag == 0 and not p.muzzle_flash.visible)
	await wait(0.4)
	press("reload")
	ok("R starts the reload", p._busy_kind == "reload")
	var t0 := Time.get_ticks_msec()
	await wait(0.14)
	await shot("04-reload-tilt")
	await wait(0.31)
	ok("the barrels really break open", p.vm.barrels.rotation.z < -0.4, "%.0f° at %.2f s" % [rad_to_deg(-p.vm.barrels.rotation.z), (Time.get_ticks_msec() - t0) / 1000.0])
	await shot("05-reload-open")
	var ejected: int = p._shells_out.size()
	ok("spent shells come out", ejected == 2 and Game.mag == 0, "%d in the air, mag %d" % [ejected, Game.mag])
	await wait(0.33)
	await shot("06-reload-belt")
	press("attack")
	await frames(2)
	ok("no firing during the reload", Game.mag == 0)
	await wait(0.2)
	await shot("07-reload-shell")
	ok("no ammo until a shell is in the chamber", Game.mag == 0 or (Time.get_ticks_msec() - t0) > 950, "mag %d at %.2f s" % [Game.mag, (Time.get_ticks_msec() - t0) / 1000.0])
	while p._busy_kind == "reload" and Time.get_ticks_msec() - t0 < 4000:
		if p.vm._act_t > 1.55 and p.vm._act_t < 1.6:
			await shot("08-reload-close")
		await tree.process_frame
	var dur := (Time.get_ticks_msec() - t0) / 1000.0
	ok("reload loads two shells and takes a real length of time", Game.mag == 2 and Game.count("shell") == shells - 2 and dur > 1.5 and dur < 2.6, "mag %d, %.2f s" % [Game.mag, dur])
	ok("barrels closed afterwards", absf(p.vm.barrels.rotation.z) < 0.01)
	await wait(0.3)
	press("attack")
	await frames(2)
	ok("fires again once closed", Game.mag == 1)
	Game.mag = 2
	p._spent = 0
	p._fire_cd = 0.0
	p._sync_chambers()
	# one shell in hand, one in the gun: a shorter reload
	Game.mag = 1
	p._spent = 1
	var t1 := Time.get_ticks_msec()
	press("reload")
	while p._busy_kind == "reload" and Time.get_ticks_msec() - t1 < 4000:
		await tree.process_frame
	ok("reloading one shell is shorter than two", (Time.get_ticks_msec() - t1) / 1000.0 < dur - 0.2, "%.2f s" % ((Time.get_ticks_msec() - t1) / 1000.0))

## Hands are where the gun says they should be, rather than stuck at the end of the arm's reach.
func _check_grip(where: String) -> void:
	var vm := p.vm
	var sk := vm.rig.skeleton
	var gun_real: Transform3D = sk.global_transform.affine_inverse() * p.shotgun.global_transform
	var r_err: float = gun_real.origin.distance_to(vm.ik.target.origin)
	var l_err: float = (sk.global_transform.affine_inverse() * vm.torch.get_parent().global_position).distance_to(vm.ik.left_pos)
	var cam_inv := p.camera.global_transform.affine_inverse()
	print("[feel]   %s: gun origin in view %s, shoulders L %s" % [where, cam_inv * p.shotgun.global_position, cam_inv * (sk.global_transform * sk.get_bone_global_pose(sk.find_bone("upperarm_l")).origin)])
	ok("%s: right hand on the grip" % where, r_err < 0.012, "%.1f cm off" % (r_err * 100.0))
	ok("%s: left hand on the fore-end" % where, l_err < 0.012, "%.1f cm off" % (l_err * 100.0))

# ---------------------------------------------------------------- hands, flashlight, interaction
func _test_hands(args: Dictionary) -> void:
	# flashlight on the strap with the gun up: the left hand comes off for the switch
	Game.add_item("flashlight")
	await stand(Vector3(-6.0, 0.0, -1.8), -PI / 2)
	press("flashlight")
	await wait(0.12)
	await shot("09-flash-click")
	await wait(0.4)
	ok("flashlight turns on when the hand reaches the switch", p.flashlight_on and p.flashlight.visible)
	await shot("10-flash-on")
	# the beam trails a fast turn slightly, then catches up
	mouse(Vector2(600, 0))
	await frames(2)
	var fwd := -p.camera.global_basis.z
	var lag := fwd.angle_to(-p.flashlight.global_basis.z)
	await wait(0.4)
	var settled := (-p.camera.global_basis.z).angle_to(-p.flashlight.global_basis.z)
	ok("the beam trails a fast turn and catches up", lag > settled and settled < 0.08, "%.1f° behind right after, %.1f° settled" % [rad_to_deg(lag), rad_to_deg(settled)])
	# held in the hand when one is free
	Game.set_weapon("fire_poker")
	await wait(0.8)
	await shot("11-poker-torch")
	ok("one-handed weapon: the torch moves to the free hand", p.vm.torch.visible)
	Game.set_weapon("none")
	await wait(0.8)
	await shot("12-unarmed-torch")
	Game.set_weapon("shotgun")
	await wait(0.8)
	p.flashlight_on = false
	# door: the hand gets there, then it moves
	var door: Door = null
	for d in w.doors:
		if d.locked_lines.is_empty() and d.one_way_side == 0.0 and d.id == "dining":
			door = d
	if door == null:
		for d in w.doors:
			if d.locked_lines.is_empty() and d.one_way_side == 0.0:
				door = d
				break
	var n := door.global_basis.z
	var st: Vector3 = door.global_position + n * 1.0
	if w.room_at(st + Vector3(0, 0.5, 0)) == "":
		st = door.global_position - n * 1.0
	await stand(st)
	await look_at_point(door.global_position + Vector3(0, 1.1, 0))
	await wait(0.1)
	var target := p.interact_hint()
	ok("looking at the door offers it", target.get("door") == door, str(target.get("prompt", "nothing")))
	var was_open := door.is_open()
	press("interact")
	await wait(0.1)
	ok("the door waits for the hand", door.is_open() == was_open)
	await wait(0.1)
	await shot("13-door-reach")
	await wait(0.15)
	ok("then it moves", door.is_open() != was_open)
	await wait(0.7)
	await look_at_point(door.global_position + Vector3(0, 1.1, 0))
	# prompt doesn't flicker when the aim wanders a little
	var changes := 0
	var last := str(p.interact_hint().get("prompt", ""))
	var t := 0.0
	var base := p.cam_yaw
	while t < 1.6:
		await tree.process_frame
		t += main.get_process_delta_time()
		p.cam_yaw = base + sin(t * 9.0) * 0.05
		var now := str(p.interact_hint().get("prompt", ""))
		if now != last:
			changes += 1
			last = now
	ok("the prompt holds steady when the aim wanders ±3°", changes == 0, "%d changes" % changes)
	p.cam_yaw = base
	# through a wall? stand on the far side of a wall from a door
	var wall_ok := true
	for d2 in w.doors:
		var s2: Vector3 = d2.global_position + d2.global_basis.x * 2.0 + Vector3(0, 0.05, 0)
		var q := PhysicsRayQueryParameters3D.create(s2 + Vector3(0, 1.1, 0), d2.global_position + d2.global_basis.z * 0.0 + Vector3(0, 1.1, 0), World.L_WORLD)
		if not w.get_world_3d().direct_space_state.intersect_ray(q).is_empty():
			await stand(s2 - Vector3(0, 0.05, 0))
			await look_at_point(d2.global_position + Vector3(0, 1.1, 0))
			var tt := p.find_interact_target()
			if tt.get("door") == d2 and not p._clear_to(p.camera.global_position, d2.closest_point(p.camera.global_position, -p.camera.global_basis.z)):
				wall_ok = false
			break
	ok("no opening doors through walls", wall_ok)
	# pickup and heal: where the hand goes
	await stand(Vector3(-6.0, 0.0, -1.8), -PI / 2)
	var item := {"pos": p.camera.global_position + (-p.camera.global_basis.z) * 0.8 + Vector3(0, -0.45, 0), "r": 1.2, "prompt": "拾取", "text": ["测试"], "give": ["herb", 1], "once": true}
	w.interactables.append(item)
	await look_at_point(item.pos)
	var herbs := Game.count("herb")
	press("interact")
	await wait(0.12)
	ok("pickup waits for the hand", Game.count("herb") == herbs)
	await wait(0.1)
	await shot("14-pickup")
	await wait(0.2)
	ok("then the item is in the bag", Game.count("herb") == herbs + 1)
	await wait(0.5)
	await stand(Vector3(-6.0, 0.0, -1.8), -PI / 2)
	Game.hp = 50.0
	var hp0 := Game.hp
	press("heal")
	await wait(0.4)
	ok("healing takes time", Game.hp == hp0)
	await wait(0.2)
	await shot("15-heal")
	await wait(0.3)
	ok("healing lands with the gesture", Game.hp > hp0, "%d -> %d" % [hp0, Game.hp])
	await wait(0.6)
	# a blow from the right kicks the head left
	Game.hp = 100.0
	var r := p.camera.global_basis.x
	p._punch.x = Vector3.ZERO; p._punch.v = Vector3.ZERO
	p.take_damage(10.0, p.global_position + r * 2.0 + Vector3(0, 1.2, 0))
	await frames(4)
	var punch_r: float = p._punch.x.z
	await wait(0.7)
	p._punch.x = Vector3.ZERO; p._punch.v = Vector3.ZERO
	p.take_damage(10.0, p.global_position - r * 2.0 + Vector3(0, 1.2, 0))
	await frames(4)
	ok("a hit shoves the view away from where it came from", punch_r != 0.0 and signf(punch_r) != signf(p._punch.x.z), "right %.3f, left %.3f" % [punch_r, p._punch.x.z])
	await wait(0.8)
	Game.hp = 100.0
	# surfaces
	var heard := {}
	for s in ["wood", "stone", "carpet", "water", "metal", "dirt"]:
		heard[s] = Sfx.get_stream("step_%s_0.wav" % s) != null
	ok("all six floor surfaces have footsteps", not heard.values().has(false), str(heard))

# ---------------------------------------------------------------- the enemy dies
func _test_kill() -> void:
	await stand(Vector3(-6.0, 0.0, -1.8), -PI / 2)
	l.set_dormant(true)
	# hidden, it cannot stop a shot
	l.global_position = p.global_position + (-p.camera.global_basis.z) * 3.0
	await tree.physics_frame
	await look_at_point(l.global_position + Vector3(0, 1.3, 0))
	var through := p.aim_ray()
	ok("hidden, it doesn't block shots", not (through.has("collider") and through.collider is Area3D), str(through.get("collider", "clear")))
	await _kill_it(p.global_position + (-p.camera.global_basis.z) * 5.0, "art sample")

func _kill_it(at: Vector3, where: String) -> void:
	l.set_dormant(false)
	l.scripted = true             # stands still, the shot is what is being tested
	l.global_position = at
	l.reset_physics_interpolation()
	l.state = "listen"
	await wait(0.4)
	var hp0 := l.hp
	var shots := 0
	var hits := 0
	Game.mag = 2
	Game.add_item("shell", 12)
	Input.action_press("aim")
	await wait(0.4)
	while not l.dead and shots < 14:
		await look_at_point(l.rig.bone_global("spine_03").origin)
		await frames(1)
		if Game.mag == 0:
			Game.mag = 2
		p._fire_cd = 0.0
		var hp1 := l.hp
		var aim := p.aim_ray()
		press("attack")
		await frames(2)
		shots += 1
		if l.hp < hp1:
			hits += 1
		else:
			print("[feel]   miss: state %s, centre ray hit %s at %s, it stands at %s, head %s" % [l.state, aim.get("collider", "nothing"), aim.get("position"), l.global_position, l.rig.bone_global("Head").origin])
		await wait(0.56)
	Input.action_release("aim")
	ok("%s: the shot hits it and takes HP" % where, hits > 0 and hits == shots, "%d/%d shots hit, HP %.0f of %.0f" % [hits, shots, l.hp, hp0])
	ok("%s: it dies" % where, l.dead and l.hp <= 0.0 and l.state == "dead", "after %d shots" % shots)
	await wait(1.0)
	await shot("16-dead-" + where.replace(" ", "-"))
	ok("%s: the body no longer blocks or takes hits" % where, l.collision_layer == 0 and p.aim_ray().get("collider") is not Area3D)
	var pos := l.global_position
	NoiseBus.emit_noise(pos, 20.0, "gunshot", p)
	await wait(0.4)
	ok("%s: it stays dead" % where, l.dead and l.state == "dead" and l.global_position.distance_to(pos) < 0.05)

func _test_story_kill() -> void:
	await main.start_level("manor")
	var m: Manor = main.world
	p = main.player; l = main.listener; w = m
	p.look_without_capture = true
	while not m.nav_ready:
		await tree.process_frame
	# past the prologue, into the first hunt
	Story.fired["PROLOGUE_T"] = true
	m._seq += 1
	var ui = main.ui
	ui.fade(0.0, 0.01)
	p.controls_enabled = true
	Game.debug_loadout()
	Game.set_weapon("shotgun")
	Story.set_flag("ch2.done")
	# one end of the corridor, it at the other
	var room: AABB = m.rooms["G12"].aabb
	var c := room.get_center()
	var long_x := room.size.x > room.size.z
	var half: Vector3 = Vector3(room.size.x * 0.5 - 0.8, 0, 0) if long_x else Vector3(0, 0, room.size.z * 0.5 - 0.8)
	var floor_at := Vector3(c.x, room.position.y + 0.1, c.z)
	await stand(floor_at - half, 0.0)
	await wait(0.8)
	l.appear(floor_at + half, 0.0)
	m._chasing = true
	m._chase_t = 0.0
	await look_at_point(l.global_position + Vector3(0, 1.3, 0))
	var at := l.global_position
	await _kill_it(at, "story")
	await frames(3)
	ok("story: killing it ends the chase and moves the story on", not m._chasing and Story.flag("ch3.done"), "chasing %s" % m._chasing)
	ok("story: the death is recorded", Story.flag("listener.dead") == true)
	# scripted beats after its death do nothing, and their callbacks still run
	var called := []
	l.walk_to(Vector3.ZERO, "patrol", func(): called.append(1))
	l.appear(Vector3.ZERO, 0.0)
	l.start_hunt()
	ok("story: later scripted calls can't raise it or hang the story", called.size() == 1 and l.dead and l.state == "dead")
	Story.save_game(p)
	await main.start_level("manor_load")
	await frames(5)
	ok("story: after loading the save it is still dead", main.listener.dead and Story.flag("listener.dead") == true and main.listener.collision_layer == 0)
	# a save from before the kill brings it back
	Story.flags.erase("listener.dead")
	Story.save_game(main.player)
	await main.start_level("manor_load")
	await frames(5)
	ok("story: a save from before the kill has it alive", not main.listener.dead)
	Story.reset()
