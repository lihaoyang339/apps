extends Node
## Session state: inventory, health, weapons, subtitles. UI and actors talk through these signals.
## Daniel is an ordinary man: a new game starts empty-handed (production bible §0.1, §5, §9).

signal message(text: String, seconds: float)
signal inventory_changed
signal health_changed(hp: float)
signal weapon_changed(id: String)
signal ammo_changed(mag: int, reserve: int)

const BAG_SLOTS := 8
const ITEMS := {
	"flashlight": {"name": "手电筒", "desc": "车上手套箱里的旧手电。", "kind": "key", "icon": "◐"},
	"fire_poker": {"name": "火钳", "desc": "壁炉边的铁火钳。能打断它，打不死它。", "kind": "weapon", "icon": "/"},
	"shotgun": {"name": "老式猎枪", "desc": "只能装 2 发，声音很大。能让它踉跄，杀不死它。", "kind": "weapon", "icon": "="},
	"shell": {"name": "霰弹", "desc": "猎枪弹药。", "kind": "ammo", "icon": "▪"},
	"bandage": {"name": "绷带", "desc": "恢复 20 体力。", "kind": "heal", "heal": 20.0, "icon": "+"},
	"herb": {"name": "草药", "desc": "恢复 25 体力。", "kind": "heal", "heal": 25.0, "icon": "♣"},
	"medkit": {"name": "急救包", "desc": "恢复 45 体力。", "kind": "heal", "heal": 45.0, "icon": "✚"},
	"spray": {"name": "急救喷雾", "desc": "恢复全部体力。", "kind": "heal", "heal": 100.0, "icon": "✚"},
	"ribbon": {"name": "墨带", "desc": "在打字机上保存一次进度。", "kind": "supply", "icon": "▤"},
	"house_service_key": {"name": "仆役门钥匙", "desc": "黄铜钥匙，木牌上写着 SERVICE。", "kind": "key", "icon": "⚷"},
	"hunting_room_key": {"name": "狩猎室钥匙", "desc": "打开二楼狩猎室。", "kind": "key", "icon": "⚷"},
	"brass_winding_key": {"name": "黄铜上弦钥匙", "desc": "阁楼舱门和钟楼机械用。", "kind": "key", "icon": "⚷"},
	"pipe_wrench": {"name": "管钳", "desc": "能转动生锈的阀门。", "kind": "key", "icon": "ᒣ"},
	"bolt_cutters": {"name": "断线钳", "desc": "能剪开地下室门上的铁链。", "kind": "key", "icon": "✂"},
	"upstairs_key": {"name": "二楼钥匙", "desc": "挂在洗衣间衣柜里的钉子上。木牌上写着：FIRST FLOOR — GUEST ROOM。", "kind": "key", "icon": "⚷"},
	"boiler_room_key": {"name": "锅炉房钥匙", "desc": "Eleanor 藏在衣柜背板后面的钥匙。", "kind": "key", "icon": "⚷"},
	"eleanor_note": {"name": "Eleanor 的纸条", "desc": "“它没在洗衣间的衣柜里找到我。锅炉房的钥匙在那个衣柜的背板后面。下去，把它关掉。”", "kind": "doc", "icon": "▤"},
	"generator_fuse": {"name": "发电机保险丝", "desc": "地下配电盒用。", "kind": "key", "icon": "▭"},
	"generator_crank": {"name": "发电机摇柄", "desc": "启动发电机用。", "kind": "key", "icon": "⌐"},
	"map_fragment_ground": {"name": "一层建筑图", "desc": "图纸边缘写着 OLD WATER PASSAGE。", "kind": "doc", "icon": "▦"},
	"bell_diagram_a": {"name": "铃线图残页 A", "desc": "员工铃线示意图，缺了西侧部分。", "kind": "doc", "icon": "▦"},
}

signal toast(text: String)        # a small note in the corner (document filed, game saved), never over the subtitles

var inventory: Array = []         # [{id, n}]
var hp := 100.0
var max_hp := 100.0
var weapon := "none"              # none | fire_poker | shotgun
var mag := 0
var mag_size := 2

func reset_session() -> void:
	inventory = []
	hp = max_hp; mag = 0; weapon = "none"
	_emit_all()

