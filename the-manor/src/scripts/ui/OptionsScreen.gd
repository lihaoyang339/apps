extends UIScreen
## Options: six tabs (Q/E or click), each a column of rows. Every change applies at once and is saved by Settings; a
## new window size asks to be kept and reverts by itself after 15 seconds. Each tab can be put back to its defaults.

const TABS := [["display", "显示"], ["graphics", "画质"], ["audio", "声音"], ["controls", "操作"], ["gameplay", "游戏"], ["access", "辅助功能"]]
const TAB_KEYS := {
	"display": ["window_mode", "window_size", "vsync", "fps_mode", "brightness", "ui_scale"],
	"graphics": ["preset", "quality", "shadows", "ao", "volumetric", "bloom", "aa", "upscaler", "render_auto", "render_scale"],
	"audio": ["vol_master", "vol_music", "vol_sfx", "vol_ambience", "vol_voice", "vol_ui"],
	"controls": ["cam_sens_h", "cam_sens_v", "cam_sens_h_aim", "cam_sens_v_aim", "cam_invert_y", "cam_fov", "crouch_toggle", "aim_toggle"],
	"gameplay": ["difficulty", "subtitles", "subtitle_size", "subtitle_bg", "prompts", "hints", "cam_bob"],
	"access": ["ui_scale", "ui_contrast", "cam_shake", "screen_fx", "cam_motion", "cam_sway"],
}

var _tab := "display"
var _tab_btns := {}
var _list: VBoxContainer
var _scroll: ScrollContainer
var _hint: Label
var _waiting := ""            # action waiting for a new key
var _wait_btn: Button
var _revert_t := 0.0
var _revert := {}

func build() -> void:
	add_child(UITheme.full(UITheme.surface(2, Color(1, 1, 1, 0.97), 0.7)))
	var col := VBoxContainer.new()
	col.anchor_left = 0.06; col.anchor_right = 0.94; col.anchor_top = 0.07; col.anchor_bottom = 0.93
	col.add_theme_constant_override("separation", 16)
	add_child(col)
	col.add_child(UITheme.label("Options", 56, UITheme.CREAM, "display"))
	var tabs := HBoxContainer.new()
	tabs.add_theme_constant_override("separation", 6)
	col.add_child(tabs)
	var q := UITheme.label("Q", 15, UITheme.FAINT, "mono"); q.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	tabs.add_child(q)
	for t in TABS:
		var id: String = t[0]
		var b := UITheme.button(t[1], func(): _show(id), 20)
		b.flat = true
		b.custom_minimum_size.x = 120
		tabs.add_child(b)
		_tab_btns[id] = b
	var e := UITheme.label("E", 15, UITheme.FAINT, "mono"); e.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	tabs.add_child(e)
	_scroll = ScrollContainer.new()
	_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	col.add_child(_scroll)
	_list = VBoxContainer.new()
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_list.add_theme_constant_override("separation", 6)
	_scroll.add_child(_list)
	_hint = UITheme.label("", 16, UITheme.DIM, "serif")
	col.add_child(_hint)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 14)
	col.add_child(row)
	var back := UITheme.button("返回", func(): ui.back(), 19)
	back.custom_minimum_size.x = 150
	row.add_child(back)
	var reset := UITheme.button("恢复本页默认", _reset_tab, 18)
	row.add_child(reset)

func on_open(args: Dictionary) -> void:
	if not args.get("returning", false):
		_show(_tab)

func on_page(dir: int) -> void:
	if _waiting != "":
		return
	var i := 0
	for k in TABS.size():
		if TABS[k][0] == _tab:
			i = k
	_show(TABS[(i + dir + TABS.size()) % TABS.size()][0])
	UISfx.play("move")

func focus_default() -> void:
	_tab_btns[_tab].grab_focus.call_deferred()

func on_back() -> bool:
	if _waiting != "":
		_end_wait("")
		return true
	return false

func _show(id: String) -> void:
	_tab = id
	for k in _tab_btns:
		_tab_btns[k].add_theme_color_override("font_color", UITheme.BRASS if k == id else UITheme.DIM)
	for c in _list.get_children():
		c.queue_free()
	_hint.text = ""
	call("_tab_" + id)

