extends Node
## Entry point: main menu, async level loading with shader warm-up, gameplay session, and automated
## test modes (command line, after `--`):
##   --level=manor|manor_load|artslice|wrenfield|bench     start directly in a level
##   --test=shots --out=DIR               render reference views of the art slice and quit
##   --test=walk                           Wrenfield route replay with the real controller (headless OK)
##   --test=bench --minutes=N --out=DIR    automated benchmark run, writes report, quits
##                [--upscaler=NAME --scale=F]  override render settings for this run only
##   --test=ai                             Listener navigation / perception checks (headless OK)
##   --test=story --out=DIR                prologue to chapter 3 through the real interaction code, plus save/load (headless OK)
##   --test=load --level=NAME              load one level, print per-stage timings, quit

const UIScript := preload("res://scripts/ui/UI.gd")

var args := {}
var world: World
var player: Player
var listener: Listener
var ui: UIScript
var level_name := ""
var load_ms := 0.0
var _lap_t := 0

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	get_tree().auto_accept_quit = true
	ui = UIScript.new()
	ui.name = "UI"
	add_child(ui)
	ui.start_requested.connect(func(lv): start_level(lv))
	ui.quit_requested.connect(func(): get_tree().quit())
	ui.menu_requested.connect(back_to_menu)
	if args.has("test"):
		ui.automated = true
		get_window().set_flag(Window.FLAG_NO_FOCUS, true)
		_render_overrides()
		Story.save_dir = "user://saves/test"
		Story.save_path = "user://saves/test.json"
		UISfx.muted = true
		await _run_test(args.test)
		return
	if args.has("level"):
		start_level(args.level)
	else:
		ui.show_main_menu()

func back_to_menu() -> void:
	_clear_level()
	ui.show_main_menu()

func _clear_level() -> void:
	if world:
		world.queue_free()
		world = null
	player = null
	listener = null
	get_tree().paused = false

func start_level(name: String) -> void:
	_clear_level()
	level_name = name
	ui.show_loading("正在载入……")
	var t0 := Time.get_ticks_usec()
	_lap_t = t0
	Game.reset_session()
	var story := name.begins_with("manor")
	if story:
		world = Manor.new()
	elif name == "wrenfield":
		world = Wrenfield.new()
	else:
		world = ArtSlice.new()
	if not story:
		Game.debug_loadout()
	add_child(world)
	await world.build(func(p): ui.set_loading_progress(p * 0.85))
	_lap("world")
	player = Player.new()
	player.name = "Daniel"
	world.add_child(player)
	player.setup(world)
	if name == "bench":
		world.spawn = Transform3D(Basis(Vector3.UP, -PI / 2), Vector3(-8.6, 0.05, -1.8))
	player.place(world.spawn)
	_lap("player")
	Settings.apply_graphics(get_viewport(), world.env)
	listener = Listener.new()
	listener.name = "Listener"
	world.add_child(listener)
	listener.setup(world, player)
	_lap("listener")
	ui.set_loading_progress(0.9)
	await _warm_up()
	_lap("warm_up")
	load_ms = (Time.get_ticks_usec() - t0) / 1000.0
	Perf.notes["load_ms_" + name] = snappedf(load_ms, 1.0)
	print("[load] %s in %.0f ms" % [name, load_ms])
	ui.attach_session(world, player, listener)
	ui.hide_loading()
	if story and not args.has("soak"):
		world.begin(player, listener, ui, name == "manor_load")
	if name == "bench":
		_start_benchmark(float(args.get("minutes", str(ui.Main_args_minutes))))

func _lap(stage: String) -> void:
	var now := Time.get_ticks_usec()
	var ms := (now - _lap_t) / 1000.0
	_lap_t = now
	Perf.notes["load_ms_%s_%s" % [level_name, stage]] = snappedf(ms, 1.0)
	print("[load]   %s: %.0f ms" % [stage, ms])

