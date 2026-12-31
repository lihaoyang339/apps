extends UIScreen
## EXTRAS: only what exists. Statistics open after a run is finished; the rest says plainly that it is not in this
## build. The developer views (art slice, greybox, benchmark) stay reachable from here.

var _stats: Label

func build() -> void:
	add_child(UITheme.full(UITheme.surface(2, Color(1, 1, 1, 0.97), 0.7)))
	var col := VBoxContainer.new()
	col.anchor_left = 0.07; col.anchor_right = 0.6; col.anchor_top = 0.1; col.anchor_bottom = 0.92
	col.add_theme_constant_override("separation", 14)
	add_child(col)
	col.add_child(UITheme.label("Extras", 60, UITheme.CREAM, "display"))
	col.add_child(UITheme.label("统计", 24, UITheme.CREAM, "serif"))
	_stats = UITheme.para("", 18, UITheme.DIM, "mono")
	col.add_child(_stats)
	for e in [["概念美术", "这个版本里还没有。"], ["音乐", "这个版本里还没有。"], ["额外难度", "这个版本里还没有。"]]:
		var h := HBoxContainer.new()
		h.add_theme_constant_override("separation", 20)
		var n := UITheme.label(e[0], 22, UITheme.FAINT, "serif"); n.custom_minimum_size.x = 160
		h.add_child(n)
		h.add_child(UITheme.label(e[1], 17, UITheme.FAINT))
		col.add_child(h)
	var g := Control.new(); g.custom_minimum_size.y = 16
	col.add_child(g)
	col.add_child(UITheme.label("开发者视图", 18, UITheme.FAINT, "serif"))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	col.add_child(row)
	for e in [["美术切片", "artslice"], ["全楼灰盒", "wrenfield"], ["性能测试（2 分钟）", "bench"]]:
		var lv: String = e[1]
		row.add_child(UITheme.button(e[0], func(): ui.close_all(); ui.start_requested.emit(lv), 18))
	var fill := Control.new(); fill.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(fill)
	col.add_child(UITheme.button("返回", func(): ui.back()))

func on_open(_args: Dictionary) -> void:
	var p := Story.profile()
	if p.completions <= 0:
		_stats.text = "通关一次之后解锁。"
		return
	_stats.text = "通关次数　%d\n最快通关　%s\n已见结局　%d" % [p.completions, UITheme.format_time(p.best_time), p.endings.size()]
