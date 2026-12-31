extends RefCounted
## Plays the prologue and the five linear acts through the real interaction code (looking at things and pressing F), then
## checks the rules that break games: locks really lock, one-shots stay one-shot, a full bag never blocks a
## key item, and a save restores exactly what was saved. Writes <out>/godot-story.md.

var main: Node
var tree: SceneTree
var m: Manor
var p: Player
var checks := []

func ok(name: String, cond: bool, detail := "") -> void:
	checks.append({"name": name, "ok": cond, "detail": detail})
	print("[story] %s %s %s" % ["PASS" if cond else "FAIL", name, detail])

func frames(n := 3) -> void:
	for i in n:
		await tree.physics_frame

func wait(seconds: float) -> void:
	var t := 0.0
	while t < seconds:
		await tree.process_frame
		t += main.get_process_delta_time()

func look_at_point(at: Vector3) -> void:
	var to := at - p.camera.global_position
	p.cam_yaw = atan2(-to.x, -to.z)
	p.cam_pitch = clampf(atan2(to.y, Vector2(to.x, to.z).length()), -1.4, 1.4)
	await frames(2)

## Stands next to the thing and presses F exactly as the player would.
func use(id: String, offset := 0.8) -> bool:
	var it := {}
	for e in m.interactables:
		if e.get("id", "") == id:
			it = e
	if it.is_empty():
		return false
	await stand_near(it.pos, offset)
	await look_at_point(it.pos)
	var t := p.find_interact_target()
	if t.get("kind", "") != "item" or t.item.get("id", "") != id:
		print("[story]   target for %s was %s" % [id, t.get("item", {}).get("id", t.get("kind", "none"))])
		return false
	p._busy = 0.0
	p._interact()
	await wait(0.32)     # the hand has to get there
	return true

## Puts him on clear floor beside a point: the walk test already proves he can get there on foot.
func stand_near(at: Vector3, offset: float) -> void:
	var space := m.get_world_3d().direct_space_state
	var room: String = m.room_at(at + Vector3(0, 0.1, 0))
	var floor_y: float = m.rooms[room].aabb.position.y + 0.1 if room != "" else at.y
	for i in 24:
		var ang := TAU * i / 12.0
		var r := offset * (1.0 + 0.5 * int(i / 12))
		var c := Vector3(at.x + cos(ang) * r, floor_y, at.z + sin(ang) * r)
		if room != "" and m.room_at(c + Vector3(0, 0.3, 0)) != room:
			continue
		var q := PhysicsShapeQueryParameters3D.new()
		var cap := CapsuleShape3D.new(); cap.radius = 0.3; cap.height = 1.6
		q.shape = cap; q.transform = Transform3D(Basis.IDENTITY, c + Vector3(0, 0.9, 0))
		q.collision_mask = World.L_WORLD | ArtSlice.L_PROP
		if space.intersect_shape(q, 1).is_empty():
			p.place(Transform3D(Basis.IDENTITY, c))
			m.set_player_room(room)
			await frames(3)
			return
	p.place(Transform3D(Basis.IDENTITY, Vector3(at.x, floor_y, at.z)))
	await frames(3)

func door_test(id: String) -> Door:
	return m._door(id)

func press_door(id: String) -> void:
	var d := door_test(id)
	await stand_door(d)
	await look_at_point(d.global_position + Vector3(0, 1.1, 0))
	p._busy = 0.0
	p._interact()
	await wait(0.32)

func stand_door(d: Door) -> void:
	# on the side a player reaches it from: the door table lists that room first
	var from := ""
	for e in m.data.DOORS:
		if e.id == d.id:
			from = e.a
	var dir := d.global_basis.z
	var c: Vector3 = d.global_position + dir * 0.9 + Vector3(0, 0.05, 0)
	if m.room_at(c + Vector3(0, 0.3, 0)) != from:
		c = d.global_position - dir * 0.9 + Vector3(0, 0.05, 0)
	p.place(Transform3D(Basis.IDENTITY, c))
	m.set_player_room(m.room_at(c + Vector3(0, 0.3, 0)))
	await frames(3)