## Render the level for a few frames behind the loading screen so pipelines compile before play
## (Godot 4.4+ ubershaders already avoid blocking compiles; this front-loads the specialised variants).
## Capped at a few seconds of wall time: a hidden or covered window can hold each frame for seconds on macOS, and the
## loading screen must not sit at 90% for a minute because of it. Whatever is not warmed compiles on first sight.
func _warm_up() -> void:
	var cam := player.camera
	var base := cam.transform
	var t0 := Time.get_ticks_msec()
	for i in 16:
		cam.transform = base.rotated_local(Vector3.UP, TAU * i / 16.0)
		ui.set_loading_progress(0.9 + 0.1 * (i + 1) / 16.0)
		await get_tree().process_frame
		if Time.get_ticks_msec() - t0 > 3000:
			print("[load]   warm_up cut short after %d of 16 views" % (i + 1))
			break
	cam.transform = base

# ---------------------------------------------------------------- benchmark (§22)
var _bench: Node

## Compare render settings without touching the player's saved ones.
func _render_overrides() -> void:
	if args.has("upscaler"):
		Settings.values.upscaler = args.upscaler
	if args.has("scale"):
		Settings.values.render_scale = float(args.scale)
		Settings.values.render_auto = false
	if args.has("quality"):
		Settings.values.quality = int(args.quality)
	if args.has("fps"):
		Settings.values.fps_mode = int(args.fps)
	if args.has("vsync"):
		Settings.values.vsync = args.vsync == "1"
	Settings.apply_window()

func _start_benchmark(minutes: float) -> void:
	Settings.apply_graphics(get_viewport(), world.env)
	_bench = preload("res://scripts/tests/BenchRun.gd").new()
	add_child(_bench)
	_bench.begin(world, player, listener, minutes, args.get("out", ""))
	_bench.finished.connect(func(report):
		ui.show_bench_result(report)
		if args.has("test"):
			get_tree().quit())

func _run_test(name: String) -> void:
	match name:
		"shots":
			await preload("res://scripts/tests/Shots.gd").new().run(self, args)
			get_tree().quit()
		"walk":
			await preload("res://scripts/tests/WalkTest.gd").new().run(self, args)
			get_tree().quit()
		"ai":
			await preload("res://scripts/tests/AITest.gd").new().run(self, args)
			get_tree().quit()
		"bench":
			await start_level("bench")
		"load":
			await start_level(args.get("level", "wrenfield"))
			await get_tree().create_timer(0.3).timeout
			print("[load] lights: %d omni, %d spot, %d directional" % [world.find_children("*", "OmniLight3D", true, false).size(), world.find_children("*", "SpotLight3D", true, false).size(), world.find_children("*", "DirectionalLight3D", true, false).size()])
			print("[load] player at %s, room %s, on floor %s, flags %d" % [player.global_position, world.room_at(player.global_position + Vector3(0, 0.5, 0)), player.is_on_floor(), Story.flags.size()])
			get_tree().quit()
		"story":
			await preload("res://scripts/tests/StoryTest.gd").new().run(self, args)
			get_tree().quit()
		"feel":
			await preload("res://scripts/tests/FeelTest.gd").new().run(self, args)
			get_tree().quit()
		"map":
			await preload("res://scripts/tests/MapScan.gd").new().run(self, args)
			get_tree().quit()
		"clear":
			await preload("res://scripts/tests/ClearTest.gd").new().run(self, args)
			get_tree().quit()
		"ui":
			await preload("res://scripts/tests/UITest.gd").new().run(self, args)
			get_tree().quit()
		"layout":
			await preload("res://scripts/tests/LayoutAudit.gd").new().run(self, args)
			get_tree().quit()
		"props":
			await preload("res://scripts/tests/PropSheet.gd").new().run(self, args)
			get_tree().quit()
		"art":
			await preload("res://scripts/tests/ArtShots.gd").new().run(self, args)
			get_tree().quit()
		"soak":
			await preload("res://scripts/tests/Soak.gd").new().run(self, args)
			get_tree().quit()
		_:
			push_error("unknown test " + name)
			get_tree().quit(1)
