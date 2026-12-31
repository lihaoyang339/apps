extends CanvasLayer
## The UI controller. Pages (UIScreen) live on a stack: opening pushes, Esc pops, the top page owns focus and decides
## whether the world is paused. The HUD sits underneath every page. Everything is laid out in a logical space that the
## window scales: the UI keeps its proportions from 1280×800 to a 3440-wide ultrawide, and UI Scale multiplies on top.

signal start_requested(level: String)
signal quit_requested
signal menu_requested

const SCREENS := {
	"main": preload("res://scripts/ui/MainMenu.gd"),
	"new_game": preload("res://scripts/ui/NewGameScreen.gd"),
	"slots": preload("res://scripts/ui/SaveLoadScreen.gd"),
	"options": preload("res://scripts/ui/OptionsScreen.gd"),
	"pause": preload("res://scripts/ui/PauseScreen.gd"),
	"inventory": preload("res://scripts/ui/InventoryScreen.gd"),
	"map": preload("res://scripts/ui/MapScreen.gd"),
	"documents": preload("res://scripts/ui/DocumentsScreen.gd"),
	"death": preload("res://scripts/ui/DeathScreen.gd"),
	"ending": preload("res://scripts/ui/EndingScreen.gd"),
	"extras": preload("res://scripts/ui/ExtrasScreen.gd"),
	"confirm": preload("res://scripts/ui/ConfirmDialog.gd"),
	"bench": preload("res://scripts/ui/BenchScreen.gd"),
}
const DESIGN := Vector2(1600, 900)       # the logical canvas the layouts are drawn for

var automated := false        # test runs: never grab the mouse, take focus or open menus on the developer's machine
var Main_args_minutes := 2
var root: Control
var hud
var screens := {}
var stack: Array = []
var world: World
var player: Player
var listener: Listener
var in_game := false
var loading: Control
var loading_bar: ProgressBar
var _loading_text: Label
var fade_rect: ColorRect
var _dim: ColorRect
var _toast: Label
var _toast_t := 0.0

func _ready() -> void:
	layer = 50
	process_mode = Node.PROCESS_MODE_ALWAYS
	root = UITheme.full(Control.new())
	root.theme = UITheme.make()
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root)
	hud = preload("res://scripts/ui/Hud.gd").new()
	hud.setup(self)
	root.add_child(hud)
	_dim = UITheme.surface(4, Color(1, 1, 1, 0.78), 0.0)
	UITheme.full(_dim)
	_dim.visible = false
	root.add_child(_dim)
	for n in SCREENS:
		var s: UIScreen = SCREENS[n].new()
		s.name = n
		s.setup(self)
		root.add_child(s)
		screens[n] = s
	_build_loading()
	_toast = UITheme.label("", 17, UITheme.DIM, "serif")
	_toast.anchor_left = 1.0; _toast.anchor_right = 1.0; _toast.anchor_top = 1.0; _toast.anchor_bottom = 1.0
	_toast.offset_left = -560; _toast.offset_right = -48; _toast.offset_top = -64; _toast.offset_bottom = -36
	_toast.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_toast.modulate.a = 0.0
	root.add_child(_toast)
	fade_rect = UITheme.full(ColorRect.new())
	fade_rect.color = Color(0, 0, 0, 0)
	fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(fade_rect)
	Game.toast.connect(toast)
	Story.saved.connect(func(_p, kind): if kind == "auto": toast("自动保存完成"))
	get_window().size_changed.connect(rescale)
	Settings.changed.connect(func(k): if k in ["ui_scale", "window_mode", "window_size"]: rescale.call_deferred())
	rescale()

# ---------------------------------------------------------------- responsive scale
## The logical canvas tracks the window: scale = the smaller of width/1600 and height/900, so 16:10 gets more height,
## 21:9 more width, and nothing is ever cut off. Layouts use anchors and containers inside that canvas.
func rescale() -> void:
	if DisplayServer.get_name() == "headless":
		return
	var px := Vector2(get_window().size)
	var base := clampf(minf(px.x / DESIGN.x, px.y / DESIGN.y), 0.55, 3.0)
	get_window().content_scale_factor = base * float(Settings.get_v("ui_scale"))

# ---------------------------------------------------------------- the page stack
func open(name: String, args := {}) -> void:
	if not stack.is_empty():
		screens[stack.back()].visible = false
	if name in stack:
		stack.erase(name)
	stack.append(name)
	UISfx.play("open")
	screens[name].open(args)
	_sync()

func back() -> void:
	if stack.is_empty():
		return
	var top: UIScreen = screens[stack.back()]
	if top.on_back():
		return
	top.close()
	stack.pop_back()
	UISfx.play("back")
	if not stack.is_empty():
		var prev: UIScreen = screens[stack.back()]
		prev.visible = true
		prev.on_open({"returning": true})
		prev.focus_default()
	_sync()

func close_all() -> void:
	for n in stack:
		screens[n].close()
	stack.clear()
	_sync()

func top() -> String:
	return "" if stack.is_empty() else stack.back()