func run(p_main: Node, args: Dictionary) -> void:
	main = p_main
	tree = main.get_tree()
	await main.start_level("manor")
	m = main.world
	p = main.player
	while not m.nav_ready:
		await tree.process_frame
	# ---- prologue
	ok("new game starts empty-handed", Game.inventory.is_empty() and Game.weapon == "none")
	ok("Listener is not in the world yet", main.listener.process_mode == Node.PROCESS_MODE_DISABLED)
	await wait(11.5)
	ok("controls return after the crash", p.controls_enabled)
	ok("first objective set", Story.objective != "", Story.objective)
	ok("glove box gives the flashlight", await use("car_flashlight") and Game.has("flashlight"))
	ok("trunk gives one bandage", await use("car_bandage") and Game.count("bandage") == 1)
	ok("phone can be checked", await use("car_phone") and Story.flag("prologue.phone"))
	ok("engine can be tried", await use("car_engine") and Story.flag("prologue.engine"))
	await wait(0.6)
	ok("the house is revealed", Story.fired.has("SH02") and "避雨" in Story.objective, Story.objective)
	# ---- act one: the house
	await stand_near(m.P("G02", 2.5, 2.0, 0.05), 0.2)
	m.set_player_room("G02")
	await wait(2.8)
	ok("entering the house sets the first goal", Story.fired.has("SH03") and "电话" in Story.objective, Story.objective)
	ok("no key: the service door behind the dining room stays shut", await _locked_stays("D08"))
	ok("the music salon door is jammed, and says so", await _locked_stays("D04") and "胀死" in str(door_test("D04").locked_lines))
	ok("the first floor is locked at the top of the main stair", await _locked_stays("D27"))
	await stand_near(m.P("G07", 2.5, 1.5, 0.05), 0.2)
	ok("tape plays", await use("g07_tape_i"))
	await wait(9.0)
	ok("tape marks the story flag", Story.flag("story.radioMessageHeard") and "录音" in Story.objective, Story.objective)
	await wait(4.5)
	ok("S01 knocks fired once", Story.fired.has("S01"))
	ok("service key from the drawer", await use("g07_key") and Game.has("house_service_key"))
	ok("act one ends pointing at the service wing", Story.fired.has("CH1_DONE") and "仆人区" in Story.objective, Story.objective)
	ok("ribbon pickup", await use("g07_ribbon") and Game.count("ribbon") == 1)
	ok("fire poker pickup equips it", await use("g04_poker") and Game.weapon == "fire_poker")
	ok("library map", await use("g17_map") and Game.has("map_fragment_ground"))
	for b in ["a", "b", "c"]:
		await use("g17_book_%s_i" % b, 0.7)
	ok("three brass books open the hidden door", Story.unlocked.has("library_books_puzzle"), str(Story.unlocked.keys()))
	ok("the map room cannot be used to skip the service key", not door_test("D19").locked_lines.is_empty())
	# S02 chair: second dining visit after examining something
	await stand_near(m.P("G06", 6.5, 2.0, 0.05), 0.2)
	m.set_player_room("G06")
	await wait(0.3)
	m.set_player_room("G03")
	await use("g03_clock_i")
	await stand_near(m.P("G06", 6.5, 2.0, 0.05), 0.2)
	var chair_z := m._chair.position.z
	m.current_room = ""
	m.set_player_room("G06")
	await wait(2.6)
	ok("S02 chair moves on a later visit", Story.fired.has("S02") and absf(m._chair.position.z - chair_z) > 0.08, "moved %.2f m" % absf(m._chair.position.z - chair_z))
	# ---- act two: below stairs
	await press_door("D08")
	ok("the service key opens the way into the service wing", door_test("D08").is_open())
	ok("kitchen log needs and uses the key", await use("g10_log") and Story.flag("kitchen.investigated"))
	await stand_near(m.P("G06", 6.5, 2.0, 0.05), 0.2)
	m.current_room = ""
	m.set_player_room("G06")
	await wait(9.0)
	ok("S03 phone rings after the kitchen", Story.flag("s03.rang"))
	ok("S03 phone can be answered", await use("g06_phone"))
	await wait(6.0)
	ok("bolt cutters lie beside the wardrobe", await use("g14_cutters") and Game.has("bolt_cutters") and "铁链" in Story.objective, Story.objective)
	ok("the wardrobe can be hidden in before anything happens", await use("g14_wardrobe", 1.0) and p.hiding)
	ok("nothing in it yet", not Game.has("upstairs_key"))
	p._interact()
	await frames(4)
	ok("he climbs back out", not p.hiding)
	ok("the back stair is bolted from the other side", await _locked_stays("D26"))
	await stand_near(m.P("G11", 2.0, 2.0, 0.05), 0.2)
	m.set_player_room("G11")
	await wait(9.0)
	ok("the speaking tube says it again: the basement", Story.flag("ch2.done") and "地下室" in Story.objective, Story.objective)
	ok("T2 ribbon", await use("g13_ribbon") and Game.count("ribbon") == 2)
	# ---- full bag rule
	var kept: Array = Game.inventory.duplicate(true)
	while Game.bag_used() < Game.BAG_SLOTS:
		Game.add_item("herb")
	var full_ok := Game.can_take("house_service_key") and Game.can_take("pipe_wrench") and not Game.can_take("herb")
	ok("a full bag refuses a herb but still takes key items", full_ok, "bag %d/%d" % [Game.bag_used(), Game.BAG_SLOTS])
	Game.inventory = kept
	Game.inventory_changed.emit()
	# ---- save
	var before_ribbons := Game.count("ribbon")
	await stand_near(m.P("G13", 2.0, 1.5, 0.05), 0.2)
	m.save_at_typewriter()
	ok("saving spends one ribbon", Game.count("ribbon") == before_ribbons - 1 and Story.has_save())
	var saved_items: Array = Game.inventory.duplicate(true)
	var saved_flags: Dictionary = Story.flags.duplicate()
	var saved_taken: int = Story.taken.size()
	var saved_pos := p.global_position
	# ---- act three: the first encounter
	await press_door("D24")
	ok("the bolt cutters take the chain off", door_test("D24").is_open())
	await stand_near(m.P("B01", 3.0, 2.0, 0.05), 0.2)
	m.set_player_room("B01")
	await wait(0.5)
	ok("the coal store stands open from the cellar", door_test("D45").target > 0.5)
	var lis: Listener = main.listener
	await stand_near(m.P("B02", 5.0, 2.6, 0.05), 0.1)
	m.set_player_room("B02")
	await wait(1.0)
	ok("it is there, back turned, in the coal store", lis.visible and m.room_at(lis.global_position + Vector3(0, 0.5, 0)) == "B03")
	await wait(6.0)
	ok("his own noise starts the hunt", m._chasing and m._chase_kind == "basement" and lis.state == "hunt" and not lis.scripted, "state %s" % lis.state)
	ok("the way back up stands open", ["D44", "D24", "D11", "D13"].all(func(id): return door_test(id).target > 0.5))
	await use("g14_wardrobe", 1.0)
	ok("he gets into the wardrobe", p.hiding)
	ok("in the dark: Eleanor's first-floor key", Game.has("upstairs_key"))
	await frames(10)
	ok("hidden: it cannot see him", not lis._can_see_player())
	var closest := INF
	var w := 0.0
	while w < 45.0 and not Story.flag("ch3.done"):
		await tree.process_frame
		w += main.get_process_delta_time()
		closest = minf(closest, lis.global_position.distance_to(m.P("G14", 4.62, 3.0, 0.05)))
	ok("it follows him to the laundry and stands at the wardrobe", closest < 2.2, "closest %.1f m" % closest)
	ok("the first time it gives up", Story.flag("ch3.done") and not m._chasing and p.hiding, "%.0f s" % w)
	await wait(12.0)
	ok("it leaves by the boot room and prowls the service wing", lis.process_mode != Node.PROCESS_MODE_DISABLED and "G12" in lis.leash, str(lis.leash))
	p._interact()
	await frames(4)
	# ---- act four: the first floor by the main stair
	ok("the key tag points to the guest room", "客房" in Story.objective, Story.objective)
	await press_door("D27")
	ok("the wardrobe key opens the first floor", door_test("D27").is_open())
	await stand_near(m.P("U02", 9.0, 1.1, 0.05), 0.2)
	m.set_player_room("U02")
	await wait(0.5)
	ok("upstairs it is only a sound below", lis.process_mode == Node.PROCESS_MODE_DISABLED)
	ok("Thomas Bell's shotgun on the landing table", await use("u02_shotgun") and Game.weapon == "shotgun")
	ok("shells beside it", await use("u02_shells") and Game.count("shell") >= 4)
	await stand_near(m.P("U04", 2.0, 1.5, 0.05), 0.2)
	m.set_player_room("U04")
	await wait(5.6)
	ok("it comes up the main stair after him", m._chasing and m._chase_kind == "upstairs" and lis.visible and not lis.scripted)
	await wait(3.6)
	ok("by the stair, not through a wall", m.room_at(lis.global_position + Vector3(0, 0.5, 0)) in ["G08", "U01", "U02", "U04"], m.room_at(lis.global_position + Vector3(0, 0.5, 0)))
	ok("under the bed", await use("u04_bed", 0.9) and p.hiding)
	w = 0.0
	closest = INF
	while w < 45.0 and not Story.flag("ch4.done"):
		await tree.process_frame
		w += main.get_process_delta_time()
		closest = minf(closest, lis.global_position.distance_to(m.P("U04", 3.8, 3.4, 0.05)))
	ok("it searches beside the bed and leaves", Story.flag("ch4.done") and closest < 2.6, "closest %.1f m after %.0f s" % [closest, w])
	await wait(3.0)
	ok("the note under the slats sends him back to the wardrobe", Game.has("eleanor_note") and "背板" in Story.objective, Story.objective)
	p._interact()
	await frames(4)
	# ---- act five: the wardrobe fails
	ok("the first floor stays open for the way back", door_test("D27").locked_lines.is_empty())
	ok("the wardrobe now offers its back panel", m.interactables.any(func(e): return e.get("id", "") == "g14_wardrobe" and "背板" in e.prompt))
	await use("g14_wardrobe", 1.0)
	ok("the boiler room key behind the panel", Game.has("boiler_room_key") and not p.hiding)
	await use("g14_wardrobe", 1.0)
	ok("he hides in the wardrobe again", p.hiding)
	var hp0 := Game.hp
	w = 0.0
	while w < 25.0 and p.hiding:
		await tree.process_frame
		w += main.get_process_delta_time()
	ok("it comes back through the boot room and tears the wardrobe open", m._chase_kind == "final" and not p.hiding and Game.hp < hp0, "hp %.0f after %.0f s" % [Game.hp, w])
	lis.take_hit(100.0, lis.global_position + Vector3(0, 1.3, 0), Vector3.FORWARD, "spine_03")
	await wait(1.5)
	ok("hurt badly enough, it breaks off and flees below", Story.flag("ch5.done") and not m._chasing and "锅炉房" in Story.objective, Story.objective)
	await press_door("D46")
	ok("the boiler room key opens the boiler room", door_test("D46").is_open())
	# ---- load: nothing replays, nothing returns, nothing re-locks
	await main.start_level("manor_load")
	m = main.world; p = main.player
	await frames(5)
	ok("load restores position", p.global_position.distance_to(saved_pos) < 0.3, "%.2f m off" % p.global_position.distance_to(saved_pos))
	ok("load restores the inventory", JSON.stringify(Game.inventory) == JSON.stringify(saved_items))
	ok("load restores story flags", JSON.stringify(Story.flags) == JSON.stringify(saved_flags))
	ok("load keeps taken items taken", Story.taken.size() == saved_taken and m.interactables.filter(func(e): return e.get("id", "") == "g07_key").is_empty())
	ok("load keeps locks open", m._door("D08").locked_lines.is_empty())
	ok("load keeps the first floor locked and the hunt unplayed", not door_test("D27").locked_lines.is_empty() and not m._chasing and not Story.fired.has("C3_CHASE"))
	ok("load: it is not in the house yet", main.listener.process_mode == Node.PROCESS_MODE_DISABLED)
	var fails := checks.filter(func(c): return not c.ok)
	var md := ["# Story flow test (prologue to the boiler room key)", "", "%d checks, **%d failures**." % [checks.size(), fails.size()], "", "| Check | Result | Detail |", "|---|---|---|"]
	for c in checks:
		md.append("| %s | %s | %s |" % [c.name, "PASS" if c.ok else "FAIL", c.detail])
	var out: String = args.get("out", "user://")
	DirAccess.make_dir_recursive_absolute(out)
	var f := FileAccess.open(out.path_join("godot-story.md"), FileAccess.WRITE)
	f.store_string("\n".join(md))
	f.close()
	print("[story] %d checks, %d failures" % [checks.size(), fails.size()])

func _has_spot(id: String) -> bool:
	return m.interactables.any(func(e): return e.get("id", "") == id)

func _locked_stays(id: String) -> bool:
	await press_door(id)
	var d := door_test(id)
	return not d.is_open() and not d.locked_lines.is_empty()
