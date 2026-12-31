extends UIScreen
## The inventory, from Game.inventory: a shelf of items on the left (filtered by category, Q/E), the chosen one turning
## slowly in a lamp-lit box on the right with its name, description and what can be done with it. Only bag supplies can
## be thrown away, and that asks first.

const CATS := [["all", "全部"], ["heal", "补给"], ["weapon", "武器"], ["key", "钥匙"], ["doc", "文件"]]

var _cat := "all"
var _cat_btns := {}
var _grid: GridContainer
var _name: Label
var _desc: Label
var _count: Label
var _act: HBoxContainer
var _bag: Label
var _view: SubViewport
var _holder: Node3D
var _cam: Camera3D
var _glyph: Label
var _sel := ""

func build() -> void:
	add_child(UITheme.full(UITheme.surface(0, Color(1, 1, 1, 0.96), 0.7)))
	var outer := HBoxContainer.new()
	outer.anchor_left = 0.05; outer.anchor_right = 0.95; outer.anchor_top = 0.07; outer.anchor_bottom = 0.93
	outer.add_theme_constant_override("separation", 40)
	add_child(outer)
	var left := VBoxContainer.new()
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.add_theme_constant_override("separation", 14)
	outer.add_child(left)
	left.add_child(UITheme.label("Inventory", 52, UITheme.CREAM, "display"))
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 4)
	left.add_child(tabs)
	for c in CATS:
		var id: String = c[0]
		var b := UITheme.button(c[1], func(): _set_cat(id), 18)
		b.flat = true
		b.custom_minimum_size.x = 84
		tabs.add_child(b)
		_cat_btns[id] = b
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	left.add_child(scroll)
	_grid = GridContainer.new()
	_grid.columns = 4
	_grid.add_theme_constant_override("h_separation", 10)
	_grid.add_theme_constant_override("v_separation", 10)
	scroll.add_child(_grid)
	_bag = UITheme.label("", 16, UITheme.FAINT, "mono")
	left.add_child(_bag)
	left.add_child(UITheme.button("返回", func(): ui.back()))
	# the item, on a dark plinth under one lamp
	var right := VBoxContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.size_flags_stretch_ratio = 1.1
	right.add_theme_constant_override("separation", 12)
	outer.add_child(right)
	var box := Control.new()
	box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	box.custom_minimum_size.y = 260
	right.add_child(box)
	var svc := SubViewportContainer.new()
	svc.stretch = true
	UITheme.full(svc)
	svc.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.add_child(svc)
	_view = SubViewport.new()
	_view.own_world_3d = true
	_view.transparent_bg = true
	_view.msaa_3d = Viewport.MSAA_4X
	svc.add_child(_view)
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_CLEAR_COLOR
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color(0.5, 0.45, 0.4)
	env.environment.ambient_light_energy = 0.35
	env.environment.tonemap_mode = Environment.TONE_MAPPER_AGX
	_view.add_child(env)
	var lamp := DirectionalLight3D.new()
	lamp.light_color = Color(1.0, 0.82, 0.6)
	lamp.light_energy = 1.6
	lamp.rotation_degrees = Vector3(-45, 30, 0)
	_view.add_child(lamp)
	var rim := DirectionalLight3D.new()
	rim.light_color = Color(0.55, 0.65, 0.85)
	rim.light_energy = 0.5
	rim.rotation_degrees = Vector3(-20, 200, 0)
	_view.add_child(rim)
	_holder = Node3D.new()
	_view.add_child(_holder)
	_cam = Camera3D.new()
	_cam.fov = 30
	_view.add_child(_cam)
	_glyph = UITheme.label("", 120, UITheme.BRASS_DIM, "display")
	UITheme.full(_glyph)
	_glyph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_glyph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	box.add_child(_glyph)
	_name = UITheme.label("", 36, UITheme.CREAM, "display")
	right.add_child(_name)
	_count = UITheme.label("", 16, UITheme.FAINT, "mono")
	right.add_child(_count)
	_desc = UITheme.para("", 19, UITheme.DIM, "serif")
	right.add_child(_desc)
	_act = HBoxContainer.new()
	_act.add_theme_constant_override("separation", 12)
	right.add_child(_act)

func on_open(_args: Dictionary) -> void:
	_refresh()

func on_page(dir: int) -> void:
	var i := 0
	for k in CATS.size():
		if CATS[k][0] == _cat:
			i = k
	_set_cat(CATS[(i + dir + CATS.size()) % CATS.size()][0])
	UISfx.play("move")

func focus_default() -> void:
	if _grid.get_child_count() > 0:
		_grid.get_child(0).grab_focus.call_deferred()
	else:
		_cat_btns[_cat].grab_focus.call_deferred()

func _set_cat(id: String) -> void:
	_cat = id
	_refresh()
	focus_default()

func _kind(id: String) -> String:
	var k: String = Game.ITEMS.get(id, {}).get("kind", "")
	return "heal" if k in ["heal", "supply", "ammo"] else k

