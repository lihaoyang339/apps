extends Node
## Persistent settings (user://settings.cfg): input bindings, camera, graphics/performance, audio.

signal changed(key: String)

const PATH := "user://settings.cfg"

# §21.6 default bindings. Each entry: [label, [events...]] where events are "key:<physical keycode>" or "mouse:<button index>".
const DEFAULT_BINDINGS := {
	"move_forward": ["向前", ["key:%d" % KEY_W]],
	"move_back": ["向后", ["key:%d" % KEY_S]],
	"move_left": ["向左", ["key:%d" % KEY_A]],
	"move_right": ["向右", ["key:%d" % KEY_D]],
	"sprint": ["奔跑（按住）", ["key:%d" % KEY_SHIFT]],
	"crouch": ["蹲下 / 潜行", ["key:%d" % KEY_CTRL]],
	"quick_turn": ["快速转身 180°", ["key:%d" % KEY_X]],
	"aim": ["举枪瞄准（按住）", ["mouse:%d" % MOUSE_BUTTON_RIGHT]],
	"attack": ["射击 / 攻击", ["mouse:%d" % MOUSE_BUTTON_LEFT]],
	"defend": ["防御 / 准备近战武器", ["key:%d" % KEY_SPACE]],
	"reload": ["换弹", ["key:%d" % KEY_R]],
	"interact": ["互动 / 开门 / 调查", ["key:%d" % KEY_F]],
	"flashlight": ["手电筒", ["key:%d" % KEY_G]],
	"heal": ["快速治疗", ["key:%d" % KEY_Q]],
	"inventory": ["背包", ["key:%d" % KEY_TAB]],
	"weapon_next": ["下一把武器", ["mouse:%d" % MOUSE_BUTTON_WHEEL_DOWN]],
	"weapon_prev": ["上一把武器", ["mouse:%d" % MOUSE_BUTTON_WHEEL_UP]],
	"map": ["地图", ["key:%d" % KEY_M]],
	"pause": ["暂停菜单", ["key:%d" % KEY_ESCAPE]],
	"perf_overlay": ["性能叠加层", ["key:%d" % KEY_F3]],
	"documents": ["文件", ["key:%d" % KEY_J]],
}
# pairs that must never share a key: the bindings screen refuses the second and says why
const CORE_ACTIONS := ["move_forward", "move_back", "move_left", "move_right", "sprint", "crouch", "aim", "attack", "defend", "reload", "interact", "flashlight", "heal", "inventory", "map", "documents"]
const UNBINDABLE := ["pause"]

enum Quality { LOW, MEDIUM, HIGH, ULTRA }
const QUALITY_NAMES := ["低", "中", "高", "极高"]
const FPS_MODES := [60, 45, 30]
const UPSCALERS := ["off", "metalfx_spatial", "metalfx_temporal", "fsr2", "fsr1"]
const UPSCALER_NAMES := ["关闭（原生）", "MetalFX 空间", "MetalFX 时间", "FSR 2.2", "FSR 1.0"]
const SETTINGS_VERSION := 4
const WINDOW_MODES := ["windowed", "borderless", "fullscreen"]
const UI_SCALES := [0.8, 0.9, 1.0, 1.1, 1.2, 1.35]
# what Low / Medium / High set; anything changed afterwards makes the preset Custom
const PRESETS := {
	"low":    {"quality": 0, "shadows": 0, "ao": false, "volumetric": false, "bloom": true, "aa": "fxaa"},
	"medium": {"quality": 1, "shadows": 1, "ao": true, "volumetric": false, "bloom": true, "aa": "fxaa"},
	"high":   {"quality": 2, "shadows": 2, "ao": true, "volumetric": true, "bloom": true, "aa": "fxaa"},
}
const AUTO_TARGET_PIXELS := 1700000.0  # what an M3 Air shades at 60 FPS with room to spare; the upscaler does the rest
const AUTO_SCALE_MIN := 0.5

