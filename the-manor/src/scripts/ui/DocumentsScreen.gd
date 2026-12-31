extends UIScreen
## Documents found so far (Story.docs), listed by kind on the left; the open one on the right laid out as what it is:
## a typed file and a transcript in typewriter type, a letter or diary in a book hand on paper, a drawing on drawing
## paper. Pages turn with Q/E, + and - change the type size.

var _list: VBoxContainer
var _sheet: ColorRect
var _title: Label
var _meta: Label
var _body: Label
var _page_lbl: Label
var _empty: Label
var _id := ""
var _page := 0
var _zoom := 1.0
var _btns := {}
var _right: Control

func build() -> void:
	add_child(UITheme.full(UITheme.surface(2, Color(1, 1, 1, 0.97), 0.7)))
	var outer := HBoxContainer.new()
	outer.anchor_left = 0.05; outer.anchor_right = 0.95; outer.anchor_top = 0.07; outer.anchor_bottom = 0.93
	outer.add_theme_constant_override("separation", 40)
	add_child(outer)
	var left := VBoxContainer.new()
	left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left.add_theme_constant_override("separation", 12)
	outer.add_child(left)
	left.add_child(UITheme.label("Documents", 52, UITheme.CREAM, "display"))
	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	left.add_child(scroll)
	_list = VBoxContainer.new()
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_list.add_theme_constant_override("separation", 4)
	scroll.add_child(_list)
	left.add_child(UITheme.button("返回", func(): ui.back()))
	var right := PanelContainer.new()
	_right = right
	right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right.size_flags_stretch_ratio = 1.5
	outer.add_child(right)
	_sheet = UITheme.surface(1, Color.WHITE, 0.35)
	right.add_child(_sheet)
	var m := UITheme.margin(48)
	right.add_child(m)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 12)
	m.add_child(v)
	_title = UITheme.label("", 36, UITheme.PAPER_INK, "display")
	_title.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(_title)
	_meta = UITheme.label("", 15, UITheme.PAPER_FADED, "mono")
	v.add_child(_meta)
	var bs := ScrollContainer.new()
	bs.size_flags_vertical = Control.SIZE_EXPAND_FILL
	bs.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	v.add_child(bs)
	_body = UITheme.para("", 20, UITheme.PAPER_INK)
	bs.add_child(_body)
	var foot := HBoxContainer.new()
	foot.add_theme_constant_override("separation", 10)
	v.add_child(foot)
	for e in [["‹ 上一页", func(): on_page(-1)], ["下一页 ›", func(): on_page(1)], ["A−", func(): _set_zoom(-0.1)], ["A+", func(): _set_zoom(0.1)]]:
		var b := UITheme.button(e[0], e[1], 17)
		b.add_theme_color_override("font_color", UITheme.PAPER_INK)
		foot.add_child(b)
	_page_lbl = UITheme.label("", 15, UITheme.PAPER_FADED, "mono")
	_page_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_page_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	_page_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	foot.add_child(_page_lbl)
	_empty = UITheme.para("还没有找到任何文件。\n录音、笔记、图纸，读过一次就会收在这里。", 20, UITheme.DIM, "serif")
	_empty.anchor_left = 0.5; _empty.anchor_right = 0.92; _empty.anchor_top = 0.3
	add_child(_empty)

func on_open(args: Dictionary) -> void:
	for c in _list.get_children():
		c.queue_free()
	_btns.clear()
	var found := []
	for id in Documents.DOCS:
		if Story.docs.has(id):
			found.append(id)
	_empty.visible = found.is_empty()
	_right.visible = not found.is_empty()
	var last_kind := ""
	for id in found:
		var d: Dictionary = Documents.DOCS[id]
		if d.kind != last_kind:
			last_kind = d.kind
			var h := UITheme.label(Documents.KIND_NAMES.get(d.kind, d.kind), 15, UITheme.BRASS_DIM, "serif")
			h.custom_minimum_size.y = 34
			h.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
			_list.add_child(h)
		var doc_id: String = id
		var b := UITheme.button(d.title, func(): _read(doc_id), 19)
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.flat = true
		b.focus_entered.connect(func(): _read(doc_id))
		_list.add_child(b)
		_btns[id] = b
	if args.has("id") and Story.docs.has(args.id):
		_id = args.id
	if not Story.docs.has(_id) and not found.is_empty():
		_id = found[0]
	if _id != "":
		_read(_id)

func focus_default() -> void:
	if _btns.has(_id):
		_btns[_id].grab_focus.call_deferred()
	else:
		super.focus_default()

func _read(id: String) -> void:
	if id != _id:
		_page = 0
	_id = id
	var d: Dictionary = Documents.DOCS[id]
	_title.text = d.title
	_meta.text = "%s　·　%s　·　%s" % [Documents.KIND_NAMES.get(d.kind, d.kind), d.source, d.date if d.date != "" else "日期不明"]
	var kind: String = d.kind
	var mat: ShaderMaterial = _sheet.material
	mat.set_shader_parameter("kind", 3 if kind == "drawing" else 1)
	var role := "mono" if kind in ["typed", "transcript", "record"] else ("italic" if kind in ["handwritten", "diary"] else "serif")
	_body.add_theme_font_override("font", UITheme.font(role))
	_show_page()
	for k in _btns:
		_btns[k].add_theme_color_override("font_color", UITheme.BRASS if k == id else UITheme.CREAM)

func _show_page() -> void:
	if _id == "":
		return
	var pages: Array = Documents.DOCS[_id].get("pages", [""])
	_page = clampi(_page, 0, pages.size() - 1)
	_body.text = pages[_page]
	_body.add_theme_font_size_override("font_size", int(21 * _zoom))
	_page_lbl.text = "%d / %d" % [_page + 1, pages.size()]

func on_page(dir: int) -> void:
	_page += dir
	UISfx.play("move")
	_show_page()

func _set_zoom(d: float) -> void:
	_zoom = clampf(_zoom + d, 0.8, 1.6)
	_show_page()

func _unhandled_key_input(e: InputEvent) -> void:
	if not visible or not e.pressed:
		return
	if e.keycode in [KEY_EQUAL, KEY_KP_ADD, KEY_PLUS]:
		_set_zoom(0.1)
	elif e.keycode in [KEY_MINUS, KEY_KP_SUBTRACT]:
		_set_zoom(-0.1)
