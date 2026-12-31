extends UIScreen
## Load and save share one page: the manor's records as a column of cards (the autosave, then six numbered files), the
## chosen one large on the right with its photograph, chapter, place, time played, date, kind and difficulty. Loading
## over a game in progress, overwriting a file and deleting one all ask first; deleting asks twice. A file that does not
## read is shown as damaged and cannot be loaded.

var mode := "load"            # "load" | "save"
var _on_slot: Callable
var _list: VBoxContainer
var _thumb: TextureRect
var _title: Label
var _info: Label
var _act: HBoxContainer
var _heading: Label
var _sel := {}
var _cards := []

func _init() -> void:
	pauses_game = true

func build() -> void:
	add_child(UITheme.full(UITheme.surface(2, Color(1, 1, 1, 0.97), 0.7)))
	var outer := HBoxContainer.new()
	outer.anchor_left = 0.05; outer.anchor_right = 0.95; outer.anchor_top = 0.07; outer.anchor_bottom = 0.93
	outer.add_theme_constant_override("separation", 40)
	add_child(outer)
	var left := VBoxContainer.new()
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.size_flags_stretch_ratio = 1.0
	left.add_theme_constant_override("separation", 14)
	outer.add_child(left)
	_heading = UITheme.label("Load Game", 52, UITheme.CREAM, "display")
	left.add_child(_heading)
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	left.add_child(scroll)
	_list = VBoxContainer.new()
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_list.add_theme_constant_override("separation", 10)
	scroll.add_child(_list)
	left.add_child(UITheme.button("返回", func(): ui.back()))
	# the record, large, on a sheet of archive paper
	var right := PanelContainer.new()
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.size_flags_stretch_ratio = 1.15
	right.add_child(UITheme.surface(1, Color.WHITE, 0.35))
	outer.add_child(right)
	var m := UITheme.margin(40)
	right.add_child(m)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 14)
	m.add_child(v)
	_thumb = TextureRect.new()
	_thumb.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_thumb.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_thumb.custom_minimum_size = Vector2(0, 260)
	_thumb.size_flags_vertical = Control.SIZE_EXPAND_FILL
	v.add_child(_thumb)
	_title = UITheme.label("", 34, UITheme.PAPER_INK, "display")
	_title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(_title)
	_info = UITheme.para("", 18, UITheme.PAPER_FADED, "mono")
	v.add_child(_info)
	_act = HBoxContainer.new()
	_act.add_theme_constant_override("separation", 12)
	v.add_child(_act)

func on_open(args: Dictionary) -> void:
	if args.has("mode"):
		mode = args.mode
		_on_slot = args.get("on_slot", Callable())
	pauses_game = true
	_heading.text = "Load Game" if mode == "load" else "Typewriter"
	_refresh()

func _refresh() -> void:
	for c in _list.get_children():
		c.queue_free()
	_cards.clear()
	var keep: String = str(_sel.get("slot", ""))
	_sel = {}
	for meta in Story.list_slots():
		if mode == "save" and str(meta.slot) == "auto":
			continue
		var card := _card(meta)
		_list.add_child(card)
		_cards.append([card, meta])
		if str(meta.slot) == keep:
			_sel = meta
	if _sel.is_empty() and not _cards.is_empty():
		_select(_cards[0][1])
	else:
		_select(_sel)

func focus_default() -> void:
	for pair in _cards:
		if str(pair[1].slot) == str(_sel.get("slot", "")):
			pair[0].grab_focus.call_deferred()
			return

