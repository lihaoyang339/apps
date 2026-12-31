extends UIScreen
## The map: an archival blueprint of the floor he is on, drawn from the level's own rooms. Rooms he has been in are
## inked and named, rooms next to them are pencilled outlines, the rest is blank paper. Doors still locked are marked.
## Q/E changes floor.

const FLOOR_NAMES := {-1: "地下室", 0: "一层", 1: "二层", 2: "阁楼"}

var _floor := 0
var _floors: Array = []
var _canvas: Control
var _title: Label
var _room: Label
var _obj: Label

func build() -> void:
	add_child(UITheme.full(UITheme.surface(3, Color.WHITE, 0.5)))
	var outer := HBoxContainer.new()
	outer.anchor_left = 0.04; outer.anchor_right = 0.96; outer.anchor_top = 0.06; outer.anchor_bottom = 0.94
	outer.add_theme_constant_override("separation", 30)
	add_child(outer)
	_canvas = Control.new()
	_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_canvas.size_flags_stretch_ratio = 3.0
	_canvas.clip_contents = true
	_canvas.draw.connect(_draw_map)
	outer.add_child(_canvas)
	var side := VBoxContainer.new()
	side.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	side.add_theme_constant_override("separation", 12)
	outer.add_child(side)
	_title = UITheme.label("", 46, UITheme.PAPER_INK, "display")
	side.add_child(_title)
	side.add_child(UITheme.label("Q / E　切换楼层", 15, UITheme.PAPER_FADED, "mono"))
	var g := Control.new(); g.custom_minimum_size.y = 14
	side.add_child(g)
	side.add_child(UITheme.label("当前位置", 15, UITheme.PAPER_FADED, "serif"))
	_room = UITheme.label("", 24, UITheme.PAPER_INK, "serif")
	side.add_child(_room)
	side.add_child(UITheme.label("目标", 15, UITheme.PAPER_FADED, "serif"))
	_obj = UITheme.para("", 18, UITheme.PAPER_INK, "serif")
	side.add_child(_obj)
	var g2 := Control.new(); g2.custom_minimum_size.y = 14
	side.add_child(g2)
	side.add_child(UITheme.para("■ 去过的房间\n□ 相邻、还没进去过\n✕ 锁着的门\n▲ 你", 16, UITheme.PAPER_FADED, "serif"))
	var fill := Control.new(); fill.size_flags_vertical = Control.SIZE_EXPAND_FILL
	side.add_child(fill)
	var floors := HBoxContainer.new()
	floors.add_theme_constant_override("separation", 6)
	side.add_child(floors)
	for d in [-1, 1]:
		var dir: int = d
		var b := UITheme.button("上一层" if d > 0 else "下一层", func(): on_page(dir), 17)
		b.add_theme_color_override("font_color", UITheme.PAPER_INK)
		floors.add_child(b)
	var back := UITheme.button("返回", func(): ui.back())
	back.add_theme_color_override("font_color", UITheme.PAPER_INK)
	side.add_child(back)

func on_open(args: Dictionary) -> void:
	_floors = []
	var w = ui.world
	if w == null or not "rooms" in w:
		_title.text = "没有地图"
		return
	for id in w.rooms:
		var lv := int(w.rooms[id].level)
		if not lv in _floors:
			_floors.append(lv)
	_floors.sort()
	if not args.get("returning", false):
		var here: String = w.current_room if "current_room" in w else ""
		_floor = int(w.rooms[here].level) if w.rooms.has(here) else 0
	_update()

func on_page(dir: int) -> void:
	if _floors.is_empty():
		return
	var i := maxi(0, _floors.find(_floor))
	_floor = _floors[clampi(i + dir, 0, _floors.size() - 1)]
	UISfx.play("move")
	_update()

func _update() -> void:
	_title.text = FLOOR_NAMES.get(_floor, "%d 层" % _floor)
	var w = ui.world
	var here: String = w.current_room if w and "current_room" in w else ""
	_room.text = w.rooms[here].name if w and w.rooms.has(here) else "—"
	_obj.text = Story.objective if Story.objective != "" else "—"
	_canvas.queue_redraw()

