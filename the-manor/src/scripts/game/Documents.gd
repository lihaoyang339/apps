class_name Documents
extends RefCounted
## Every document the player can keep and re-read. kind picks the reader's layout: a handwritten letter, a typed file, a
## maintenance record, a private diary, a broadcast/tape transcript, or a drawing. Collected into Story.docs by the story
## code at the moment the thing is read in the world; the reader never shows one that has not been found.

const DOCS := {
	"tape_1978": {"title": "磁带录音", "kind": "transcript", "source": "女管家办公室 · 盘式录音机", "date": "1978 年 10 月",
		"pages": ["[录音开始]\n\n女声：If you can hear this...\n（如果你能听到这段话……）\n\n[静电 2.0 秒]\n\n女声：...the basement...\n（……地下室……）\n\n[磁带卡住]"]},
	"tube_boiler": {"title": "传声管", "kind": "transcript", "source": "洗涤间 · 铜传声管，标签 BOILER", "date": "今晚",
		"pages": ["[管口里传出一个女人的声音]\n\n“……地下室……锅炉房……”\n\n“……别出声。”\n\n（和磁带里是同一个声音。）"]},
	"staff_log": {"title": "员工值班记录", "kind": "typed", "source": "厨房 · 储物柜", "date": "1978 年 10 月",
		"pages": ["WRENFIELD MANOR — SERVICE ROTA & OCCURRENCES\n\n10 月 11 日　夜班　T. Bell　无事。\n10 月 12 日　夜班　T. Bell　暴雨。西侧呼叫铃 02:10 自响，无人按铃。\n10 月 12 日　夜班　T. Bell　02:40 再响。已检查铃线，完好。\n10 月 13 日　E. Shaw 批：西侧铃线暂时断开。\n10 月 13 日　夜班　T. Bell　断开后仍响。传声管里有声音。\n\n（之后的记录被撕掉了。）"]},
	"bell_diagram_a": {"title": "铃线图残页 A", "kind": "drawing", "source": "员工办公室", "date": "1964 年改装",
		"pages": ["员工铃线示意图（残）\n\n每个房间一根拉铃线，经天花板夹层通往阁楼铃位板；1964 年改为电铃，铜传声管保留。\n\n西侧一半被撕掉了。图边有铅笔字：“LAUNDRY 那根别动。— E.”"]},
	"map_fragment_ground": {"title": "一层建筑图", "kind": "drawing", "source": "图书室", "date": "1891 年",
		"pages": ["WRENFIELD — GROUND FLOOR\n\n门厅、长廊、客厅、餐厅、女管家办公室、图书室、仆人区。\n\n图纸边缘有人用红铅笔写着：OLD WATER PASSAGE —— 箭头指向洗涤间地下。"]},
	"wardrobe_scratch": {"title": "衣柜门内侧的刻字", "kind": "handwritten", "source": "洗衣间 · 衣柜", "date": "",
		"pages": ["（用指甲刻在门板内侧，歪歪扭扭）\n\nIT HEARS.\n\n— E.S."]},
	"eleanor_diary": {"title": "Eleanor 的日记", "kind": "diary", "source": "阁楼 · 女管家住处", "date": "1978 年 10 月 14 日",
		"pages": ["10 月 14 日\n\n老爷让人把大楼梯上面那扇门锁了，钥匙交给我。今晚所有人睡楼上。\n\n我把 Alice 安顿在客房。如果它来了，我教过她躲在哪儿。\n\n铃又响了。不是任何一个房间按的。"]},
	"eleanor_note": {"title": "床板下的纸条", "kind": "handwritten", "source": "二楼 · 客房床下", "date": "1978 年 10 月 15 日",
		"pages": ["它没在洗衣间的衣柜里找到我。\n\n锅炉房的钥匙，我塞在那个衣柜的背板后面。\n\n如果有人读到这个——下去，把它关掉。\n\n— E.S."]},
}
const KIND_NAMES := {"transcript": "录音记录", "typed": "打字文件", "drawing": "图纸", "handwritten": "手写", "diary": "日记", "record": "维修记录"}

## Read it into the archive (a short note on screen the first time).
static func collect(id: String) -> void:
	if not DOCS.has(id) or Story.docs.has(id):
		return
	Story.docs[id] = true
	Game.toast.emit("已收入文件：%s" % DOCS[id].title)
