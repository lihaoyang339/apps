class_name UIScreen
extends Control
## One page of the UI. The controller (UI.gd) keeps a stack of these: opening pushes, Esc / back pops, and the page on top
## owns focus. A page builds itself once (build) and refreshes from live game data every time it opens (on_open).

var ui                     # the UI controller
var pauses_game := true    # the world stops while this page is up
var dims_game := true      # darken whatever is behind it
var _built := false

func setup(controller) -> void:
	ui = controller
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	visible = false

func open(args := {}) -> void:
	if not _built:
		build()
		_built = true
	visible = true
	on_open(args)
	focus_default()

func close() -> void:
	visible = false
	on_close()

## Build the controls once.
func build() -> void:
	pass

## Refresh from the game every time it is shown.
func on_open(_args: Dictionary) -> void:
	pass

func on_close() -> void:
	pass

## Esc on this page. Return true when handled (e.g. a sub-view went back a level), false to let the controller pop it.
func on_back() -> bool:
	return false

## Keyboard focus goes to the first thing worth pressing.
func focus_default() -> void:
	var c := _first_focusable(self)
	if c:
		c.grab_focus.call_deferred()

func _first_focusable(n: Node) -> Control:
	for ch in n.get_children():
		if ch is Control and ch.visible:
			if ch.focus_mode == Control.FOCUS_ALL and not (ch is BaseButton and ch.disabled):
				return ch
			var deep := _first_focusable(ch)
			if deep:
				return deep
	return null

## Left/right page switching keys (Q/E or Tab, as the page wants), routed by the controller.
func on_page(_dir: int) -> void:
	pass