func _known(id: String) -> int:
	# 2 = been there, 1 = next to somewhere he has been, 0 = unknown
	if Story.explored.has(id):
		return 2
	for n in ui.world.rooms[id].get("neighbors", []):
		if Story.explored.has(n):
			return 1
	return 0

func _draw_map() -> void:
	var w = ui.world
	if w == null or not "rooms" in w:
		return
	var ids := []
	var bounds := Rect2()
	var first := true
	for id in w.rooms:
		var r: Dictionary = w.rooms[id]
		if int(r.level) != _floor or r.kind == "outdoor":
			continue
		var a: AABB = r.aabb
		var rect := Rect2(a.position.x, a.position.z, a.size.x, a.size.z)
		bounds = rect if first else bounds.merge(rect)
		first = false
		ids.append(id)
	if ids.is_empty():
		return
	var area := _canvas.size - Vector2(40, 40)
	var k := minf(area.x / maxf(bounds.size.x, 1.0), area.y / maxf(bounds.size.y, 1.0))
	var off := Vector2(20, 20) + (area - bounds.size * k) * 0.5 - bounds.position * k
	var to := func(x: float, z: float) -> Vector2: return Vector2(x, z) * k + off
	var ink := UITheme.PAPER_INK
	var font := UITheme.font("serif")
	for id in ids:
		var r: Dictionary = w.rooms[id]
		var known := _known(id)
		if known == 0:
			continue
		var a: AABB = r.aabb
		var p0: Vector2 = to.call(a.position.x, a.position.z)
		var rect := Rect2(p0, Vector2(a.size.x, a.size.z) * k)
		if known == 2:
			_canvas.draw_rect(rect, Color(ink.r, ink.g, ink.b, 0.16 if id != w.current_room else 0.3))
			_canvas.draw_rect(rect, Color(ink.r, ink.g, ink.b, 0.85), false, 2.0)
			var fs := clampi(int(k * 0.55), 11, 18)
			var name: String = r.name
			var tw := font.get_string_size(name, HORIZONTAL_ALIGNMENT_LEFT, -1, fs).x
			if tw < rect.size.x - 6 and rect.size.y > fs + 4:
				_canvas.draw_string(font, rect.get_center() + Vector2(-tw * 0.5, fs * 0.35), name, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, ink)
		else:
			_canvas.draw_rect(rect, Color(ink.r, ink.g, ink.b, 0.35), false, 1.0)
	# doors that are still locked, where he could know about them
	if "doors" in w:
		for d in w.doors:
			if not is_instance_valid(d) or not d.has_meta("lock") or Story.unlocked.has(d.get_meta("lock")):
				continue
			var at: Vector3 = d.global_position
			var room: String = w.room_at(at + Vector3(0, 0.5, 0)) if w.has_method("room_at") else ""
			if room == "" or not w.rooms.has(room) or int(w.rooms[room].level) != _floor or _known(room) == 0:
				continue
			var c: Vector2 = to.call(at.x, at.z)
			var s := 5.0
			_canvas.draw_line(c - Vector2(s, s), c + Vector2(s, s), UITheme.DANGER, 2.5)
			_canvas.draw_line(c - Vector2(s, -s), c + Vector2(s, -s), UITheme.DANGER, 2.5)
	# him, pointing the way he is looking
	var p = ui.player
	if p and is_instance_valid(p) and w.rooms.has(w.current_room) and int(w.rooms[w.current_room].level) == _floor:
		var c: Vector2 = to.call(p.global_position.x, p.global_position.z)
		var f3: Vector3 = -p.camera.global_basis.z
		var f := Vector2(f3.x, f3.z).normalized() if Vector2(f3.x, f3.z).length() > 0.01 else Vector2(0, -1)
		var side := Vector2(-f.y, f.x)
		_canvas.draw_colored_polygon(PackedVector2Array([c + f * 12.0, c - f * 7.0 + side * 7.0, c - f * 7.0 - side * 7.0]), UITheme.BURGUNDY)
