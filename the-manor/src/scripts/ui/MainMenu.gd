extends UIScreen
## The title page, over the house itself (Main puts the foyer behind it, the camera drifting). Set in type on the left
## third: the title, then the entries. CONTINUE carries the newest save's chapter, place and time under it.

var _continue: MenuItem
var _extras: MenuItem
var _latest := {}

func _init() -> void:
	pauses_game = false
	dims_game = false

func build() -> void:
	add_child(UITheme.full(UITheme.surface(2, Color(0.55, 0.5, 0.48, 1.0), 0.9)))
	# a shadow down the left so type stays readable whatever the room behind is doing
	var shade := UITheme.full(ColorRect.new())
	shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sm := ShaderMaterial.new(); var sh := Shader.new()
	sh.code = "shader_type canvas_item; void fragment(){ float a = smoothstep(0.62, 0.0, UV.x) * 0.86 + smoothstep(0.55, 1.0, UV.y) * 0.35; COLOR = vec4(0.03, 0.022, 0.018, clamp(a, 0.0, 0.92)); }"
	sm.shader = sh
	shade.material = sm
	add_child(shade)
	var col := VBoxContainer.new()
	col.anchor_left = 0.07; col.anchor_right = 0.5; col.anchor_top = 0.1; col.anchor_bottom = 0.94
	col.add_theme_constant_override("separation", 0)
	add_child(col)
	var title := UITheme.label("The Hollow Signal", 84, UITheme.CREAM, "display")
	col.add_child(title)
	var sub := UITheme.label("空 洞 信 号　·　Wrenfield Manor, 1978", 20, UITheme.DIM, "serif")
	col.add_child(sub)
	var gap := Control.new(); gap.custom_minimum_size = Vector2(0, 54); gap.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(gap)
	_continue = MenuItem.new("Continue", "继续游戏")
	_continue.pressed.connect(_on_continue)
	col.add_child(_continue)
	var ng := MenuItem.new("New Game", "新游戏")
	ng.pressed.connect(func(): ui.open("new_game"))
	col.add_child(ng)
	var lg := MenuItem.new("Load Game", "读取进度")
	lg.pressed.connect(func(): ui.open("slots", {"mode": "load"}))
	col.add_child(lg)
	var op := MenuItem.new("Options", "设置")
	op.pressed.connect(func(): ui.open("options"))
	col.add_child(op)
	_extras = MenuItem.new("Extras", "额外内容")
	_extras.pressed.connect(func(): ui.open("extras"))
	col.add_child(_extras)
	var q := MenuItem.new("Quit Game", "退出游戏")
	q.pressed.connect(func(): ui.confirm("退出游戏", "要关闭 The Hollow Signal 吗？", "退出", func(): ui.quit_requested.emit()))
	col.add_child(q)
	var gap2 := Control.new(); gap2.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(gap2)
	var hint := UITheme.label("↑ ↓  选择　　Enter  确认　　Esc  返回", 14, UITheme.FAINT, "mono")
	col.add_child(hint)

func on_open(_args: Dictionary) -> void:
	_latest = Story.latest()
	_continue.set_enabled(not _latest.is_empty())
	var s: Label = _continue.get_child(0).get_child(1)
	if _latest.is_empty():
		s.text = "继续游戏 · 还没有存档"
	else:
		s.text = "继续游戏 · %s · %s · %s" % [_latest.chapter, _latest.location if _latest.location != "" else "—", UITheme.format_time(_latest.playtime)]

func _on_continue() -> void:
	if _latest.is_empty():
		return
	Story.save_path = _latest.path
	ui.start_requested.emit("manor_load")

