class_name UITheme
extends RefCounted
## THE HOLLOW SIGNAL's UI design tokens: one palette, four type roles, surfaces that are materials (leather, paper, oak,
## drawing paper) instead of boxes with thin borders. Every screen builds from these.

# ---------------------------------------------------------------- colour
const INK := Color(0.055, 0.043, 0.035)          # the darkest background: lamp-black in an oak room
const OAK := Color(0.16, 0.105, 0.07)
const LEATHER := Color(0.105, 0.072, 0.056)
const BURGUNDY := Color(0.36, 0.1, 0.11)
const BRASS := Color(0.74, 0.58, 0.34)            # focus and selection, nothing else
const BRASS_DIM := Color(0.48, 0.38, 0.24)
const CREAM := Color(0.91, 0.86, 0.78)            # text on dark
const DIM := Color(0.62, 0.56, 0.48)
const FAINT := Color(0.42, 0.38, 0.33)
const PAPER := Color(0.86, 0.81, 0.69)
const PAPER_INK := Color(0.17, 0.13, 0.1)         # text on paper
const PAPER_FADED := Color(0.42, 0.35, 0.28)
const DANGER := Color(0.62, 0.2, 0.17)
const GOOD := Color(0.56, 0.68, 0.5)

# ---------------------------------------------------------------- type
# display: a book-face serif with a Chinese serif behind it; body: a clear sans; mono: typewriter for files and numbers
static var _fonts := {}

static func font(role: String) -> Font:
	if _fonts.has(role):
		return _fonts[role]
	var f: Font
	match role:
		"display":
			var v := FontVariation.new()
			v.base_font = load("res://assets/fonts/CormorantGaramond-VF.ttf")
			v.variation_opentype = {"wght": 600}
			v.fallbacks = [_serif_sc(600)]
			f = v
		"display_light":
			var v := FontVariation.new()
			v.base_font = load("res://assets/fonts/CormorantGaramond-VF.ttf")
			v.variation_opentype = {"wght": 500}
			v.fallbacks = [_serif_sc(500)]
			f = v
		"italic":
			var v := FontVariation.new()
			v.base_font = load("res://assets/fonts/CormorantGaramond-Italic-VF.ttf")
			v.variation_opentype = {"wght": 500}
			v.fallbacks = [_serif_sc(400)]
			f = v
		"serif":
			f = _serif_sc(500)
		"mono":
			var v := FontVariation.new()
			v.base_font = load("res://assets/fonts/CourierPrime-Regular.ttf")
			v.fallbacks = [load("res://assets/fonts/NotoSansSC-Regular.ttf")]
			f = v
		"bold":
			f = load("res://assets/fonts/NotoSansSC-Bold.ttf")
		_:
			f = load("res://assets/fonts/NotoSansSC-Regular.ttf")
	_fonts[role] = f
	return f

static func _serif_sc(weight: int) -> Font:
	var v := FontVariation.new()
	v.base_font = load("res://assets/fonts/NotoSerifSC-VF.ttf")
	v.variation_opentype = {"wght": weight}
	v.fallbacks = [load("res://assets/fonts/NotoSansSC-Regular.ttf")]
	return v

