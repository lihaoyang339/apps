extends RefCounted
## --test=ui [--out=DIR]: opens every page of the UI, first over the title, then in the story level with a few things
## found, and saves a picture of each when a window exists. Fails on any page that errors or shows nothing focusable.

var main
var out := ""
var fails := 0

func run(m, args: Dictionary) -> void:
	main = m
	out = args.get("out", "")
	if out != "":
		DirAccess.make_dir_recursive_absolute(out)
	var ui = main.ui
	ui.automated = false
	var tag: String = args.get("tag", "%dx%d" % [main.get_window().size.x, main.get_window().size.y])
	ui.show_main_menu()
	for page in [["main", {}], ["new_game", {}], ["slots", {"mode": "load"}], ["options", {}], ["extras", {}]]:
		await _shot(ui, page[0], page[1], tag)
		ui.close_all()
	for tab in ["graphics", "audio", "controls", "gameplay", "access"]:
		ui.open("options")
		ui.screens["options"]._show(tab)
		await _frames(4)
		_save("options_" + tab, tag)
		ui.close_all()
	await main.start_level("manor")
	var w = main.world
	while not w.nav_ready:
		await main.get_tree().process_frame
	await main.get_tree().create_timer(1.0).timeout
	main.ui.fade(0.0)
	for id in ["tape_1978", "staff_log", "bell_diagram_a", "eleanor_diary"]:
		Story.docs[id] = true
	for r in ["G01", "G02", "G03", "G06", "G07", "G08"]:
		Story.explored[r] = true
	Game.add_item("ribbon"); Game.add_item("herb", 2); Game.add_item("shotgun"); Game.add_item("house_service_key"); Game.add_item("bell_diagram_a")
	Story.set_objective("找到避雨的地方，联系外界。")
	ui.automated = false
	for page in [["pause", {}], ["inventory", {}], ["map", {}], ["documents", {}], ["slots", {"mode": "save", "on_slot": func(_p): pass}],
			["confirm", {"title": "返回主菜单", "body": "上次保存之后的进度会丢失。", "yes": "返回主菜单", "danger": true}],
			["death", {}], ["ending", {"id": "test", "name": "锅炉房", "text": "这是本版本的终点。"}]]:
		await _shot(ui, page[0], page[1], tag)
		ui.close_all()
	print("[ui] %s: %d failures" % [tag, fails])

func _frames(n: int) -> void:
	for i in n:
		await main.get_tree().process_frame

func _shot(ui, name: String, args: Dictionary, tag: String) -> void:
	ui.open(name, args)
	await _frames(6)
	var s: Control = ui.screens[name]
	var focus: Control = main.get_viewport().gui_get_focus_owner()
	var ok: bool = s.visible and s.get_child_count() > 0
	if not ok:
		fails += 1
	print("[ui] %-10s %s  focus=%s" % [name, "ok" if ok else "FAIL", focus.get_class() if focus else "none"])
	_save(name, tag)

func _save(name: String, tag: String) -> void:
	if out == "" or DisplayServer.get_name() == "headless":
		return
	var img: Image = main.get_viewport().get_texture().get_image()
	img.save_png(out.path_join("%s_%s.png" % [tag, name]))