# ---------------------------------------------------------------- tabs
func _tab_display() -> void:
	_option("显示模式", "window_mode", [["windowed", "窗口"], ["borderless", "无边框全屏"], ["fullscreen", "全屏"]], _window_changed)
	var sizes := [[Vector2i(0, 0), "自动（系统默认）"]]
	for r in Settings.resolutions():
		sizes.append([r, "%d × %d" % [r.x, r.y]])
	_option("窗口大小", "window_size", sizes, _window_changed, "仅窗口模式")
	_check("垂直同步", "vsync")
	_option("帧率上限", "fps_mode", [[60, "60"], [45, "45"], [30, "30"]])
	_slider("亮度", "brightness", 0.6, 1.6, 0.05, "%.2f", _regraphics)
	_option("界面缩放", "ui_scale", _scales())

func _tab_graphics() -> void:
	_option("画质预设", "preset", [["low", "低"], ["medium", "中"], ["high", "高"], ["custom", "自定义"]], _preset)
	_option("模型细节", "quality", [[0, "低"], [1, "中"], [2, "高"], [3, "极高"]], _regraphics)
	_option("阴影", "shadows", [[0, "低"], [1, "中"], [2, "高"], [3, "极高"]], _regraphics)
	_check("环境光遮蔽", "ao", _regraphics)
	_check("体积雾", "volumetric", _regraphics)
	_check("泛光", "bloom", _regraphics)
	_option("抗锯齿", "aa", [["off", "关"], ["fxaa", "FXAA"], ["taa", "TAA"]], _regraphics)
	var ups := []
	for i in Settings.UPSCALERS.size():
		ups.append([Settings.UPSCALERS[i], Settings.UPSCALER_NAMES[i]])
	_option("放大技术", "upscaler", ups, _regraphics, "MetalFX 空间是 M3 上的推荐值")
	_check("自动渲染分辨率", "render_auto", _regraphics, "按窗口大小保持约 170 万像素")
	_slider("渲染比例", "render_scale", 0.5, 1.0, 0.01, "%d%%", _regraphics, 100.0)

func _preset(v) -> void:
	if v != "custom":
		Settings.apply_preset(v)
	_regraphics(v)
	_show.call_deferred("graphics")

func _tab_audio() -> void:
	for e in [["主音量", "vol_master", "SFX"], ["音乐", "vol_music", "Music"], ["音效", "vol_sfx", "SFX"], ["环境声", "vol_ambience", "Ambience"],
			["语音", "vol_voice", "Voice"], ["界面", "vol_ui", "UI"]]:
		var bus: String = e[2]
		var s := _slider(e[0], e[1], 0.0, 1.0, 0.01, "%d", Callable(), 100.0)
		s.drag_ended.connect(func(_c): _test_sound(bus))

func _tab_controls() -> void:
	_slider("视角灵敏度（水平）", "cam_sens_h", 0.05, 0.6, 0.01, "%.2f")
	_slider("视角灵敏度（垂直）", "cam_sens_v", 0.05, 0.6, 0.01, "%.2f")
	_slider("瞄准灵敏度（水平）", "cam_sens_h_aim", 0.03, 0.4, 0.01, "%.2f")
	_slider("瞄准灵敏度（垂直）", "cam_sens_v_aim", 0.03, 0.4, 0.01, "%.2f")
	_check("反转 Y 轴", "cam_invert_y")
	_slider("视野", "cam_fov", 60.0, 90.0, 1.0, "%d°")
	_option("蹲下", "crouch_toggle", [[true, "切换"], [false, "按住"]])
	_option("瞄准", "aim_toggle", [[false, "按住"], [true, "切换"]])
	_heading("按键")
	for a in Settings.DEFAULT_BINDINGS:
		if a in Settings.UNBINDABLE:
			continue
		var action: String = a
		var b := UITheme.button(_keys(action), Callable(), 18)
		b.custom_minimum_size.x = 260
		b.pressed.connect(func(): _begin_wait(action, b))
		_row(Settings.DEFAULT_BINDINGS[a][0], b)
	_row("", UITheme.button("恢复默认按键", func(): ui.confirm("恢复默认按键", "所有按键回到默认设置。", "恢复", func(): Settings.reset_bindings(); _show("controls")), 18))