func _refresh() -> void:
	for k in _cat_btns:
		_cat_btns[k].add_theme_color_override("font_color", UITheme.BRASS if k == _cat else UITheme.DIM)
	for c in _grid.get_children():
		_grid.remove_child(c)
		c.queue_free()
	var first := ""
	for it in Game.inventory:
		if not Game.ITEMS.has(it.id) or (_cat != "all" and _kind(it.id) != _cat):
			continue
		_grid.add_child(_cell(it))
		if first == "":
			first = it.id
	if not _sel_visible():
		_sel = first
	_show(_sel)
	_bag.text = "背包　%d / %d　　（钥匙、武器和文件不占格子）" % [Game.bag_used(), Game.BAG_SLOTS]

func _sel_visible() -> bool:
	for it in Game.inventory:
		if it.id == _sel and (_cat == "all" or _kind(it.id) == _cat):
			return true
	return false

func _cell(it: Dictionary) -> Button:
	var id: String = it.id
	var b := Button.new()
	b.custom_minimum_size = Vector2(120, 120)
	b.focus_mode = Control.FOCUS_ALL
	b.clip_contents = true
	b.tooltip_text = Game.ITEMS[id].name
	var v := VBoxContainer.new()
	UITheme.full(v)
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.add_child(v)
	var g := UITheme.label(Game.ITEMS[id].get("icon", "?"), 40, UITheme.BRASS_DIM, "display")
	g.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(g)
	var n := UITheme.label(Game.ITEMS[id].name, 15, UITheme.CREAM, "serif")
	n.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	n.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	v.add_child(n)
	if int(it.n) > 1:
		var c := UITheme.label("×%d" % it.n, 14, UITheme.DIM, "mono")
		c.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(c)
	for c in v.get_children():
		c.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.focus_entered.connect(func(): _show(id); UISfx.play("move"))
	b.mouse_entered.connect(func(): b.grab_focus())
	b.pressed.connect(func(): _primary(id))
	return b

func _show(id: String) -> void:
	_sel = id
	for c in _act.get_children():
		c.queue_free()
	for c in _holder.get_children():
		c.queue_free()
	if id == "" or not Game.ITEMS.has(id):
		_name.text = "空"
		_count.text = ""
		_desc.text = "这一类里还没有东西。"
		_glyph.text = ""
		return
	var d: Dictionary = Game.ITEMS[id]
	_name.text = d.name
	_count.text = "数量 %d" % Game.count(id) if Game.count(id) > 1 else ""
	if id == "shotgun":
		_count.text = "已装填 %d / %d" % [Game.mag, Game.mag_size]
	_desc.text = d.desc
	_glyph.text = "" if _model(id) else d.get("icon", "")
	match _kind(id):
		"heal":
			if d.has("heal"):
				_act.add_child(UITheme.button("使用", func(): _primary(id), 19))
		"weapon":
			_act.add_child(UITheme.button("放下" if Game.weapon == id else "装备", func(): _primary(id), 19))
		"doc":
			if Documents.DOCS.has(id):
				_act.add_child(UITheme.button("阅读", func(): _primary(id), 19))
	if Game.in_bag(id):
		_act.add_child(UITheme.button("丢弃", func(): _discard(id), 18))

## The pickup's own look from the level, if the level has one; otherwise the item's glyph.
func _model(id: String) -> bool:
	var dress = ui.world.get("dress") if ui.world else null
	if dress == null:
		return false
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new(); bm.size = Vector3(0.12, 0.06, 0.08); mi.mesh = bm
	var m := StandardMaterial3D.new(); m.albedo_color = Color(0.42, 0.34, 0.2); m.roughness = 0.8; mi.material_override = m
	_holder.add_child(mi)
	dress.pickup_look(id, mi, "")
	if mi.get_child_count() > 0 and mi.mesh == bm:
		mi.mesh = null
	var box := AABB()
	var any := false
	for n in [mi] + mi.find_children("*", "MeshInstance3D", true, false):
		var g := n as MeshInstance3D
		if g.mesh == null:
			continue
		g.layers = 1
		var a: AABB = _holder.global_transform.affine_inverse() * g.global_transform * g.get_aabb()
		box = a if not any else box.merge(a)
		any = true
	if not any:
		mi.queue_free()
		return false
	mi.position = -box.get_center()
	var r := maxf(box.size.length() * 0.5, 0.03)
	_cam.position = Vector3(0, r * 1.2, r * 3.6)
	_cam.look_at(Vector3.ZERO)
	return true

func _process(delta: float) -> void:
	if visible and _holder:
		_holder.rotate_y(delta * 0.5)

func _primary(id: String) -> void:
	match _kind(id):
		"heal":
			if not Game.ITEMS[id].has("heal"):
				return
			if Game.hp >= Game.max_hp - 1.0:
				ui.toast("现在不需要治疗。")
				return
			if Game.heal_item(id):
				ui.toast("使用了%s。" % Game.ITEMS[id].name)
				_refresh()
		"weapon":
			Game.set_weapon("none" if Game.weapon == id else id)
			_show(id)
		"doc":
			if Documents.DOCS.has(id):
				Documents.collect(id)
				ui.open("documents", {"id": id})

func _discard(id: String) -> void:
	ui.confirm("丢弃物品", "丢掉一个「%s」？丢掉就找不回来了。" % Game.ITEMS[id].name, "丢弃", func():
		Game.take(id, 1)
		_refresh(), true)
