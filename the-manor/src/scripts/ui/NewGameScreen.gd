extends UIScreen
## New game: pick a difficulty, each one saying exactly what it changes (Story.damage_k / hearing_k / ribbons_needed /
## autosaves). Manual saves are never touched by starting over; the autosave slot is, so that is asked first.

var _choice := "standard"
var _cards := {}
var _detail: Label

const DIFF := {
	"assisted": ["Assisted", "辅助", "受到的伤害 ×0.6\n它的听觉范围 ×0.8\n打字机存档不消耗墨带\n章节之间自动保存"],
	"standard": ["Standard", "标准", "按设计的伤害和听觉\n打字机存档消耗一枚墨带\n章节之间自动保存"],
	"hardcore": ["Hardcore", "硬核", "受到的伤害 ×1.4\n它的听觉范围 ×1.25\n打字机存档消耗墨带\n没有自动保存"],
}

func _init() -> void:
	pauses_game = false
	dims_game = false

func build() -> void:
	var bg := UITheme.full(UITheme.surface(4, Color(1, 1, 1, 0.9), 0.0))
	add_child(bg)
	var col := VBoxContainer.new()
	col.anchor_left = 0.07; col.anchor_right = 0.93; col.anchor_top = 0.1; col.anchor_bottom = 0.92
	col.add_theme_constant_override("separation", 18)
	add_child(col)
	col.add_child(UITheme.label("New Game", 60, UITheme.CREAM, "display"))
	col.add_child(UITheme.label("选择难度。之后可以在设置里更改。", 19, UITheme.DIM, "serif"))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 28)
	row.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(row)
	for id in ["assisted", "standard", "hardcore"]:
		var card := Button.new()
		card.toggle_mode = true
		card.focus_mode = Control.FOCUS_ALL
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		card.custom_minimum_size = Vector2(240, 300)
		for st in ["normal", "hover", "pressed", "hover_pressed", "focus"]:
			card.add_theme_stylebox_override(st, StyleBoxEmpty.new())
		var paper := UITheme.full(UITheme.surface(0, Color(1, 1, 1, 1), 0.6))
		card.add_child(paper)
		var mark := ColorRect.new(); mark.name = "Mark"; mark.color = UITheme.BRASS; mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
		mark.anchor_right = 1.0; mark.offset_bottom = 4
		card.add_child(mark)
		var inner := UITheme.margin(28)
		UITheme.full(inner)
		inner.mouse_filter = Control.MOUSE_FILTER_IGNORE
		card.add_child(inner)
		var v := VBoxContainer.new(); v.mouse_filter = Control.MOUSE_FILTER_IGNORE
		v.add_theme_constant_override("separation", 8)
		inner.add_child(v)
		v.add_child(UITheme.label(DIFF[id][0], 40, UITheme.CREAM, "display"))
		v.add_child(UITheme.label(DIFF[id][1], 20, UITheme.DIM, "serif"))
		var d := UITheme.para(DIFF[id][2], 18, UITheme.DIM)
		d.mouse_filter = Control.MOUSE_FILTER_IGNORE
		v.add_child(d)
		for c in v.get_children():
			c.mouse_filter = Control.MOUSE_FILTER_IGNORE
		card.focus_entered.connect(func(): _pick(id); UISfx.play("move"))
		card.mouse_entered.connect(func(): card.grab_focus())
		card.pressed.connect(func(): _pick(id); _begin())
		row.add_child(card)
		_cards[id] = card
	_detail = UITheme.para("", 17, UITheme.FAINT)
	col.add_child(_detail)
	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 16)
	col.add_child(actions)
	var go := UITheme.button("开始新游戏", _begin, 21)
	go.custom_minimum_size.x = 260
	actions.add_child(go)
	var back := UITheme.button("返回", func(): ui.back(), 19)
	back.custom_minimum_size.x = 160
	actions.add_child(back)

func on_open(args: Dictionary) -> void:
	if not args.get("returning", false):
		_pick(Settings.get_v("difficulty"))
	var auto := Story.read_meta(Story.slot_path("auto"))
	_detail.text = "手动存档不会被覆盖。" + ("新游戏的自动存档会覆盖现有的自动存档（%s）。" % auto.get("chapter", "") if auto.valid else "")

func focus_default() -> void:
	_cards[_choice].grab_focus.call_deferred()

func _pick(id: String) -> void:
	_choice = id
	for k in _cards:
		_cards[k].button_pressed = k == id
		_cards[k].get_node("Mark").visible = k == id
		_cards[k].modulate = Color(1, 1, 1, 1) if k == id else Color(0.78, 0.76, 0.74, 1)

func _begin() -> void:
	var go := func():
		Settings.set_v("difficulty", _choice)
		Story.difficulty = _choice
		ui.start_requested.emit("manor")
	if Story.read_meta(Story.slot_path("auto")).valid and Story.autosaves_for(_choice):
		ui.confirm("开始新游戏", "现有的自动存档会在新游戏第一次自动保存时被替换。手动存档不受影响。", "开始", go)
	else:
		go.call()