func _tab_gameplay() -> void:
	_option("难度", "difficulty", [["assisted", "辅助"], ["standard", "标准"], ["hardcore", "硬核"]], _set_difficulty, "立即生效于当前游戏")
	_check("字幕", "subtitles")
	_slider("字幕大小", "subtitle_size", 0.8, 1.6, 0.05, "%d%%", Callable(), 100.0)
	_slider("字幕背景", "subtitle_bg", 0.0, 0.9, 0.05, "%d%%", Callable(), 100.0)
	_check("互动提示", "prompts")
	_check("目标提示", "hints")
	_slider("走路晃动", "cam_bob", 0.0, 1.0, 0.05, "%d%%", Callable(), 100.0)

func _tab_access() -> void:
	_option("界面缩放", "ui_scale", _scales())
	_check("高对比度文字", "ui_contrast")
	_slider("镜头震动", "cam_shake", 0.0, 1.0, 0.05, "%d%%", Callable(), 100.0)
	_slider("画面效果（暗角、颗粒）", "screen_fx", 0.0, 1.0, 0.05, "%d%%", Callable(), 100.0)
	_slider("镜头运动", "cam_motion", 0.0, 1.0, 0.05, "%d%%", Callable(), 100.0)
	_slider("手部摆动", "cam_sway", 0.0, 1.0, 0.05, "%d%%", Callable(), 100.0)

# ---------------------------------------------------------------- rows
func _heading(text: String) -> void:
	var l := UITheme.label(text, 22, UITheme.BRASS_DIM, "serif")
	l.custom_minimum_size.y = 46
	l.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
	_list.add_child(l)

func _row(text: String, control: Control, hint := "") -> void:
	var h := HBoxContainer.new()
	h.custom_minimum_size.y = 48
	h.add_theme_constant_override("separation", 24)
	var l := UITheme.label(text, 19, UITheme.CREAM, "serif")
	l.custom_minimum_size.x = 300
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	h.add_child(l)
	control.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	h.add_child(control)
	if hint != "":
		control.focus_entered.connect(func(): _hint.text = hint)
		control.mouse_entered.connect(func(): _hint.text = hint)
	_list.add_child(h)

func _option(text: String, key: String, items: Array, cb := Callable(), hint := "") -> OptionButton:
	var o := OptionButton.new()
	o.focus_mode = Control.FOCUS_ALL
	o.custom_minimum_size = Vector2(300, 44)
	o.add_theme_font_size_override("font_size", 18)
	var cur = Settings.get_v(key)
	for i in items.size():
		o.add_item(str(items[i][1]), i)
		if items[i][0] == cur:
			o.select(i)
	o.item_selected.connect(func(i):
		var v = items[i][0]
		if cb.is_valid() and cb.get_argument_count() == 2:
			cb.call(key, v)
			return
		Settings.set_v(key, v)
		_after(cb, v))
	o.get_popup().add_theme_font_size_override("font_size", 18)
	_row(text, o, hint)
	return o

func _check(text: String, key: String, cb := Callable(), hint := "") -> CheckButton:
	var c := CheckButton.new()
	c.focus_mode = Control.FOCUS_ALL
	c.button_pressed = bool(Settings.get_v(key))
	c.text = "开" if c.button_pressed else "关"
	c.custom_minimum_size = Vector2(120, 44)
	c.toggled.connect(func(on):
		c.text = "开" if on else "关"
		Settings.set_v(key, on)
		_after(cb, on))
	_row(text, c, hint)
	return c

## show_k scales the value for display only (0.77 -> 77%).
func _slider(text: String, key: String, lo: float, hi: float, step: float, fmt: String, cb := Callable(), show_k := 1.0) -> HSlider:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 16)
	var s := HSlider.new()
	s.min_value = lo; s.max_value = hi; s.step = step
	s.value = float(Settings.get_v(key))
	s.custom_minimum_size = Vector2(300, 28)
	s.focus_mode = Control.FOCUS_ALL
	h.add_child(s)
	var v := UITheme.label("", 17, UITheme.DIM, "mono")
	v.custom_minimum_size.x = 70
	var show := func(x: float): v.text = fmt % (int(round(x * show_k)) if fmt.contains("%d") else x * show_k)
	show.call(s.value)
	h.add_child(v)
	s.value_changed.connect(func(x):
		show.call(x)
		Settings.set_v(key, x)
		_after(cb, x))
	_row(text, h)
	h.focus_mode = Control.FOCUS_NONE
	return s

