extends Control
## The in-play HUD, kept out of the way of a first-person view: a dot of a crosshair (a cross only when aiming), the
## interaction prompt with its key, subtitles (size and backing from Settings), the objective when it changes, ammo while
## the gun is up or half empty, and the body's state only when it is hurt. All anchored to the safe area.

var ui
var player: Player
var crosshair: Control
var prompt_box: HBoxContainer
var prompt_key: Label
var prompt_text: Label
var subtitle: Label
var _sub_bg: StyleBoxFlat
var objective: Label
var ammo: Label
var weapon_lbl: Label
var status: Label
var vignette: ColorRect
var _msg_t := 0.0
var _obj_t := 0.0
var _hurt := 0.0

func setup(controller) -> void:
	ui = controller
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	visible = false
	vignette = UITheme.full(ColorRect.new())
	vignette.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sm := ShaderMaterial.new(); var sh := Shader.new()
	sh.code = """shader_type canvas_item;
uniform float hurt = 0.0; uniform float injury = 0.0; uniform float strength = 0.32;
void fragment(){ vec2 d = UV - 0.5; float v = smoothstep(0.35, 0.85, length(d * vec2(1.0, 0.85)));
  float pulse = 0.5 + 0.5 * sin(TIME * (2.0 + injury * 4.0));
  vec3 col = mix(vec3(0.0), vec3(0.38, 0.02, 0.02), clamp(hurt + injury * pulse * 0.6, 0.0, 1.0));
  COLOR = vec4(col, v * (strength + hurt * 0.5 + injury * 0.35)); }"""
	sm.shader = sh
	vignette.material = sm
	add_child(vignette)
	crosshair = Control.new()
	crosshair.set_anchors_preset(Control.PRESET_CENTER)
	crosshair.mouse_filter = Control.MOUSE_FILTER_IGNORE
	crosshair.draw.connect(_draw_crosshair)
	add_child(crosshair)
	# the prompt sits just below and right of centre: [F] Open
	prompt_box = HBoxContainer.new()
	prompt_box.set_anchors_preset(Control.PRESET_CENTER)
	prompt_box.position = Vector2(26, 34)
	prompt_box.add_theme_constant_override("separation", 10)
	prompt_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(prompt_box)
	var key_panel := PanelContainer.new()
	var kb := StyleBoxFlat.new(); kb.bg_color = Color(0.08, 0.06, 0.05, 0.75); kb.border_color = UITheme.BRASS_DIM; kb.set_border_width_all(1)
	kb.set_corner_radius_all(3); kb.content_margin_left = 8; kb.content_margin_right = 8; kb.content_margin_top = 1; kb.content_margin_bottom = 1
	key_panel.add_theme_stylebox_override("panel", kb)
	prompt_key = UITheme.label("F", 16, UITheme.BRASS, "mono")
	key_panel.add_child(prompt_key)
	prompt_box.add_child(key_panel)
	prompt_text = UITheme.label("", 19, UITheme.CREAM)
	prompt_text.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.85)); prompt_text.add_theme_constant_override("outline_size", 5)
	prompt_box.add_child(prompt_text)
	# subtitles: centred low, inside the safe area
	subtitle = UITheme.label("", 24, Color(0.96, 0.94, 0.89))
	subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	subtitle.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
	subtitle.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	subtitle.anchor_left = 0.16; subtitle.anchor_right = 0.84; subtitle.anchor_top = 0.7; subtitle.anchor_bottom = 0.92
	subtitle.add_theme_color_override("font_outline_color", Color.BLACK); subtitle.add_theme_constant_override("outline_size", 6)
	_sub_bg = StyleBoxFlat.new(); _sub_bg.bg_color = Color(0, 0, 0, 0); _sub_bg.set_content_margin_all(10); _sub_bg.set_corner_radius_all(3)
	subtitle.add_theme_stylebox_override("normal", _sub_bg)
	add_child(subtitle)
	objective = UITheme.label("", 22, Color(0.9, 0.85, 0.72), "serif")
	objective.anchor_left = 0.04; objective.anchor_top = 0.05; objective.anchor_right = 0.6
	objective.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	objective.add_theme_color_override("font_outline_color", Color.BLACK); objective.add_theme_constant_override("outline_size", 4)
	objective.modulate.a = 0.0
	add_child(objective)
	var br := VBoxContainer.new()
	br.anchor_left = 1.0; br.anchor_right = 1.0; br.anchor_top = 1.0; br.anchor_bottom = 1.0
	br.offset_left = -300; br.offset_right = -56; br.offset_top = -140; br.offset_bottom = -48
	br.alignment = BoxContainer.ALIGNMENT_END
	br.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(br)
	weapon_lbl = UITheme.label("", 17, UITheme.DIM, "serif")
	weapon_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	br.add_child(weapon_lbl)
	ammo = UITheme.label("", 40, UITheme.CREAM, "display")
	ammo.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	br.add_child(ammo)
	status = UITheme.label("", 18, UITheme.GOOD, "serif")
	status.anchor_left = 0.0; status.anchor_top = 1.0; status.anchor_bottom = 1.0
	status.offset_left = 56; status.offset_top = -82; status.offset_right = 420; status.offset_bottom = -50
	add_child(status)
	Game.message.connect(_on_message)
	Game.health_changed.connect(func(hp): _hurt = 1.0 if hp < Game.max_hp else _hurt; _update_status())
	Game.ammo_changed.connect(func(_m, _r): _update_ammo())
	Game.weapon_changed.connect(func(_w): _update_ammo())
	Story.objective_changed.connect(func(t): objective.text = t; _obj_t = 6.0)
	Settings.changed.connect(func(_k): _apply_settings())
	_apply_settings()

