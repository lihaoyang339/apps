extends UIScreen
## He is dead. No Esc out of this page: the choices are the last save, another save, or the title.

var _retry: MenuItem
var _latest := {}
var _sub: Label

func build() -> void:
	var bg := UITheme.full(ColorRect.new()); bg.color = Color(0.03, 0.0, 0.0, 0.82)
	add_child(bg)
	var col := VBoxContainer.new()
	col.set_anchors_preset(Control.PRESET_CENTER)
	col.grow_horizontal = Control.GROW_DIRECTION_BOTH; col.grow_vertical = Control.GROW_DIRECTION_BOTH
	col.custom_minimum_size = Vector2(520, 0)
	col.add_theme_constant_override("separation", 4)
	add_child(col)
	var t := UITheme.label("You Died", 92, UITheme.DANGER.lightened(0.15), "display")
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	col.add_child(t)
	_sub = UITheme.label("", 18, UITheme.DIM, "serif")
	_sub.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	col.add_child(_sub)
	var gap := Control.new(); gap.custom_minimum_size.y = 40
	col.add_child(gap)
	_retry = MenuItem.new("Continue", "读取最近的存档", 32)
	_retry.pressed.connect(_reload)
	col.add_child(_retry)
	var lg := MenuItem.new("Load Game", "选择存档", 32)
	lg.pressed.connect(func(): ui.open("slots", {"mode": "load"}))
	col.add_child(lg)
	var mm := MenuItem.new("Main Menu", "返回主菜单", 32)
	mm.pressed.connect(func(): ui.close_all(); ui.menu_requested.emit())
	col.add_child(mm)

func on_open(_args: Dictionary) -> void:
	_latest = Story.latest()
	_retry.set_enabled(not _latest.is_empty())
	_sub.text = ("最近的记录：%s · %s" % [_latest.chapter, _latest.location]) if not _latest.is_empty() else "没有存档可以读取。"

func _reload() -> void:
	if _latest.is_empty():
		return
	Story.save_path = _latest.path
	ui.close_all()
	ui.start_requested.emit("manor_load")
