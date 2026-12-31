extends Node
## Everything that has to survive a save: story flags, one-shot triggers, opened locks, taken items, explored
## rooms, the current objective, documents read, difficulty and play time (production bible §0.2, §17.1). Reading a
## save must never re-lock a door, duplicate an item or replay a scene, so all of those go through here.
## Saves: six manual slots written at a typewriter, one autosave slot the game writes at chapter breaks. Each is a JSON
## file (written to a temporary file, then renamed over the old one) with a thumbnail beside it.

signal objective_changed(text: String)
signal flag_changed(key: String)
signal saved(path: String, kind: String)

const SAVE_DIR := "user://saves"
const SLOTS := 6
const VERSION := 3         # 3: difficulty, play time, documents, metadata. 2: V4 house layout (older positions mean nothing)
const DIFFICULTIES := ["assisted", "standard", "hardcore"]
# chapter shown on a save card, from the furthest story flag reached
const CHAPTERS := [["ch5.done", "终章 · 衣柜"], ["ch4.done", "第五幕 · 衣柜"], ["ch3.done", "第四幕 · 楼上"], ["ch2.done", "第三幕 · 地下"],
	["CH1_DONE", "第二幕 · 仆人区"], ["SH03", "第一幕 · 宅子"]]

var flags := {}          # "story.radioMessageHeard" -> value
var fired := {}          # trigger id -> true
var unlocked := {}       # lock id -> true
var taken := {}          # entity id -> true
var explored := {}       # room id -> true
var docs := {}           # document id -> true (Documents)
var objective := ""
var difficulty := "standard"
var playtime := 0.0      # seconds of play in this run, paused time excluded
var save_dir := SAVE_DIR
var save_path := SAVE_DIR + "/slot1.json"   # the file "manor_load" reads; tests point this elsewhere and never touch a player's

func reset() -> void:
	flags = {}; fired = {}; unlocked = {}; taken = {}; explored = {}; docs = {}; objective = ""; playtime = 0.0

func set_flag(key: String, value = true) -> void:
	flags[key] = value
	flag_changed.emit(key)

func flag(key: String, default = false):
	return flags.get(key, default)

## True the first time only, across saves.
func once(id: String) -> bool:
	if fired.has(id):
		return false
	fired[id] = true
	return true

func set_objective(text: String) -> void:
	if text == objective:
		return
	objective = text
	objective_changed.emit(text)

func chapter() -> String:
	for c in CHAPTERS:
		if flags.has(c[0]) or fired.has(c[0]):
			return c[1]
	return "序章 · 山路"

# ---------------------------------------------------------------- slots
func slot_path(slot) -> String:
	return save_dir.path_join("auto.json" if str(slot) == "auto" else "slot%d.json" % int(slot))

func has_save() -> bool:
	return FileAccess.file_exists(save_path)

## What a save card shows, read without loading the game. {exists, valid, path, slot, kind, time, unix, chapter,
## location, playtime, difficulty, thumb}. A file that does not parse, or lacks the game block, is shown as damaged.
func read_meta(path: String) -> Dictionary:
	var out := {"path": path, "exists": FileAccess.file_exists(path), "valid": false}
	if not out.exists:
		return out
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not parsed is Dictionary or not parsed.has("game") or not parsed.has("player") or int(parsed.get("version", 0)) < 1:
		return out
	var meta: Dictionary = parsed.get("meta", {})
	out.valid = true
	out.kind = meta.get("kind", "manual")
	out.time = parsed.get("time", "")
	out.unix = float(meta.get("unix", Time.get_unix_time_from_datetime_string(str(parsed.get("time", "1970-01-01T00:00:00")))))
	out.chapter = meta.get("chapter", "")
	out.location = meta.get("location", "")
	out.playtime = float(parsed.get("playtime", 0.0))
	out.difficulty = parsed.get("difficulty", "standard")
	var thumb := path.get_basename() + ".png"
	out.thumb = thumb if FileAccess.file_exists(thumb) else ""
	return out