# ---------------------------------------------------------------- the theme every control inherits
static func make() -> Theme:
	var t := Theme.new()
	t.default_font = font("body")
	t.default_font_size = 19
	t.set_color("font_color", "Label", CREAM)
	# buttons are words, not boxes: focus is brass text and a brass bookmark drawn by MenuItem; plain Buttons get a
	# soft dark fill on hover only
	var none := StyleBoxEmpty.new()
	var hover := StyleBoxFlat.new(); hover.bg_color = Color(BRASS.r, BRASS.g, BRASS.b, 0.1); hover.set_corner_radius_all(2)
	hover.set_content_margin_all(10)
	var normal := StyleBoxFlat.new(); normal.bg_color = Color(1, 1, 1, 0.035); normal.set_corner_radius_all(2); normal.set_content_margin_all(10)
	var pressed := hover.duplicate(); pressed.bg_color = Color(BRASS.r, BRASS.g, BRASS.b, 0.2)
	var disabled := normal.duplicate(); disabled.bg_color = Color(1, 1, 1, 0.015)
	for cls in ["Button", "OptionButton", "CheckButton", "CheckBox"]:
		t.set_stylebox("normal", cls, normal)
		t.set_stylebox("hover", cls, hover)
		t.set_stylebox("pressed", cls, pressed)
		t.set_stylebox("hover_pressed", cls, pressed)
		t.set_stylebox("disabled", cls, disabled)
		t.set_stylebox("focus", cls, _focus_box())
		t.set_color("font_color", cls, CREAM)
		t.set_color("font_hover_color", cls, Color(1.0, 0.96, 0.88))
		t.set_color("font_focus_color", cls, BRASS)
		t.set_color("font_pressed_color", cls, BRASS)
		t.set_color("font_disabled_color", cls, FAINT)
	# sliders: a groove and a brass grip, sized for a mouse and readable from a sofa
	var groove := StyleBoxFlat.new(); groove.bg_color = Color(1, 1, 1, 0.12); groove.content_margin_top = 3; groove.content_margin_bottom = 3
	var fill := StyleBoxFlat.new(); fill.bg_color = BRASS_DIM; fill.content_margin_top = 3; fill.content_margin_bottom = 3
	t.set_stylebox("slider", "HSlider", groove)
	t.set_stylebox("grabber_area", "HSlider", fill)
	t.set_stylebox("grabber_area_highlight", "HSlider", fill)
	t.set_icon("grabber", "HSlider", _dot(9, BRASS))
	t.set_icon("grabber_highlight", "HSlider", _dot(11, Color(0.95, 0.8, 0.5)))
	t.set_stylebox("focus", "HSlider", _focus_box())
	# lists and scrolling
	var sb := StyleBoxFlat.new(); sb.bg_color = Color(1, 1, 1, 0.08); sb.set_corner_radius_all(3)
	t.set_stylebox("scroll", "VScrollBar", StyleBoxEmpty.new())
	t.set_stylebox("grabber", "VScrollBar", sb)
	var sbh := sb.duplicate(); sbh.bg_color = Color(BRASS.r, BRASS.g, BRASS.b, 0.4)
	t.set_stylebox("grabber_highlight", "VScrollBar", sbh)
	t.set_stylebox("grabber_pressed", "VScrollBar", sbh)
	var pm := StyleBoxFlat.new(); pm.bg_color = Color(0.09, 0.07, 0.06, 0.98); pm.set_content_margin_all(8)
	t.set_stylebox("panel", "PopupMenu", pm)
	t.set_color("font_color", "PopupMenu", CREAM)
	t.set_color("font_hover_color", "PopupMenu", BRASS)
	t.set_stylebox("hover", "PopupMenu", hover)
	t.set_stylebox("panel", "PanelContainer", none)
	t.set_stylebox("panel", "TooltipPanel", pm)
	return t

static func _focus_box() -> StyleBox:
	# keyboard focus: a brass rule under the control, not a frame round it
	var f := StyleBoxFlat.new()
	f.bg_color = Color(0, 0, 0, 0)
	f.border_color = BRASS
	f.border_width_bottom = 2
	f.draw_center = false
	return f

static func _dot(r: int, c: Color) -> Texture2D:
	var img := Image.create(r * 2 + 2, r * 2 + 2, false, Image.FORMAT_RGBA8)
	for y in img.get_height():
		for x in img.get_width():
			var d := Vector2(x - r - 0.5, y - r - 0.5).length()
			img.set_pixel(x, y, Color(c.r, c.g, c.b, clampf(r - d + 0.5, 0.0, 1.0)))
	return ImageTexture.create_from_image(img)

# ---------------------------------------------------------------- building blocks
static func label(text: String, size := 19, color := CREAM, role := "body") -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_override("font", font(role))
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	return l

static func para(text: String, size := 18, color := DIM, role := "body") -> Label:
	var l := label(text, size, color, role)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return l

## A surface of material (see ui_material.gdshader). Fills its parent unless placed in a container.
static func surface(kind: int, tint := Color.WHITE, edge := 0.55) -> ColorRect:
	var r := ColorRect.new()
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/ui_material.gdshader")
	m.set_shader_parameter("kind", kind)
	m.set_shader_parameter("tint", tint)
	m.set_shader_parameter("edge_shade", edge)
	r.material = m
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return r

static func full(c: Control) -> Control:
	c.set_anchors_preset(Control.PRESET_FULL_RECT)
	return c

static func margin(all: int) -> MarginContainer:
	var m := MarginContainer.new()
	for s in ["left", "right", "top", "bottom"]:
		m.add_theme_constant_override("margin_" + s, all)
	return m

## A plain action button with a minimum target size that stays clickable at any UI scale.
static func button(text: String, cb: Callable, size := 19) -> Button:
	var b := Button.new()
	b.text = text
	b.add_theme_font_size_override("font_size", size)
	b.custom_minimum_size = Vector2(0, 44)
	b.focus_mode = Control.FOCUS_ALL
	if cb.is_valid():
		b.pressed.connect(cb)
	b.pressed.connect(func(): UISfx.play("confirm"))
	b.focus_entered.connect(func(): UISfx.play("move"))
	return b

# ---------------------------------------------------------------- shared formats
static func format_time(seconds: float) -> String:
	var s := int(seconds)
	return "%d:%02d:%02d" % [s / 3600, (s / 60) % 60, s % 60]

static func difficulty_name(id: String) -> String:
	return {"assisted": "辅助", "standard": "标准", "hardcore": "硬核"}.get(id, id)
