class_name UISfx
extends RefCounted
## The UI's sounds, on the UI bus: paper and brass, not beeps. A moved selection is a soft rustle of a page, a choice is
## the click of a brass catch, going back is a page laid down.

const SOUNDS := {
	"move": ["cloth_0.wav", -22.0, 1.7],
	"confirm": ["sg_shell_in.wav", -14.0, 1.35],
	"back": ["cloth_1.wav", -18.0, 1.15],
	"open": ["cloth_2.wav", -14.0, 0.95],
	"error": ["door_lockeddoorhandlejiggle.mp3", -20.0, 1.4],
	"save": ["sg_close.wav", -12.0, 1.1],
}
static var _players: Array = []
static var _next := 0
static var muted := false     # tests

static func play(name: String) -> void:
	if muted or not SOUNDS.has(name):
		return
	var tree := Engine.get_main_loop() as SceneTree
	if tree == null or tree.root == null:
		return
	if _players.is_empty():
		for i in 4:
			var p := AudioStreamPlayer.new()
			p.bus = "UI" if AudioServer.get_bus_index("UI") >= 0 else "Master"
			p.process_mode = Node.PROCESS_MODE_ALWAYS
			tree.root.add_child.call_deferred(p)
			_players.append(p)
	var s: Array = SOUNDS[name]
	var p: AudioStreamPlayer = _players[_next]
	_next = (_next + 1) % _players.size()
	if not p.is_inside_tree():
		return
	p.stream = Sfx.get_stream(s[0])
	p.volume_db = s[1]
	p.pitch_scale = s[2] * randf_range(0.97, 1.03)
	p.play()