func list_slots() -> Array:
	var out := [read_meta(slot_path("auto"))]
	out[0].slot = "auto"
	for i in range(1, SLOTS + 1):
		var m := read_meta(slot_path(i))
		m.slot = i
		out.append(m)
	return out

## The most recent valid save of any kind: what CONTINUE loads.
func latest() -> Dictionary:
	var best := {}
	for m in list_slots():
		if m.valid and (best.is_empty() or float(m.unix) > float(best.unix)):
			best = m
	return best

func save_game(player: Player, path := "", kind := "manual", location := "", thumb: Image = null) -> bool:
	if path == "":
		path = save_path
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var data := {"version": VERSION, "time": Time.get_datetime_string_from_system(), "flags": flags, "fired": fired, "unlocked": unlocked,
		"taken": taken, "explored": explored, "docs": docs, "objective": objective, "difficulty": difficulty, "playtime": playtime,
		"game": Game.to_dict(),
		"meta": {"kind": kind, "unix": Time.get_unix_time_from_system(), "chapter": chapter(), "location": location},
		"player": {"x": player.global_position.x, "y": player.global_position.y, "z": player.global_position.z, "yaw": player.cam_yaw, "pitch": player.cam_pitch}}
	# write beside, then swap in: a crash mid-write leaves the old save, never half a new one
	var tmp := path + ".tmp"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify(data, "  "))
	f.close()
	if DirAccess.rename_absolute(tmp, path) != OK:
		return false
	if thumb:
		thumb.save_png(path.get_basename() + ".png")
	saved.emit(path, kind)
	return true

func delete_save(path: String) -> void:
	for p in [path, path.get_basename() + ".png"]:
		if FileAccess.file_exists(p):
			DirAccess.remove_absolute(p)

## Restores everything but the player transform, which needs the level; returns the "player" block ({} if unreadable).
func load_game(path := "") -> Dictionary:
	if path == "":
		path = save_path
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not parsed is Dictionary or int(parsed.get("version", 0)) < 1 or not parsed.has("game"):
		return {}
	flags = parsed.flags; fired = parsed.fired; unlocked = parsed.unlocked; taken = parsed.taken; explored = parsed.explored
	docs = parsed.get("docs", {})
	objective = parsed.objective
	difficulty = parsed.get("difficulty", "standard")
	playtime = float(parsed.get("playtime", 0.0))
	Game.from_dict(parsed.game)
	objective_changed.emit(objective)
	if int(parsed.version) < 2:
		parsed.player["relocate"] = true
	return parsed.player

# ---------------------------------------------------------------- difficulty: what it actually changes
## How hard he is hit, how far The Listener hears, whether saving costs a ribbon, whether the game saves for you.
func damage_k() -> float:
	return {"assisted": 0.6, "standard": 1.0, "hardcore": 1.4}.get(difficulty, 1.0)

func hearing_k() -> float:
	return {"assisted": 0.8, "standard": 1.0, "hardcore": 1.25}.get(difficulty, 1.0)

func ribbons_needed() -> bool:
	return difficulty != "assisted"

func autosaves() -> bool:
	return difficulty != "hardcore"

func autosaves_for(d: String) -> bool:
	return d != "hardcore"

# ---------------------------------------------------------------- profile: what outlives a run (EXTRAS)
const PROFILE := "user://profile.cfg"

func record_ending(id: String, seconds: float) -> void:
	var c := ConfigFile.new()
	c.load(PROFILE)
	c.set_value("endings", id, true)
	c.set_value("stats", "completions", int(c.get_value("stats", "completions", 0)) + 1)
	var best: float = c.get_value("stats", "best_time", 0.0)
	if best <= 0.0 or seconds < best:
		c.set_value("stats", "best_time", seconds)
	c.save(PROFILE)

func profile() -> Dictionary:
	var c := ConfigFile.new()
	c.load(PROFILE)
	var endings := {}
	if c.has_section("endings"):
		for k in c.get_section_keys("endings"):
			endings[k] = true
	return {"endings": endings, "completions": int(c.get_value("stats", "completions", 0)), "best_time": float(c.get_value("stats", "best_time", 0.0))}
