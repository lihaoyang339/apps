extends UIScreen
## The end of a run: the ending's name and what happened, the run's numbers, what it unlocked. Recorded in the profile
## when shown (Story.record_ending), so EXTRAS can count it.

var _name: Label
var _desc: Label
var _stats: Label
var _unlock: Label

func _init() -> void:
	dims_game = true

func build() -> void:
	var bg := UITheme.full(ColorRect.new()); bg.color = Color(0.02, 0.016, 0.014, 0.96)
	add_child(bg)
	var col := VBoxContainer.new()
	col.anchor_left = 0.12; col.anchor_right = 0.7; col.anchor_top = 0.14; col.anchor_bottom = 0.9
	col.add_theme_constant_override("separation", 14)
	add_child(col)
	col.add_child(UITheme.label("结局", 18, UITheme.BRASS_DIM, "serif"))
	_name = UITheme.label("", 66, UITheme.CREAM, "display")
	col.add_child(_name)
	_desc = UITheme.para("", 21, UITheme.DIM, "serif")
	col.add_child(_desc)
	var gap := Control.new(); gap.custom_minimum_size.y = 20
	col.add_child(gap)
	_stats = UITheme.para("", 18, UITheme.DIM, "mono")
	col.add_child(_stats)
	_unlock = UITheme.para("", 17, UITheme.BRASS, "serif")
	col.add_child(_unlock)
	var fill := Control.new(); fill.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(fill)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 16)
	col.add_child(row)
	var mm := UITheme.button("返回主菜单", func(): ui.close_all(); ui.menu_requested.emit(), 20)
	mm.custom_minimum_size.x = 220
	row.add_child(mm)
	var ng := UITheme.button("新游戏", func(): ui.close_all(); ui.menu_requested.emit(); ui.open.call_deferred("new_game"), 20)
	ng.custom_minimum_size.x = 180
	row.add_child(ng)

func on_open(args: Dictionary) -> void:
	if args.get("returning", false):
		return
	var first: bool = not Story.profile().endings.has(args.get("id", ""))
	Story.record_ending(args.get("id", "slice"), Story.playtime)
	_name.text = args.get("name", "")
	_desc.text = args.get("text", "")
	_stats.text = "游戏时长　%s\n难度　　　%s\n找到文件　%d / %d\n探索房间　%d" % [UITheme.format_time(Story.playtime), UITheme.difficulty_name(Story.difficulty),
		Story.docs.size(), Documents.DOCS.size(), Story.explored.size()]
	_unlock.text = "已解锁：额外内容 · 统计" if first else ""

func on_back() -> bool:
	return true
