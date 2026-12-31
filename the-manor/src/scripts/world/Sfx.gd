class_name Sfx
extends RefCounted
## Sounds stay loaded once used. load() on a stream nothing else holds reads the file again on the main thread,
## which is a hitch on every footstep.

static var _cache := {}

static func get_stream(file: String) -> AudioStream:
	if not _cache.has(file):
		var path := ("res://assets/audio/gen/" if file.ends_with(".wav") else "res://assets/audio/") + file
		_cache[file] = load(path) if ResourceLoader.exists(path) else null
	return _cache[file]
