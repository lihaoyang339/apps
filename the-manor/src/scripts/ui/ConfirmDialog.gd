extends UIScreen
## A yes/no question laid over whatever is open: a card of paper in the middle of a darkened screen. A dangerous choice
## (losing progress, deleting) starts with focus on the safe answer.

var _title: Label
var _body: Label
var _yes: Button
var _no: Button
var _on_yes: Callable
var _on_no: Callable
var _danger := false

func _init() -> void:
	pauses_game = true

func build() -> void:
	var dim := UITheme.full(ColorRect.new()); dim.color = Color(0, 0, 0, 0.6)
	add_child(dim)
	var card := PanelContainer.new()
	card.set_anchors_preset(Control.PRESET_CENTER)
	card.custom_minimum_size = Vector2(620, 0)
	card.grow_horizontal = Control.GROW_DIRECTION_BOTH
	card.grow_vertical = Control.GROW_DIRECTION_BOTH
	add_child(card)
	card.add_child(UITheme.surface(0, Color.WHITE, 0.6))
	var m := UITheme.margin(40)
	card.add_child(m)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 18)
	m.add_child(v)
	_title = UITheme.label("", 36, UITheme.CREAM, "display")
	v.add_child(_title)
	_body = UITheme.para("", 19, UITheme.DIM)
	_body.custom_minimum_size.x = 540
	v.add_child(_body)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_END
	row.add_theme_constant_override("separation", 14)
	v.add_child(row)
	_no = UITheme.button("取消", _decline, 19)
	_no.custom_minimum_size.x = 150
	row.add_child(_no)
	_yes = UITheme.button("确定", _accept, 19)
	_yes.custom_minimum_size.x = 170
	row.add_child(_yes)

func on_open(args: Dictionary) -> void:
	if args.get("returning", false):
		return
	_title.text = args.get("title", "")
	_body.text = args.get("body", "")
	_yes.text = args.get("yes", "确定")
	_on_yes = args.get("on_yes", Callable())
	_on_no = args.get("on_no", Callable())
	_no.text = args.get("no", "取消")
	_danger = args.get("danger", false)
	_yes.add_theme_color_override("font_color", UITheme.DANGER.lightened(0.25) if _danger else UITheme.CREAM)

func focus_default() -> void:
	(_no if _danger else _yes).grab_focus.call_deferred()

func _accept() -> void:
	var cb := _on_yes
	ui.back()
	if cb.is_valid():
		cb.call()

func _decline() -> void:
	var cb := _on_no
	ui.back()
	if cb.is_valid():
		cb.call()

## Esc is the same as No.
func on_back() -> bool:
	if _on_no.is_valid():
		_decline()
		return true
	return false
