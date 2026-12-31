class_name MenuItem
extends Button
## A menu entry set in type, not in a box: a large serif word with a small line under it. Focused or hovered, it turns
## brass, eases a step to the right and a brass bookmark appears at its edge. Mouse and keyboard focus are one state.

var title := ""
var sub := ""
var _mark: ColorRect
var _shift := 0.0
var _title_lbl: Label
var _sub_lbl: Label

func _init(p_title: String, p_sub := "", size := 34) -> void:
	title = p_title
	sub = p_sub
	flat = true
	focus_mode = Control.FOCUS_ALL
	alignment = HORIZONTAL_ALIGNMENT_LEFT
	custom_minimum_size = Vector2(320, size * 1.25 + (22 if sub != "" else 6))
	add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	for st in ["normal", "hover", "pressed", "hover_pressed", "disabled"]:
		add_theme_stylebox_override(st, StyleBoxEmpty.new())
	var box := VBoxContainer.new()
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	box.position = Vector2(22, 0)
	box.add_theme_constant_override("separation", -4)
	add_child(box)
	_title_lbl = UITheme.label(title, size, UITheme.CREAM, "display")
	box.add_child(_title_lbl)
	if sub != "":
		_sub_lbl = UITheme.label(sub, 15, UITheme.FAINT, "serif")
		box.add_child(_sub_lbl)
	_mark = ColorRect.new()
	_mark.color = UITheme.BRASS
	_mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_mark.size = Vector2(4, size * 0.9)
	_mark.position = Vector2(0, size * 0.22)
	_mark.modulate.a = 0.0
	add_child(_mark)
	focus_entered.connect(_lit.bind(true))
	focus_exited.connect(_lit.bind(false))
	mouse_entered.connect(func(): if not disabled: grab_focus())
	pressed.connect(func(): UISfx.play("confirm"))

func _lit(on: bool) -> void:
	if on:
		UISfx.play("move")
	var tw := create_tween().set_parallel().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(self, "_shift", 12.0 if on else 0.0, 0.18)
	tw.tween_property(_mark, "modulate:a", 1.0 if on else 0.0, 0.18)
	_title_lbl.add_theme_color_override("font_color", UITheme.BRASS if on else (UITheme.FAINT if disabled else UITheme.CREAM))
	if _sub_lbl:
		_sub_lbl.add_theme_color_override("font_color", UITheme.DIM if on else UITheme.FAINT)

func _process(_d: float) -> void:
	_title_lbl.get_parent().position.x = 22.0 + _shift

func set_enabled(on: bool) -> void:
	disabled = not on
	focus_mode = Control.FOCUS_ALL if on else Control.FOCUS_NONE
	_title_lbl.add_theme_color_override("font_color", UITheme.CREAM if on else UITheme.FAINT)