var values := {
	# camera (§21.5)
	"cam_sens_h": 0.20, "cam_sens_v": 0.20, "cam_sens_h_aim": 0.12, "cam_sens_v_aim": 0.12,
	"cam_invert_y": false, "cam_fov": 72.0,
	# body motion, all multipliers: 0 turns the effect off
	"cam_bob": 1.0, "cam_sway": 1.0, "cam_motion": 1.0,
	# graphics / performance (§21.4)
	"fps_mode": 60, "quality": Quality.MEDIUM, "render_scale": 0.77, "render_auto": true, "upscaler": "metalfx_spatial",
	"renderer": "forward_plus", "vsync": true, "fullscreen": false, "show_perf": false,
	"window_mode": "windowed", "window_size": Vector2i(0, 0), "brightness": 1.0,
	"preset": "medium", "shadows": 1, "ao": true, "volumetric": false, "bloom": true, "aa": "fxaa",
	# audio: each a real bus (Music, SFX, Ambience, Voice, UI under Master)
	"vol_master": 0.9, "vol_music": 0.7, "vol_sfx": 1.0, "vol_ambience": 0.8, "vol_voice": 1.0, "vol_ui": 0.8,
	# controls
	"crouch_toggle": true, "aim_toggle": false,
	# gameplay and accessibility
	"difficulty": "standard", "subtitles": true, "subtitle_size": 1.0, "subtitle_bg": 0.0, "prompts": true, "hints": true,
	"cam_shake": 1.0, "screen_fx": 1.0, "ui_scale": 1.0, "ui_contrast": false,
	# misc
	"language": "zh",
}
var defaults := {}  # values as shipped, for "restore defaults"
var bindings := {}  # action -> Array[String]
var _cfg := ConfigFile.new()

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	if OS.get_name() != "macOS":
		values.upscaler = "fsr1"
	defaults = values.duplicate()
	_load()
	_apply_bindings()
	_setup_audio_buses()
	apply_audio()
	apply_window()
	Input.use_accumulated_input = false  # raw per-event mouse deltas (no frame accumulation smoothing)

# ---------------------------------------------------------------- persistence
func _load() -> void:
	for a in DEFAULT_BINDINGS:
		bindings[a] = DEFAULT_BINDINGS[a][1].duplicate()
	if _cfg.load(PATH) != OK:
		return
	for k in values:
		values[k] = _cfg.get_value("settings", k, values[k])
	for a in DEFAULT_BINDINGS:
		var b = _cfg.get_value("bindings", a, null)
		if b is Array and not b.is_empty():
			bindings[a] = b
	_migrate(int(_cfg.get_value("settings", "version", 1)))

## v1 saved whatever defaults were current then: a lopsided look speed, and FSR 2 at full size, which an M3 Air
## cannot hold at 60. Only those are replaced; the rest of a player's choices stay.
func _migrate(from: int) -> void:
	if from >= SETTINGS_VERSION:
		return
	# v3 and older shipped the flashlight on H; G is the key every hint names
	if bindings.get("flashlight", []) == ["key:%d" % KEY_H]:
		bindings.flashlight = DEFAULT_BINDINGS.flashlight[1].duplicate()
	if from >= 3:
		save()
		return
	values.window_mode = "fullscreen" if values.fullscreen else "windowed"
	if from >= 2:
		save()
		return
	values.cam_sens_h = 0.2
	values.cam_sens_v = 0.2
	values.cam_sens_h_aim = 0.12
	values.cam_sens_v_aim = 0.12
	if values.upscaler == "fsr2" and OS.get_name() == "macOS":
		values.upscaler = "metalfx_spatial"
	values.render_auto = true
	_cfg.erase_section_key("settings", "cam_smooth")
	_cfg.erase_section_key("settings", "cam_shoulder")
	save()

func save() -> void:
	_cfg.set_value("settings", "version", SETTINGS_VERSION)
	for k in values:
		_cfg.set_value("settings", k, values[k])
	for a in bindings:
		_cfg.set_value("bindings", a, bindings[a])
	_cfg.save(PATH)

func get_v(key: String) -> Variant:
	return values.get(key)

func set_v(key: String, v: Variant) -> void:
	values[key] = v
	match key:
		"fps_mode", "vsync", "fullscreen", "window_mode", "window_size":
			apply_window()
		"vol_master", "vol_music", "vol_sfx", "vol_ambience", "vol_voice", "vol_ui":
			apply_audio()
		"shadows", "ao", "volumetric", "bloom", "aa":
			values.preset = "custom"
	save()
	changed.emit(key)

# ---------------------------------------------------------------- input
static func event_from_string(s: String) -> InputEvent:
	var p := s.split(":")
	if p[0] == "key":
		var e := InputEventKey.new()
		e.physical_keycode = int(p[1])
		return e
	var m := InputEventMouseButton.new()
	m.button_index = int(p[1])
	return m

static func event_to_string(e: InputEvent) -> String:
	if e is InputEventKey:
		var k: int = e.physical_keycode if e.physical_keycode != 0 else e.keycode
		return "key:%d" % k
	if e is InputEventMouseButton:
		return "mouse:%d" % e.button_index
	return ""

static func describe(s: String) -> String:
	var p := s.split(":")
	if p[0] == "key":
		return OS.get_keycode_string(int(p[1]))
	match int(p[1]):
		MOUSE_BUTTON_LEFT: return "鼠标左键"
		MOUSE_BUTTON_RIGHT: return "鼠标右键"
		MOUSE_BUTTON_MIDDLE: return "鼠标中键"
		MOUSE_BUTTON_WHEEL_UP: return "滚轮上"
		MOUSE_BUTTON_WHEEL_DOWN: return "滚轮下"
	return "鼠标%s" % p[1]