## Pausing, the mouse and the dim behind pages follow whatever is open.
func _sync() -> void:
	var pausing := false
	var dims := false
	for n in stack:
		pausing = pausing or screens[n].pauses_game
		dims = dims or screens[n].dims_game
	if in_game:
		get_tree().paused = pausing
		hud.visible = stack.is_empty() or not dims
	_dim.visible = in_game and dims
	if automated:
		return
	if stack.is_empty() and in_game and player and not player.dead:
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
	else:
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)

## A yes/no question over whatever is open. on_yes runs only on yes.
func confirm(title: String, body: String, yes_text: String, on_yes: Callable, danger := false) -> void:
	open("confirm", {"title": title, "body": body, "yes": yes_text, "on_yes": on_yes, "danger": danger})

func toast(text: String) -> void:
	_toast.text = text
	_toast_t = 3.2

func _process(delta: float) -> void:
	_toast_t = maxf(0.0, _toast_t - delta)
	_toast.modulate.a = clampf(_toast_t, 0.0, 1.0)

# ---------------------------------------------------------------- input
func _unhandled_input(e: InputEvent) -> void:
	if automated:
		return
	var t := top()
	if e.is_action_pressed("pause") or (t != "" and e.is_action_pressed("ui_cancel")):
		if t != "":
			if t != "main" and t != "death" and t != "ending":
				back()
		elif in_game and player and not player.dead:
			open("pause")
		get_viewport().set_input_as_handled()
		return
	if not in_game or player == null or player.dead:
		return
	for pair in [["inventory", "inventory"], ["map", "map"], ["documents", "documents"]]:
		if e.is_action_pressed(pair[0]):
			if t == pair[1]:
				back()
			elif t == "" or t in ["inventory", "map", "documents"]:
				if t != "":
					close_all()
				open(pair[1])
			get_viewport().set_input_as_handled()
			return
	if t != "" and (e.is_action_pressed("ui_page_up") or (e is InputEventKey and e.pressed and e.keycode == KEY_Q)):
		screens[t].on_page(-1)
	elif t != "" and (e.is_action_pressed("ui_page_down") or (e is InputEventKey and e.pressed and e.keycode == KEY_E)):
		screens[t].on_page(1)

# ---------------------------------------------------------------- flow used by Main and the level
func show_main_menu() -> void:
	in_game = false
	world = null; player = null; listener = null
	get_tree().paused = false
	close_all()
	loading.visible = false
	hud.visible = false
	open("main")

func _build_loading() -> void:
	loading = UITheme.full(Control.new())
	var bg := UITheme.full(ColorRect.new()); bg.color = UITheme.INK
	loading.add_child(bg)
	var box := VBoxContainer.new()
	box.anchor_left = 0.08; box.anchor_right = 0.6; box.anchor_top = 1.0; box.anchor_bottom = 1.0
	box.offset_top = -150; box.offset_bottom = -70
	box.add_theme_constant_override("separation", 14)
	loading.add_child(box)
	_loading_text = UITheme.label("", 26, UITheme.DIM, "italic")
	box.add_child(_loading_text)
	loading_bar = ProgressBar.new()
	loading_bar.show_percentage = false
	loading_bar.custom_minimum_size = Vector2(0, 3)
	var fg := StyleBoxFlat.new(); fg.bg_color = UITheme.BRASS_DIM
	var bgs := StyleBoxFlat.new(); bgs.bg_color = Color(1, 1, 1, 0.06)
	loading_bar.add_theme_stylebox_override("fill", fg)
	loading_bar.add_theme_stylebox_override("background", bgs)
	box.add_child(loading_bar)
	loading.visible = false
	root.add_child(loading)

func show_loading(text: String) -> void:
	close_all()
	hud.visible = false
	loading.visible = true
	_loading_text.text = text
	loading_bar.value = 0

func set_loading_progress(p: float) -> void:
	loading_bar.value = p * 100.0

func hide_loading() -> void:
	loading.visible = false
	hud.visible = true
	in_game = true
	_sync()

func attach_session(w: World, p: Player, l: Listener) -> void:
	world = w; player = p; listener = l
	in_game = true
	hud.attach(p)
	p.died.connect(func():
		await get_tree().create_timer(2.4).timeout
		if player == p and is_inside_tree():
			close_all()
			open("death"))

## Black screen for the prologue and scene cuts; 1 is opaque. Instant when seconds is 0.
func fade(to: float, seconds := 0.0) -> void:
	if seconds <= 0.0:
		fade_rect.color.a = to
		return
	var tw := create_tween()
	tw.tween_property(fade_rect, "color:a", to, seconds)
	await tw.finished

## The typewriter: the save page in save mode. on_slot(path) is called with the slot the player chose (after any
## overwrite was confirmed); the level spends the ribbon and writes.
func open_save(on_slot: Callable) -> void:
	open("slots", {"mode": "save", "on_slot": on_slot})

func show_ending(data: Dictionary) -> void:
	close_all()
	open("ending", data)

func show_bench_result(r: Dictionary) -> void:
	open("bench", {"report": r})

## Back to the title, with a question first when there is something to lose.
func ask_main_menu() -> void:
	confirm("返回主菜单", "上次保存之后的进度会丢失。", "返回主菜单", func():
		close_all()
		menu_requested.emit(), true)
