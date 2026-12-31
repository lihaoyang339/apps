extends UIScreen
## Esc in play: the world stops behind smoked glass. Left, the entries; right, where he is in the story.

var _chapter: Label
var _objective: Label
var _time: Label
var _diff: Label

func build() -> void:
	var col := VBoxContainer.new()
	col.anchor_left = 0.07; col.anchor_right = 0.45; col.anchor_top = 0.12; col.anchor_bottom = 0.92
	col.add_theme_constant_override("separation", 2)
	add_child(col)
	col.add_child(UITheme.label("Paused", 64, UITheme.CREAM, "display"))
	var gap := Control.new(); gap.custom_minimum_size.y = 30
	col.add_child(gap)
	for e in [["Resume", "继续", func(): ui.back()],
			["Inventory", "背包", func(): ui.open("inventory")],
			["Map", "地图", func(): ui.open("map")],
			["Documents", "文件", func(): ui.open("documents")],
			["Options", "设置", func(): ui.open("options")],
			["Load Game", "读取进度", func(): ui.open("slots", {"mode": "load"})],
			["Main Menu", "返回主菜单", func(): ui.ask_main_menu()]]:
		var it := MenuItem.new(e[0], e[1], 30)
		it.pressed.connect(e[2])
		col.add_child(it)
	var side := VBoxContainer.new()
	side.anchor_left = 0.56; side.anchor_right = 0.93; side.anchor_top = 0.16; side.anchor_bottom = 0.9
	side.add_theme_constant_override("separation", 10)
	add_child(side)
	side.add_child(UITheme.label("当前章节", 15, UITheme.FAINT, "serif"))
	_chapter = UITheme.label("", 30, UITheme.CREAM, "display")
	side.add_child(_chapter)
	var g2 := Control.new(); g2.custom_minimum_size.y = 18
	side.add_child(g2)
	side.add_child(UITheme.label("目标", 15, UITheme.FAINT, "serif"))
	_objective = UITheme.para("", 21, UITheme.CREAM, "serif")
	side.add_child(_objective)
	var g3 := Control.new(); g3.custom_minimum_size.y = 18
	side.add_child(g3)
	_time = UITheme.label("", 17, UITheme.DIM, "mono")
	side.add_child(_time)
	_diff = UITheme.label("", 17, UITheme.DIM, "mono")
	side.add_child(_diff)

func on_open(_args: Dictionary) -> void:
	_chapter.text = Story.chapter()
	_objective.text = Story.objective if Story.objective != "" else "—"
	_time.text = "游戏时长　" + UITheme.format_time(Story.playtime)
	_diff.text = "难度　　　" + UITheme.difficulty_name(Story.difficulty)