## The key an action is on right now, for hints ("按 G 开关").
func key_name(action: String) -> String:
	var b: Array = bindings.get(action, [])
	return describe(b[0]) if not b.is_empty() else "?"

func _apply_bindings() -> void:
	for a in bindings:
		if not InputMap.has_action(a):
			InputMap.add_action(a, 0.2)
		InputMap.action_erase_events(a)
		for s in bindings[a]:
			InputMap.action_add_event(a, event_from_string(s))

## Who else uses this input, if anyone (for the "already bound to" warning).
func bound_to(ev: InputEvent, except := "") -> String:
	var s := event_to_string(ev)
	for a in bindings:
		if a != except and s in bindings[a]:
			return a
	return ""

## Rebind `action` to `ev`; an existing use of that input by another action is swapped onto the old binding, so two
## actions never end up on one key.
func rebind(action: String, ev: InputEvent) -> void:
	var s := event_to_string(ev)
	if s == "" or action in UNBINDABLE:
		return
	var old: Array = bindings[action]
	for a in bindings:
		if a != action and s in bindings[a]:
			bindings[a] = old.duplicate()
	bindings[action] = [s]
	_apply_bindings()
	save()
	changed.emit("bindings")

func reset_bindings() -> void:
	for a in DEFAULT_BINDINGS:
		bindings[a] = DEFAULT_BINDINGS[a][1].duplicate()
	_apply_bindings()
	save()
	changed.emit("bindings")

# ---------------------------------------------------------------- window / frame pacing
func apply_window() -> void:
	# vsync alone does not hold the rate on macOS: a covered or oversized window ran past 110 FPS on a fanless laptop
	Engine.max_fps = int(values.fps_mode)
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED if values.vsync else DisplayServer.VSYNC_DISABLED)
	if DisplayServer.get_name() == "headless":
		return
	var mode: String = values.window_mode
	var want := DisplayServer.WINDOW_MODE_FULLSCREEN if mode == "fullscreen" else DisplayServer.WINDOW_MODE_WINDOWED
	if DisplayServer.window_get_mode() != want:
		DisplayServer.window_set_mode(want)
	DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, mode == "borderless")
	if mode == "borderless":
		var scr := DisplayServer.window_get_current_screen()
		DisplayServer.window_set_position(DisplayServer.screen_get_position(scr))
		DisplayServer.window_set_size(DisplayServer.screen_get_size(scr))
	elif mode == "windowed":
		var sz: Vector2i = values.window_size
		if sz.x > 0 and sz.y > 0:
			var scr := DisplayServer.window_get_current_screen()
			var avail := DisplayServer.screen_get_usable_rect(scr)
			sz = sz.min(avail.size)
			DisplayServer.window_set_size(sz)
			DisplayServer.window_set_position(avail.position + (avail.size - sz) / 2)

## Window sizes worth offering on this display: common sizes that fit its usable area, plus the display's own.
func resolutions() -> Array:
	var scr := DisplayServer.window_get_current_screen()
	var avail := DisplayServer.screen_get_usable_rect(scr).size
	var full := DisplayServer.screen_get_size(scr)
	var out := []
	for r in [Vector2i(1280, 720), Vector2i(1280, 800), Vector2i(1440, 900), Vector2i(1600, 900), Vector2i(1680, 1050), Vector2i(1920, 1080),
			Vector2i(1920, 1200), Vector2i(2560, 1080), Vector2i(2560, 1440), Vector2i(2560, 1600), Vector2i(3440, 1440)]:
		if r.x <= avail.x and r.y <= avail.y:
			out.append(r)
	if not full in out:
		out.append(full)
	return out

