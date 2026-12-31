extends UIScreen
## The benchmark's result over the level it ran on.

var _text: Label

func build() -> void:
	var card := PanelContainer.new()
	card.set_anchors_preset(Control.PRESET_CENTER)
	card.grow_horizontal = Control.GROW_DIRECTION_BOTH; card.grow_vertical = Control.GROW_DIRECTION_BOTH
	card.custom_minimum_size = Vector2(640, 0)
	add_child(card)
	card.add_child(UITheme.surface(1, Color.WHITE, 0.35))
	var m := UITheme.margin(40)
	card.add_child(m)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 16)
	m.add_child(v)
	v.add_child(UITheme.label("Benchmark", 40, UITheme.PAPER_INK, "display"))
	_text = UITheme.para("", 18, UITheme.PAPER_INK, "mono")
	v.add_child(_text)
	v.add_child(UITheme.button("返回主菜单", func(): ui.close_all(); ui.menu_requested.emit(), 19))

func on_open(args: Dictionary) -> void:
	var r: Dictionary = args.get("report", {})
	var lines := []
	for k in ["avg_fps", "p1_low_fps", "p01_low_fps", "frame_ms_avg", "frame_ms_p99", "render_scale", "upscaler", "resolution", "minutes"]:
		if r.has(k):
			lines.append("%-14s %s" % [k, str(r[k])])
	if lines.is_empty():
		for k in r:
			if not (r[k] is Dictionary or r[k] is Array):
				lines.append("%-14s %s" % [k, str(r[k])])
	_text.text = "\n".join(lines)

func on_back() -> bool:
	ui.close_all()
	ui.menu_requested.emit()
	return true