## Test levels and benchmarks need something to hold.
func debug_loadout() -> void:
	inventory = [{"id": "flashlight", "n": 1}, {"id": "shotgun", "n": 1}, {"id": "fire_poker", "n": 1}, {"id": "shell", "n": 24}, {"id": "spray", "n": 1}, {"id": "herb", "n": 2}]
	hp = max_hp; mag = mag_size; weapon = "shotgun"
	_emit_all()

func _emit_all() -> void:
	inventory_changed.emit(); health_changed.emit(hp); weapon_changed.emit(weapon); ammo_changed.emit(mag, count("shell"))

func say(text: String, seconds := 0.0) -> void:
	message.emit(text, seconds if seconds > 0.0 else 2.0 + text.length() * 0.07)

func count(id: String) -> int:
	for it in inventory:
		if it.id == id:
			return it.n
	return 0

func has(id: String) -> bool:
	return count(id) > 0

static func in_bag(id: String) -> bool:
	return ITEMS.get(id, {}).get("kind", "") in ["heal", "supply", "ammo"]

## Only ammunition stacks (§9.4): every other consumable takes its own slot.
func bag_used() -> int:
	var n := 0
	for it in inventory:
		if in_bag(it.id):
			n += 1 if it.id == "shell" else int(it.n)
	return n

## Key items, weapons and documents have their own shelf and always fit (§9.4), so nothing can soft-lock.
func can_take(id: String) -> bool:
	return not in_bag(id) or (id == "shell" and has(id)) or bag_used() < BAG_SLOTS

func add_item(id: String, n := 1) -> void:
	for it in inventory:
		if it.id == id:
			it.n += n
			inventory_changed.emit(); ammo_changed.emit(mag, count("shell"))
			return
	inventory.append({"id": id, "n": n})
	inventory_changed.emit(); ammo_changed.emit(mag, count("shell"))

func take(id: String, n := 1) -> bool:
	for i in inventory.size():
		var it = inventory[i]
		if it.id == id and it.n >= n:
			it.n -= n
			if it.n <= 0 and ITEMS.get(id, {}).get("kind", "") != "weapon":
				inventory.remove_at(i)
			inventory_changed.emit(); ammo_changed.emit(mag, count("shell"))
			return true
	return false

func weapons() -> Array:
	var w := ["none"]
	for id in ["fire_poker", "shotgun"]:
		if has(id):
			w.append(id)
	return w

func cycle_weapon(dir: int) -> void:
	var w := weapons()
	var i := w.find(weapon)
	weapon = w[(i + dir + w.size()) % w.size()]
	weapon_changed.emit(weapon)

func set_weapon(id: String) -> void:
	if id == "none" or has(id):
		weapon = id
		weapon_changed.emit(weapon)

func damage(amount: float) -> void:
	hp = maxf(0.0, hp - amount)
	health_changed.emit(hp)

func heal_best() -> String:
	for id in ["bandage", "herb", "medkit", "spray"]:
		if hp < max_hp - 1.0 and take(id):
			hp = minf(max_hp, hp + float(ITEMS[id].heal))
			health_changed.emit(hp)
			return id
	return ""

## One particular remedy, chosen in the inventory.
func heal_item(id: String) -> bool:
	if not ITEMS.get(id, {}).has("heal") or hp >= max_hp - 1.0 or not take(id):
		return false
	hp = minf(max_hp, hp + float(ITEMS[id].heal))
	health_changed.emit(hp)
	return true

## 0 = healthy, 1 = critical. Drives injured movement and the HUD.
func injury() -> float:
	return clampf(1.0 - hp / max_hp, 0.0, 1.0)

func hp_state() -> String:
	if hp >= 75.0: return "良好"
	if hp >= 50.0: return "注意"
	if hp >= 25.0: return "危险"
	return "濒危"

func to_dict() -> Dictionary:
	return {"inventory": inventory.duplicate(true), "hp": hp, "weapon": weapon, "mag": mag}

func from_dict(d: Dictionary) -> void:
	inventory = []
	for it in d.inventory:
		inventory.append({"id": it.id, "n": int(it.n)})
	hp = d.hp; weapon = d.weapon; mag = int(d.mag)
	_emit_all()