func attach(p: Player) -> void:
	player = p
	_update_ammo(); _update_status()

func _apply_settings() -> void:
	subtitle.add_theme_font_size_override("font_size", int(24 * float(Settings.get_v("subtitle_size"))))
	_sub_bg.bg_color = Color(0, 0, 0, float(Settings.get_v("subtitle_bg")))
	var hc: bool = Settings.get_v("ui_contrast")
	subtitle.add_theme_color_override("font_color", Color.WHITE if hc else Color(0.96, 0.94, 0.89))
	prompt_text.add_theme_color_override("font_color", Color.WHITE if hc else UITheme.CREAM)

func _on_message(text: String, seconds: float) -> void:
	subtitle.text = text if Settings.get_v("subtitles") else ""
	_msg_t = seconds

func _draw_crosshair() -> void:
	if player == null or player.dead or player.hiding:
		return
	if not player.aiming:
		crosshair.draw_circle(Vector2.ZERO, 1.4, Color(1, 1, 1, 0.32))
		return
	var s := 7.0 + player._climb_owed * 220.0     # opens with the kick, closes as the gun settles
	var c := Color(1, 1, 1, 0.85)
	for d in [Vector2(1, 0), Vector2(-1, 0), Vector2(0, 1), Vector2(0, -1)]:
		crosshair.draw_line(d * s, d * (s + 7.0), c, 2.0)
	crosshair.draw_circle(Vector2.ZERO, 1.6, c)

func _update_ammo() -> void:
	weapon_lbl.text = {"shotgun": "双管猎枪", "fire_poker": "火钳", "none": ""}.get(Game.weapon, Game.weapon)
	ammo.text = "%d  /  %d" % [Game.mag, Game.count("shell")] if Game.weapon == "shotgun" else ""

func _update_status() -> void:
	var r := Game.hp / Game.max_hp
	status.text = "良好" if r > 0.74 else ("注意" if r > 0.49 else ("危险" if r > 0.24 else "濒危"))
	status.add_theme_color_override("font_color", UITheme.GOOD if r > 0.49 else (Color(0.86, 0.66, 0.3) if r > 0.24 else UITheme.DANGER))

func _process(delta: float) -> void:
	if _msg_t > 0.0:
		_msg_t -= delta
		if _msg_t <= 0.0:
			subtitle.text = ""
	subtitle.visible = subtitle.text != ""
	_hurt = maxf(0.0, _hurt - delta * 1.5)
	_obj_t = maxf(0.0, _obj_t - delta)
	objective.modulate.a = clampf(_obj_t, 0.0, 1.0)
	var fx: float = Settings.get_v("screen_fx")
	vignette.material.set_shader_parameter("hurt", _hurt * fx)
	vignette.material.set_shader_parameter("injury", clampf((Game.injury() - 0.5) * 2.0, 0.0, 1.0) * fx)
	if not visible or player == null:
		return
	crosshair.queue_redraw()
	status.visible = Game.hp < 75.0     # only speak about health when it matters
	ammo.visible = player.aiming or (Game.mag < Game.mag_size and Game.weapon == "shotgun")
	weapon_lbl.visible = ammo.visible
	var t := player.interact_hint() if Settings.get_v("prompts") else {}
	prompt_box.visible = not t.is_empty()
	if prompt_box.visible:
		prompt_text.text = t.prompt
		var b: Array = Settings.bindings.get("interact", [])
		prompt_key.text = Settings.describe(b[0]) if not b.is_empty() else "F"