func _after(cb: Callable, v) -> void:
	if cb.is_valid():
		cb.call(v)

func _set_difficulty(v) -> void:
	if ui.in_game:
		Story.difficulty = v

func _scales() -> Array:
	var out := []
	for k in Settings.UI_SCALES:
		out.append([k, "%d%%" % int(round(k * 100))])
	return out

# ---------------------------------------------------------------- effects
func _regraphics(_v = null) -> void:
	if ui.world:
		Settings.apply_graphics(get_viewport(), ui.world.env)
	Settings.save()

## A new window size or mode stays only if confirmed within 15 seconds.
func _window_changed(key: String, v) -> void:
	var old = {"window_mode": Settings.get_v("window_mode"), "window_size": Settings.get_v("window_size")}
	Settings.set_v(key, v)
	_revert = old
	_revert_t = 15.0
	ui.confirm("保留这个显示设置？", "15 秒内不确认，会自动还原。", "保留", func(): _revert = {}; _revert_t = 0.0, false)
	ui.screens["confirm"]._on_no = _do_revert

func _do_revert() -> void:
	if _revert.is_empty():
		return
	for k in _revert:
		Settings.set_v(k, _revert[k])
	_revert = {}
	_revert_t = 0.0
	ui.toast("显示设置已还原")
	_show.call_deferred("display")

func _process(delta: float) -> void:
	if _revert_t <= 0.0:
		return
	_revert_t -= delta
	if _revert_t <= 0.0:
		if ui.top() == "confirm":
			ui.screens["confirm"]._on_no = Callable()
			ui.back()
		_do_revert()

func _test_sound(bus: String) -> void:
	if bus == "UI":
		UISfx.play("confirm")
		return
	var p := AudioStreamPlayer.new()
	p.bus = bus if AudioServer.get_bus_index(bus) >= 0 else "Master"
	p.process_mode = Node.PROCESS_MODE_ALWAYS
	p.stream = Sfx.get_stream({"Music": "tape_static.wav", "Ambience": "tape_static.wav", "Voice": "listener_breath_1.wav"}.get(bus, "door_doorlock.mp3"))
	p.volume_db = -8.0
	add_child(p)
	p.play()
	get_tree().create_timer(1.2, true, false, true).timeout.connect(p.queue_free)

func _reset_tab() -> void:
	ui.confirm("恢复默认", "把「%s」页的设置恢复为默认值。" % _tab_name(), "恢复", func():
		for k in TAB_KEYS[_tab]:
			if Settings.defaults.has(k):
				Settings.set_v(k, Settings.defaults[k])
		if _tab == "graphics":
			Settings.apply_preset(Settings.defaults.preset)
			_regraphics()
		_show(_tab))

func _tab_name() -> String:
	for t in TABS:
		if t[0] == _tab:
			return t[1]
	return ""

# ---------------------------------------------------------------- rebinding
func _keys(action: String) -> String:
	var names := []
	for s in Settings.bindings.get(action, []):
		names.append(Settings.describe(s))
	return " / ".join(names) if not names.is_empty() else "—"

func _begin_wait(action: String, b: Button) -> void:
	_waiting = action
	_wait_btn = b
	b.text = "按下新按键……（Esc 取消）"

func _end_wait(text: String) -> void:
	if _wait_btn:
		_wait_btn.text = _keys(_waiting)
	_hint.text = text
	_waiting = ""
	_wait_btn = null

func _input(e: InputEvent) -> void:
	if _waiting == "" or not visible:
		return
	var ok: bool = (e is InputEventKey and e.pressed and not e.echo) or (e is InputEventMouseButton and e.pressed)
	if not ok:
		return
	get_viewport().set_input_as_handled()
	if e is InputEventKey and e.physical_keycode == KEY_ESCAPE:
		_end_wait("")
		return
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT and _wait_btn and _wait_btn.get_global_rect().has_point(e.position):
		return
	var other := Settings.bound_to(e, _waiting)
	var act := _waiting
	Settings.rebind(act, e)
	_end_wait("" if other == "" else "「%s」原来用的就是这个键，已和「%s」互换。" % [Settings.DEFAULT_BINDINGS[other][0], Settings.DEFAULT_BINDINGS[act][0]])
	_show.call_deferred("controls")