## One record in the column: number, chapter, place, time. Damaged and empty files look it.
func _card(meta: Dictionary) -> Button:
	var b := Button.new()
	b.focus_mode = Control.FOCUS_ALL
	b.custom_minimum_size = Vector2(0, 96)
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for st in ["normal", "hover", "pressed", "hover_pressed", "focus"]:
		b.add_theme_stylebox_override(st, StyleBoxEmpty.new())
	var bg := UITheme.full(UITheme.surface(0, Color.WHITE, 0.5))
	b.add_child(bg)
	var mark := ColorRect.new(); mark.name = "Mark"; mark.color = UITheme.BRASS; mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mark.anchor_bottom = 1.0; mark.offset_right = 5; mark.visible = false
	b.add_child(mark)
	var row := HBoxContainer.new(); row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	row.anchor_right = 1.0; row.anchor_bottom = 1.0; row.offset_left = 22; row.offset_right = -18
	row.add_theme_constant_override("separation", 18)
	b.add_child(row)
	var num := UITheme.label("AUTO" if str(meta.slot) == "auto" else "No. %02d" % int(meta.slot), 18, UITheme.BRASS_DIM, "mono")
	num.custom_minimum_size.x = 90
	num.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	row.add_child(num)
	var v := VBoxContainer.new(); v.alignment = BoxContainer.ALIGNMENT_CENTER; v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(v)
	if not meta.exists:
		v.add_child(UITheme.label("空", 24, UITheme.FAINT, "serif"))
	elif not meta.valid:
		v.add_child(UITheme.label("存档损坏，无法读取", 22, UITheme.DANGER, "serif"))
	else:
		v.add_child(UITheme.label(meta.chapter, 24, UITheme.CREAM, "serif"))
		v.add_child(UITheme.label("%s　·　%s　·　%s" % [meta.location if meta.location != "" else "—", _when(meta.time), UITheme.format_time(meta.playtime)], 15, UITheme.DIM))
	for c in v.get_children():
		c.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.focus_entered.connect(func(): _select(meta); UISfx.play("move"))
	b.mouse_entered.connect(func(): b.grab_focus())
	b.pressed.connect(func(): _primary(meta))
	return b

func _select(meta: Dictionary) -> void:
	_sel = meta
	for pair in _cards:
		var on: bool = str(pair[1].slot) == str(meta.get("slot", ""))
		pair[0].get_node("Mark").visible = on
	for c in _act.get_children():
		c.queue_free()
	if meta.is_empty():
		return
	var tex: Texture2D = null
	if meta.get("thumb", "") != "":
		var img := Image.load_from_file(ProjectSettings.globalize_path(meta.thumb))
		if img:
			tex = ImageTexture.create_from_image(img)
	_thumb.texture = tex
	var label := "自动存档" if str(meta.slot) == "auto" else "档案 No. %02d" % int(meta.slot)
	if not meta.exists:
		_title.text = label + "　·　空"
		_info.text = "这个位置还没有记录。" if mode == "load" else "在这里写下新的记录。"
	elif not meta.valid:
		_title.text = label + "　·　损坏"
		_info.text = "文件无法读取，可能在写入时被中断。\n可以删除它，腾出这个位置。"
	else:
		_title.text = meta.chapter
		_info.text = "%s\n地点　%s\n时长　%s\n日期　%s\n类型　%s\n难度　%s" % [label, meta.location if meta.location != "" else "—", UITheme.format_time(meta.playtime),
			_when(meta.time), "自动" if meta.kind == "auto" else "手动（打字机）", UITheme.difficulty_name(meta.difficulty)]
	if mode == "load":
		var l := UITheme.button("读取", func(): _primary(meta), 20)
		l.disabled = not meta.valid
		_act.add_child(l)
	else:
		_act.add_child(UITheme.button("覆盖保存" if meta.exists else "保存到这里", func(): _primary(meta), 20))
	if meta.exists:
		_act.add_child(UITheme.button("删除", func(): _delete(meta), 18))

func _primary(meta: Dictionary) -> void:
	if mode == "load":
		if not meta.valid:
			UISfx.play("error")
			return
		var go := func():
			Story.save_path = meta.path
			ui.close_all()
			ui.start_requested.emit("manor_load")
		if ui.in_game:
			ui.confirm("读取进度", "读取「%s」。当前上次保存之后的进度会丢失。" % meta.chapter, "读取", go, true)
		else:
			go.call()
		return
	var write := func():
		ui.back()
		if _on_slot.is_valid():
			_on_slot.call(meta.path)
	if meta.exists:
		ui.confirm("覆盖存档", "用现在的进度替换「%s」？" % (meta.get("chapter", "") if meta.valid else "损坏的存档"), "覆盖", write, true)
	else:
		write.call()

func _delete(meta: Dictionary) -> void:
	ui.confirm("删除存档", "删除这个记录？", "删除", func():
		ui.confirm("永久删除", "删除之后无法恢复。确定吗？", "永久删除", func():
			Story.delete_save(meta.path)
			ui.toast("存档已删除")
			_refresh(), true), true)

static func _when(iso: String) -> String:
	return iso.replace("T", "  ").substr(0, 17) if iso != "" else "—"