## Applies the current quality preset to a viewport + environment + the scene's light budget.
func apply_graphics(vp: Viewport, env: Environment) -> void:
	var q: int = values.quality
	var up: String = values.upscaler
	var scale: float = auto_scale(vp) if values.render_auto else values.render_scale
	match up:
		"off":
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
			scale = 1.0
		"metalfx_spatial":
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_METALFX_SPATIAL if OS.get_name() == "macOS" else Viewport.SCALING_3D_MODE_FSR
		"metalfx_temporal":
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_METALFX_TEMPORAL if OS.get_name() == "macOS" else Viewport.SCALING_3D_MODE_FSR2
		"fsr2":
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2
		_:
			vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR
	if RenderingServer.get_current_rendering_method() == "gl_compatibility":
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = clampf(scale, 0.5, 1.0)
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if up in ["off", "metalfx_spatial", "fsr1"] else Viewport.SCREEN_SPACE_AA_DISABLED
	var sh: int = values.get("shadows", 1)
	vp.positional_shadow_atlas_size = [1024, 2048, 4096, 4096][sh]
	if values.aa == "taa" and up in ["off", "metalfx_spatial", "fsr1"]:
		vp.use_taa = true
		vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED
	else:
		vp.use_taa = false
		if values.aa == "off":
			vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED
	vp.mesh_lod_threshold = [4.0, 2.0, 1.0, 0.5][q]
	RenderingServer.positional_soft_shadow_filter_set_quality([RenderingServer.SHADOW_QUALITY_HARD, RenderingServer.SHADOW_QUALITY_SOFT_LOW, RenderingServer.SHADOW_QUALITY_SOFT_MEDIUM, RenderingServer.SHADOW_QUALITY_SOFT_HIGH][sh])
	if env:
		env.ssao_enabled = values.ao
		env.ssil_enabled = q >= Quality.ULTRA
		env.volumetric_fog_enabled = values.volumetric and RenderingServer.get_current_rendering_method() == "forward_plus"
		env.glow_enabled = values.bloom
		env.adjustment_brightness = values.brightness
	if RenderingServer.get_current_rendering_method() == "forward_plus":
		RenderingServer.environment_set_ssao_quality([RenderingServer.ENV_SSAO_QUALITY_VERY_LOW, RenderingServer.ENV_SSAO_QUALITY_LOW, RenderingServer.ENV_SSAO_QUALITY_MEDIUM, RenderingServer.ENV_SSAO_QUALITY_HIGH][q], q < Quality.HIGH, 0.5, 2, 50, 300)
		RenderingServer.environment_set_volumetric_fog_volume_size([64, 64, 64, 96][q], [32, 48, 64, 96][q])

## Low / Medium / High set the whole group; the individual choices stay editable and then read Custom.
func apply_preset(name: String) -> void:
	if not PRESETS.has(name):
		return
	for k in PRESETS[name]:
		values[k] = PRESETS[name][k]
	values.preset = name
	save()
	changed.emit("preset")

## Render scale that keeps the shaded pixel count constant however large the window is.
func auto_scale(vp: Viewport) -> float:
	# the window's real pixels: the UI's content scale shrinks the visible rect, the 3D view still covers every pixel
	var win := vp.get_window()
	var sz := Vector2(win.size) if win else vp.get_visible_rect().size
	var px := float(sz.x * sz.y)
	return clampf(sqrt(AUTO_TARGET_PIXELS / maxf(px, 1.0)), AUTO_SCALE_MIN, 1.0)

func shadowed_light_budget() -> int:
	return [2, 4, 6, 8][int(values.quality)]

## Renderer change needs a restart (Forward+ vs Mobile are separate pipelines).
func set_renderer(r: String) -> void:
	values.renderer = r
	save()
	OS.set_restart_on_exit(true, ["--rendering-method", r])
	get_tree().quit()

# ---------------------------------------------------------------- audio
func _setup_audio_buses() -> void:
	for b in ["SFX", "Ambience", "Music", "Voice", "UI"]:
		if AudioServer.get_bus_index(b) == -1:
			AudioServer.add_bus()
			var i := AudioServer.bus_count - 1
			AudioServer.set_bus_name(i, b)
			AudioServer.set_bus_send(i, "Master")
	var sfx := AudioServer.get_bus_index("SFX")
	if AudioServer.get_bus_effect_count(sfx) == 0:
		var rev := AudioEffectReverb.new()
		rev.room_size = 0.55
		rev.damping = 0.6
		rev.wet = 0.12
		rev.dry = 1.0
		AudioServer.add_bus_effect(sfx, rev)
		var lim := AudioEffectHardLimiter.new()
		AudioServer.add_bus_effect(AudioServer.get_bus_index("Master"), lim)

## Room acoustics: room size 0..1 and wetness, driven by the room the listener is in.
func set_room_acoustics(size: float, wet: float) -> void:
	var sfx := AudioServer.get_bus_index("SFX")
	var rev := AudioServer.get_bus_effect(sfx, 0) as AudioEffectReverb
	if rev:
		rev.room_size = size
		rev.wet = wet

func apply_audio() -> void:
	AudioServer.set_bus_volume_db(0, linear_to_db(maxf(0.0001, values.vol_master)))
	var s := AudioServer.get_bus_index("SFX")
	if s >= 0:
		AudioServer.set_bus_volume_db(s, linear_to_db(maxf(0.0001, values.vol_sfx)))
	for pair in [["Ambience", "vol_ambience"], ["Music", "vol_music"], ["Voice", "vol_voice"], ["UI", "vol_ui"]]:
		var i := AudioServer.get_bus_index(pair[0])
		if i >= 0:
			AudioServer.set_bus_volume_db(i, linear_to_db(maxf(0.0001, float(values[pair[1]]))))
