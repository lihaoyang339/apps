class_name ManorDress
extends RefCounted
## What the people of this house left behind, room by room, and the lights they would have lit. Every piece is a real model
## (assets/props: Poly Haven, CC0; assets/fab: CC-BY, credited in ASSETS.md) placed in room-local metres from the room's low
## corner, like the story's props. Furniture goes against walls and leaves door lines clear (checked by --test=clear).

const F := "res://assets/fab/%s.glb"
const P := "res://assets/props/%s/%s.gltf"
const X := "res://assets/fab/_fbx/%s"

# name: [path, target height in metres (0 keeps the model's scale), base rotation in degrees]
# Downloaded models come in every scale and axis convention; this is where they are all made to agree.
const CAL := {
	"dressing_table": [F % "dressing_table", 1.65, Vector3.ZERO],
	"piano": [F % "piano", 1.25, Vector3.ZERO],
	"safe": [F % "safe", 0.95, Vector3.ZERO],
	"leather_books": [F % "leather_books", 0.2, Vector3.ZERO],
	"doll": [F % "doll", 0.42, Vector3.ZERO],
	"antler_chandelier": [F % "antler_chandelier", 0.95, Vector3.ZERO],
	"candle_holder": [F % "candle_holder", 0.28, Vector3.ZERO],
	"apothecary": [F % "apothecary", 0.24, Vector3.ZERO],
	"candle_tray": [F % "candle_tray", 0.14, Vector3.ZERO],
	"antique_table": [F % "antique_table", 0.76, Vector3.ZERO],
	"bed_helindu": [F % "bed_helindu", 1.3, Vector3.ZERO],
	"umbrella": [F % "umbrella", 0.9, Vector3.ZERO],
	"travel_rug": [F % "travel_rug", 0.05, Vector3.ZERO],
	"wardrobe": [F % "wardrobe", 2.1, Vector3(0, -90, 0)],      # open shelving, its front on the model's +X
	"WoodenChair_01": [P % ["WoodenChair_01", "WoodenChair_01"], 1.35, Vector3.ZERO],    # a Gothic high-back chair, imported 2.3 m tall
	"antique_chair": [F % "antique_chair", 1.0, Vector3.ZERO],
	"forgotten_mirror": [F % "forgotten_mirror", 1.8, Vector3.ZERO],
	"grandfather_krag": [F % "grandfather_krag", 2.15, Vector3.ZERO],
	"bronze_candelabra": [F % "bronze_candelabra", 0.7, Vector3.ZERO],
	"book_stack": [F % "book_stack", 0.17, Vector3.ZERO],
	"medieval_books": [F % "medieval_books", 0.2, Vector3.ZERO],
	"vintage_sofa": [F % "vintage_sofa", 0.95, Vector3.ZERO],
	"cherub_mirror": [F % "cherub_mirror", 0.5, Vector3.ZERO],
	"candelabra_floor": [F % "candlestick_chandelier_candle_ho", 1.55, Vector3.ZERO],
	"mirror_oval": [F % "worn_victorian_mirror", 1.3, Vector3(90, 0, 0)],
	"grandfather_clock": ["res://assets/props/vintage_grandfather_clock_01/clock.fbx", 2.05, Vector3.ZERO],
	"bookcase": [F % "antique_bookcase", 2.15, Vector3.ZERO],
	"coat_rack": [F % "coat_rack", 0.3, Vector3.ZERO],
	"bookcases": [F % "wooden_bookcases_with_books", 2.3, Vector3.ZERO],
	"bureau": [F % "antique_bureau", 1.2, Vector3(0, -90, 0)],
		"desk": [F % "antique_desk", 0.8, Vector3.ZERO],
	"globe": [F % "antique_globe", 1.05, Vector3.ZERO],
	"mantel_clock": [F % "antique_mantel_clock", 0.42, Vector3.ZERO],
			"candelabra": [F % "candlestick_chandelier_candle_ho", 0.62, Vector3.ZERO],
	"curio": [F % "classic_edwardian_wall_curio_she", 0.8, Vector3.ZERO],
		"boiler": [F % "donkey_boiler", 2.5, Vector3.ZERO],
	"gramophone": [F % "gramofon", 0.5, Vector3.ZERO],
	"armchair_dining": [F % "grand_classic_edwardian_dining_a", 1.2, Vector3.ZERO],
	"candle_cage": [F % "iron_hanging_candle_cage", 0.8, Vector3.ZERO],
	"kid_rocker": [F % "kids_rocking_chair", 0.6, Vector3.ZERO],
	"dresser": [F % "kitchen_dresser", 2.15, Vector3(0, -90, 0)],
	"cutlery": [F % "metal_cutlery", 0.022, Vector3.ZERO],
	"gas_stove": [F % "old_gas_stove_and_oven", 0.95, Vector3.ZERO],
	"iron": [F % "old_iron", 0.16, Vector3.ZERO],
	"phone": [F % "old_vintage_telephone", 0.26, Vector3.ZERO],
	"bell": [F % "old_rusty_bell", 0.85, Vector3.ZERO],
	"bell_big": [F % "old_rusty_bell", 1.35, Vector3.ZERO],
	"candles_gothic": [F % "ornate_gothic_candleholders_and_", 0.36, Vector3.ZERO],
		"switchbox": [F % "switch_box_game_model", 0.65, Vector3.ZERO],
		"parlour_chairs": [F % "victorian_chairs", 0.95, Vector3.ZERO],
	"sink": [F % "victorian_kitchen_sink", 1.15, Vector3.ZERO],
	"typewriter": [F % "victorian_typewriter", 0.29, Vector3.ZERO],
	"sconce": [F % "wall_sconce_arandela", 0.42, Vector3.ZERO],
	"valve": [X % "valve/valve_wheel.fbx", 0.45, Vector3(90, 0, 0)],
	"pump_hand": [F % "waterpump", 1.25, Vector3.ZERO],
	"bottles": [F % "wine_bottles", 0.34, Vector3.ZERO],
	"blocks": [F % "wooden_alphabet_blocks", 0.28, Vector3.ZERO],
	"ladles": [F % "wooden_ladles_and_spoons", 0.45, Vector3.ZERO],
	"toy_horse": [F % "wooden_toy_horse", 0.34, Vector3.ZERO],
	"trunk": [F % "wooden_trunk", 0.55, Vector3.ZERO],
	"garden_bench": [F % "wooden_vintage_bench", 0.5, Vector3.ZERO],
		"gears": [F % "gears", 0.45, Vector3.ZERO],
	"frying_pan": [F % "frying_pan", 0.06, Vector3.ZERO],
		"shovel": [X % "scoop/Scoop_Shovel.fbx", 1.15, Vector3.ZERO],
	"cassette": [X % "cassette.fbx", 0.14, Vector3.ZERO],
}
# Colour corrections for models that came too saturated, too bright or untextured, to match the house: [multiply] or [multiply, true = replaces the colour]
const TINT := {
	"antler_chandelier": [Color(0.5, 0.46, 0.4)],
	"wall_clock": [Color(0.42, 0.4, 0.36)], "tea_set_01": [Color(0.45, 0.43, 0.38)], "jug_01": [Color(0.45, 0.43, 0.38)], "ceramic_vase_01": [Color(0.42, 0.4, 0.36)], "ceramic_vase_02": [Color(0.42, 0.4, 0.36)], "ceramic_vase_03": [Color(0.42, 0.4, 0.36)], "ceramic_vase_04": [Color(0.42, 0.4, 0.36)], "antique_ceramic_vase_01": [Color(0.5, 0.48, 0.44)], "marble_bust_01": [Color(0.5, 0.48, 0.44)], "gothic_statue": [Color(0.5, 0.48, 0.44)],
	"painted_wooden_cabinet": [Color(0.5, 0.48, 0.42)], "painted_wooden_cabinet_02": [Color(0.42, 0.42, 0.4)], "painted_wooden_table": [Color(0.42, 0.42, 0.4)], "painted_wooden_chair_01": [Color(0.5, 0.48, 0.42)],
	"wheelchair_01": [Color(0.4, 0.42, 0.4)], "side_table_01": [Color(0.55, 0.45, 0.36)], "throw_pillows_01": [Color(0.5, 0.42, 0.38)], "old_military_crate": [Color(0.55, 0.5, 0.42)], "kite_shield": [Color(0.6, 0.55, 0.5)],
	"ornate_mirror_01": [Color(0.42, 0.42, 0.44)], "lantern_chandelier_01": [Color(0.75, 0.7, 0.62)],
	"bookcase": [Color(0.45, 0.33, 0.25)], "bureau": [Color(0.45, 0.33, 0.26)], "dresser": [Color(0.5, 0.38, 0.3)], "trunk": [Color(0.55, 0.42, 0.34)],
	"boiler": [Color(0.32, 0.36, 0.34)], "wooden_table_02": [Color(0.58, 0.46, 0.38)], "wooden_display_shelves_01": [Color(0.45, 0.35, 0.28)],
	"switchbox": [Color(0.5, 0.5, 0.5)], "vintage_telephone_wall_clock": [Color(0.55, 0.38, 0.32)], "coat_rack": [Color(0.5, 0.42, 0.34)], "bottles": [Color(0.5, 0.5, 0.5)], "valve": [Color(0.5, 0.42, 0.38)], "old_military_compressor": [Color(0.5, 0.48, 0.44)],
	"phone": [Color(0.05, 0.045, 0.04), true], "cassette": [Color(0.09, 0.085, 0.08), true], "gothic_coffee_table": [Color(0.9, 0.85, 0.8)],
	"Sofa_01": [Color(0.55, 0.4, 0.34)], "ArmChair_01": [Color(0.5, 0.42, 0.34)], "vintage_day_bed": [Color(0.6, 0.55, 0.48)], "GothicBed_01": [Color(0.72, 0.68, 0.62)],
	"wine_barrel_01": [Color(0.7, 0.62, 0.55)], "potted_plant_01": [Color(0.55, 0.55, 0.45)], "potted_plant_02": [Color(0.55, 0.55, 0.45)], "fern_02": [Color(0.55, 0.55, 0.45)], "pachira_aquatica_01": [Color(0.55, 0.55, 0.45)],
}
const PH := ["tea_set_01", "brass_goblets", "jug_01", "chess_set", "round_spectacles", "vintage_pocket_watch", "magnifying_glass_01", "mantel_clock_01", "wall_clock", "hanging_picture_frame_02", "hanging_picture_frame_03", "standing_picture_frame_02", "gothic_statue", "horse_statue_01", "kite_shield", "antique_estoc", "ornate_medieval_mace", "ornate_war_hammer", "old_bed_frame", "painted_wooden_cabinet", "painted_wooden_cabinet_02", "painted_wooden_chair_01", "painted_wooden_shelves", "painted_wooden_nightstand", "painted_wooden_table", "round_wooden_table_01", "WoodenChair_01", "Chandelier_02", "brass_vase_01", "brass_vase_02", "brass_vase_03", "brass_candleholders", "carved_wooden_plate", "ceramic_pot", "ceramic_vase_02", "ceramic_vase_04", "side_table_01", "sofa_02", "throw_pillows_01", "wooden_cutting_board", "wooden_spoon", "food_apple_01", "lemon", "yellow_onion", "wooden_lantern_01", "vintage_binocular", "seadogs_compass", "handsaw_wood", "hatchet", "crowbar_01", "hand_plane_no4", "rusted_spade_01", "dustpan", "rubber_boots", "clipboard", "vintage_crutches_01", "wheelchair_01", "mousetrap", "street_rat", "wicker_basket_02", "planter_box_02", "potted_plant_04", "seeding_tray_01", "trowel_01", "garden_gloves_01", "moss_01", "metal_toolbox", "old_military_crate", "wooden_bucket_02", "wooden_bowl_02", "wooden_ladder_02", "bench_vice_01", "metal_jug", "small_oil_can_01", "brass_pot_02", "can_rusted", "binder_notebook", "ArmChair_01", "Chandelier_01", "Chandelier_03", "ClassicConsole_01", "ClassicNightstand_01", "GothicBed_01", "GothicCabinet_01", "GothicCommode_01", "GreenChair_01", "Lantern_01", "Ottoman_01",
	"Rockingchair_01", "Sofa_01", "antique_ceramic_vase_01", "bolt_action_rifle_7_62", "book_encyclopedia_set_01", "brass_pan_01", "brass_pot_01", "bull_head", "caged_hanging_light", "ceramic_vase_01",
	"ceramic_vase_03", "dining_chair_02", "fancy_picture_frame_01", "fancy_picture_frame_02", "fern_02", "gothic_coffee_table", "hanging_picture_frame_01",
	"horse_head", "industrial_wall_sconce", "lantern_chandelier_01", "lion_head", "marble_bust_01", "modular_industrial_pipes_01", "old_military_compressor", "ornate_mirror_01",
	"pachira_aquatica_01", "painted_wooden_bench", "pipe_wrench", "planter_box_01", "planter_pot_clay", "postcard_set_01", "pot_enamel_01", "potted_plant_01", "potted_plant_02", "power_box_01",
	"side_table_tall_01", "spinning_wheel_01", "standing_picture_frame_01", "treasure_chest", "vintage_cabinet_01", "vintage_day_bed", "vintage_oil_lamp", "vintage_radio_transceiver",
	"vintage_suitcase", "vintage_telephone_wall_clock", "watering_can_metal_01", "wicker_basket_01", "wine_barrel_01", "wine_bottles_01", "wooden_barrels_01",
	"wooden_bowl_01", "wooden_broom", "wooden_bucket_01", "wooden_candlestick", "wooden_crate_01", "wooden_crate_02", "wooden_display_shelves_01", "wooden_ladder", "wooden_stool_01", "wooden_table_02", "worn_metal_rack"]

# Story props the player interacts with: id -> model. They keep their collider and their position; the box they used to be goes.
const STORY := {
	"g02_table": "ClassicConsole_01", "g03_clock": "grandfather_clock", "g04_fireplace": "fireplace", "g04_sofa": "Sofa_01", "g04_table": "gothic_coffee_table",
	"g06_table": "gothic_coffee_table", "g06_chair": "dining_chair_02", "g06_phone_t": "side_table_tall_01", "g07_desk": "desk", "g07_cabinet": "GothicCommode_01",
	"g07_tape": "cassette", "g17_shelf": "shelf_row", "g17_desk": "desk", "g10_stove": "gas_stove", "g10_table": "wooden_table_02", "g11_sink": "sink",
	"g13_desk": "wooden_table_02", "g15_bench": "painted_wooden_bench", "g14_table": "wooden_table_02", "g14_locker": "GothicCabinet_01", "g14_washer1": "wine_barrel_01", "g14_washer2": "wine_barrel_01",
}

const STRETCH := ["g06_table"]

# room: [model, x, y, yaw degrees, options]. options: z (height above the floor), solid (default true for anything big),
# scale (on top of the calibration)
const ROOMS := {
	"G02": [["umbrella", 0.42, 1.2, 90, {"z": 0.12, "solid": false}], ["coat_rack", 0.08, 2.4, 90, {"z": 1.55, "solid": false}], ["mirror", 3.5, 2.4, -90, {"z": 1.25}], ["hang_a", 1.8, 3.92, 180, {"z": 1.55}], ["rug", 1.8, 2.0, 90, {"scale": 1.1}], ["wooden_bucket_01", 0.35, 1.2, 0, {"solid": false}]],
	"G03": [["runner", 12.0, 1.6, 90, {}], ["ClassicConsole_01", 6.0, 3.0, 180, {}], ["hang_b", 4.2, 3.12, 180, {"z": 1.5}], ["hang_c", 9.0, 3.12, 180, {"z": 1.55}], ["hang_d", 15.0, 3.12, 180, {"z": 1.5}], ["hang_e", 19.0, 3.12, 180, {"z": 1.45}], ["marble_bust_01", 6.0, 3.0, 180, {"z": 0.95, "solid": false}], ["ClassicNightstand_01", 18.0, 0.32, 0, {}], ["antique_ceramic_vase_01", 18.0, 0.32, 0, {"z": 0.7, "solid": false}], ["hang_f", 16.0, 0.1, 0, {"z": 1.6}], ["hang_g", 1.5, 0.1, 0, {"z": 1.55}]],
	"G04": [["rug", 3.3, 2.6, 0, {"scale": 1.6}], ["ArmChair_01", 5.0, 3.4, -115, {}], ["GreenChair_01", 1.5, 3.3, 110, {}], ["Ottoman_01", 3.2, 4.8, 15, {"solid": false}], ["bookcase", 0.42, 5.5, 90, {}], ["side_table_tall_01", 6.3, 1.2, 0, {}], ["vintage_oil_lamp", 6.3, 1.2, 0, {"z": 0.76, "solid": false}], ["GothicCommode_01", 7.6, 4.6, -90, {}], ["ceramic_vase_01", 7.6, 4.3, 0, {"z": 1.2, "solid": false}], ["mantel_clock", 4.0, 6.72, 180, {"z": 1.32, "solid": false}], ["wooden_candlestick", 3.1, 6.72, 0, {"z": 1.32, "solid": false}], ["wooden_candlestick", 4.9, 6.72, 0, {"z": 1.32, "solid": false}], ["hang_c", 0.08, 2.8, 90, {"z": 1.7}], ["book_encyclopedia_set_01", 3.42, 3.25, 40, {"z": 0.45, "solid": false, "scale": 0.5}]],
	"G05": [["rug", 3.5, 4.3, 90, {"scale": 1.2}], ["gothic_coffee_table", 3.5, 4.3, 20, {"scale": 0.75}], ["GreenChair_01", 2.2, 4.1, 100, {}], ["ArmChair_01", 4.8, 4.5, -100, {}], ["book_encyclopedia_set_01", 3.15, 4.5, 30, {"z": 0.36, "solid": false, "scale": 0.6}], ["parlour_chairs", 2.0, 4.9, 180, {}], ["gramophone", 6.4, 5.4, -135, {"z": 0.76, "solid": false}], ["side_table_tall_01", 6.4, 5.4, 0, {}], ["GothicCabinet_01", 3.5, 5.42, 180, {}], ["hang_e", 0.08, 3.6, 90, {"z": 1.6}], ["vintage_day_bed", 3.5, 0.55, 0, {}]],
	"G06": [["rug", 4.0, 3.5, 0, {"scale": 2.0}], ["chair_set", 4.0, 3.7, 0, {}], ["table_set", 4.0, 3.7, 0, {}], ["hang_b", 4.6, 6.9, 180, {"z": 1.75}]],
	"G07": [["typewriter_top", 0.8, 1.0, 0, {}], ["radio", 4.4, 0.85, 90, {}], ["bookcase", 4.6, 3.9, -90, {"solid": true}], ["GreenChair_01", 2.5, 2.9, 170, {}], ["wooden_crate_01", 0.5, 2.6, 20, {"solid": false}], ["vintage_telephone_wall_clock", 4.9, 1.2, -90, {"z": 1.5, "solid": false}], ["phone", 3.3, 3.5, 170, {"z": 0.74, "solid": false}], ["postcard_set_01", 2.5, 4.44, 180, {"z": 1.3, "solid": false}]],
	"G08": [["hang_a", 0.1, 4.5, 90, {"z": 1.9}], ["hang_e", 5.9, 4.0, -90, {"z": 1.9}], ["ClassicNightstand_01", 0.4, 7.2, 90, {}], ["ceramic_vase_03", 0.4, 7.2, 0, {"z": 0.7, "solid": false}]],
	"G09": [["wooden_display_shelves_01", 0.5, 1.3, 90, {}], ["bottles", 0.5, 1.3, 0, {"z": 1.02, "solid": false}], ["GothicCommode_01", 2.8, 2.72, 180, {}], ["brass_pot_01", 2.8, 2.7, 0, {"z": 0.92, "solid": false}]],
	"G10": [["dresser", 6.1, 5.3, 180, {}], ["ladles", 1.0, 0.1, 0, {"z": 1.3, "solid": false}], ["brass_pot_01", 4.5, 3.1, 0, {"z": 0.84, "solid": false}], ["brass_pan_01", 4.0, 2.8, 40, {"z": 0.84, "solid": false}], ["frying_pan", 2.0, 5.5, 0, {"z": 0.91, "solid": false}], ["pot_enamel_01", 2.5, 5.45, 0, {"z": 0.91, "solid": false}], ["wooden_crate_02", 6.5, 0.8, 0, {"solid": true}], ["wicker_basket_01", 6.5, 0.8, 0, {"z": 0.46, "solid": false}], ["wooden_stool_01", 4.3, 1.9, 0, {}], ["wooden_display_shelves_01", 6.5, 2.2, -90, {}], ["wooden_bowl_01", 3.9, 3.4, 0, {"z": 0.84, "solid": false}], ["hanging_pots", 3.5, 3.0, 0, {}]],
	"G11": [["pump_hand", 0.5, 3.2, 90, {"z": 0.0}], ["wooden_bucket_01", 3.2, 0.4, 0, {"solid": false}], ["wooden_broom", 0.2, 0.3, 90, {"solid": false}], ["worn_metal_rack", 3.65, 3.3, -90, {}]],
	"G12": [["wooden_crate_02", 19.5, 0.4, 90, {}], ["coat_rack", 7.0, 0.08, 0, {"z": 1.55, "solid": false}], ["wooden_bucket_01", 3.0, 1.55, 0, {"solid": false}], ["wooden_broom", 3.5, 1.65, 0, {"solid": false}], ["power_box_01", 18.0, 0.04, 0, {"z": 1.45, "solid": false}]],
	"G13": [["bookcases", 3.6, 2.2, -90, {"scale": 0.85}], ["wooden_stool_01", 1.4, 2.3, 0, {}], ["vintage_telephone_wall_clock", 0.1, 3.2, 90, {"z": 1.6, "solid": false}]],
	"G14": [["wicker_basket_01", 0.95, 1.25, 20, {"z": 0.84, "solid": false}], ["iron", 1.3, 1.5, 30, {"z": 0.84, "solid": false}], ["wicker_basket_01", 0.5, 0.5, 0, {"solid": false}], ["wooden_broom", 0.2, 2.0, 90, {"solid": false}]],
	"G15": [["coat_rack", 0.08, 2.5, 90, {"z": 1.55, "solid": false}], ["wooden_crate_01", 3.5, 0.5, 0, {"solid": false}], ["wicker_basket_01", 3.5, 0.5, 0, {"z": 0.36, "solid": false}], ["shovel", 3.75, 2.2, 0, {"solid": false}]],
	"G16": [["bookcase", 0.42, 0.9, 90, {}], ["hang_c", 2.92, 1.6, -90, {"z": 1.6}]],
	"G17": [["rug", 3.4, 3.8, 90, {"scale": 1.3}], ["ArmChair_01", 3.0, 2.3, 110, {}], ["globe", 1.0, 5.9, 30, {}], ["bookcases", 0.55, 3.2, 90, {}], ["bookcases", 0.55, 3.2, 90, {"z": 2.3, "solid": false, "scale": 0.8, "nosnap": true}], ["bookcases", 3.0, 6.4, 180, {}], ["bookcases", 3.0, 6.4, 180, {"z": 2.3, "solid": false, "scale": 0.8, "nosnap": true}], ["vintage_oil_lamp", 1.7, 2.3, 0, {"z": 0.76, "solid": false, "scale": 0.7}], ["book_encyclopedia_set_01", 4.8, 6.4, 20, {"solid": false}], ["wooden_ladder", 5.8, 0.6, 0, {"solid": false}], ["GothicCommode_01", 1.8, 0.45, 0, {}]],
	"G18": [["table_large", 2.4, 2.3, 0, {}], ["postcard_set_01", 4.92, 3.9, -90, {"z": 1.4, "solid": false}], ["worn_metal_rack", 0.4, 4.6, 90, {}], ["wooden_crate_01", 4.0, 5.5, 0, {"solid": false}]],
	"G20": [["garden_bench", 2.5, 5.0, -90, {}], ["planter_box_01", 0.4, 1.6, 90, {}], ["planter_box_01", 0.4, 7.5, 90, {}], ["potted_plant_04", 0.4, 1.4, 0, {"z": 0.42, "solid": false}], ["potted_plant_04", 0.4, 7.7, 30, {"z": 0.42, "solid": false}], ["potted_plant_02", 2.5, 8.5, 0, {}], ["watering_can_metal_01", 2.6, 1.0, 60, {"solid": false}], ["planter_pot_clay", 2.5, 2.4, 0, {"solid": false}]],
	"G21": [["potted_plant_01", 2.4, 2.0, 0, {}], ["potted_plant_01", 10.5, 6.0, 0, {}], ["potted_plant_02", 1.2, 6.0, 0, {}], ["planter_box_01", 8.0, 6.5, 0, {}], ["planter_box_01", 9.2, 6.5, 0, {}], ["potted_plant_04", 8.0, 6.5, 0, {"z": 0.42, "solid": false}], ["potted_plant_04", 9.2, 6.5, 50, {"z": 0.42, "solid": false}], ["wooden_table_02", 10.8, 2.0, 90, {}], ["planter_pot_clay", 10.8, 1.7, 0, {"z": 0.8, "solid": false}], ["planter_pot_clay", 10.9, 2.3, 0, {"z": 0.8, "solid": false}], ["watering_can_metal_01", 5.0, 0.5, 200, {"solid": false}], ["wooden_bucket_01", 3.8, 0.5, 0, {"solid": false}]],
	"G22": [["worn_metal_rack", 3.6, 1.8, -90, {}], ["wooden_crate_01", 0.5, 3.0, 10, {"solid": false}], ["shovel", 0.15, 1.0, 0, {"solid": false}], ["watering_can_metal_01", 3.6, 1.8, 90, {"z": 0.6, "solid": false}], ["wooden_broom", 0.15, 2.0, 90, {"solid": false}]],
	"G26": [["worn_metal_rack", 0.35, 2.2, 90, {}], ["Lantern_01", 0.35, 2.2, 0, {"z": 1.0, "solid": false}], ["Lantern_01", 0.3, 1.9, 40, {"z": 0.55, "solid": false}], ["wooden_crate_01", 3.4, 3.9, 0, {"solid": false}]],
	"U01": [["hang_a", 0.1, 4.5, 90, {"z": 1.5}], ["hang_e", 5.9, 3.0, -90, {"z": 1.5}], ["ClassicNightstand_01", 0.45, 2.0, 90, {}]],
	"U02": [["runner", 6.0, 1.1, 90, {"scale": 0.8}], ["ClassicNightstand_01", 11.5, 1.85, 180, {}], ["hang_b", 2.0, 2.12, 180, {"z": 1.45}], ["hang_f", 10.0, 2.12, 180, {"z": 1.45}]],
	"U13": [["hang_c", 5.0, 1.92, 180, {"z": 1.4}]],
	"U03": [["GothicBed_small", 5.2, 3.8, 180, {"scale": 0.72}], ["toy_horse", 1.2, 3.8, 40, {"solid": false}], ["blocks", 2.2, 3.4, 0, {"solid": false}], ["kid_rocker", 0.7, 1.0, 50, {}], ["treasure_chest", 3.4, 0.55, 0, {"scale": 0.75}], ["standing_picture_frame_01", 3.75, 4.65, 200, {"z": 0.6, "solid": false}], ["ClassicNightstand_01", 3.9, 4.6, 180, {"scale": 0.85}], ["hanging_picture_frame_01", 0.08, 2.4, 90, {"z": 1.4}], ["book_encyclopedia_set_01", 3.5, 3.0, 110, {"solid": false, "scale": 0.5}]],
	"U04": [["GothicBed_01", 3.8, 3.8, 180, {}], ["ClassicNightstand_01", 2.6, 4.6, 180, {}], ["vintage_suitcase", 1.0, 3.9, 30, {"solid": true}], ["bureau", 0.65, 1.8, 90, {"scale": 0.85}], ["ornate_mirror_01", 4.92, 2.2, -90, {"z": 1.5}], ["closet_small", 4.6, 0.8, -90, {}]],
	"U05": [["rug", 3.5, 3.4, 90, {"scale": 1.6}], ["GothicBed_01", 3.5, 4.9, 180, {"scale": 1.12}], ["ClassicNightstand_01", 1.9, 5.65, 180, {}], ["ClassicNightstand_01", 5.1, 5.65, 180, {}], ["vintage_oil_lamp", 1.9, 5.65, 0, {"z": 0.7, "solid": false, "scale": 0.8}], ["GothicCabinet_01", 6.5, 2.7, -90, {}], ["GothicCommode_01", 0.4, 3.2, 90, {}], ["ornate_mirror_01", 0.08, 3.2, 90, {"z": 1.5, "scale": 1.3}], ["ArmChair_01", 5.8, 1.1, -135, {}], ["hang_a", 3.5, 5.92, 180, {"z": 2.0}]],
	"U06": [["wardrobe", 0.32, 1.5, 90, {}], ["vintage_suitcase", 2.0, 0.55, 0, {}], ["ornate_mirror_01", 2.92, 1.5, -90, {"z": 1.4}]],
	"U07": [["sink", 2.0, 2.65, 180, {"scale": 0.85}], ["ornate_mirror_01", 2.0, 2.92, 180, {"z": 1.35}], ["wooden_stool_01", 3.4, 0.6, 0, {}], ["wicker_basket_01", 0.5, 2.5, 0, {"solid": false}]],
	"U08": [["rug", 2.5, 3.0, 0, {"scale": 1.3}], ["GreenChair_01", 1.6, 4.9, 150, {}], ["Sofa_01", 0.6, 3.0, 90, {}], ["parlour_chairs", 3.3, 1.2, 0, {}], ["gothic_coffee_table", 2.5, 3.0, 0, {"scale": 0.8}], ["book_encyclopedia_set_01", 2.3, 3.0, 25, {"z": 0.46, "solid": false, "scale": 0.7}], ["vintage_radio_transceiver", 4.6, 3.75, -90, {"z": 0.76, "solid": false, "scale": 0.8}], ["side_table_tall_01", 4.6, 3.75, 0, {}], ["hang_b", 0.08, 1.5, 90, {"z": 1.5}]],
	"U09": [["worn_metal_rack", 0.35, 2.0, 90, {}], ["worn_metal_rack", 3.65, 2.8, -90, {}], ["wicker_basket_01", 0.35, 2.0, 0, {"z": 0.55, "solid": false}]],
	"U10": [["rug", 2.5, 2.5, 90, {"scale": 1.2}], ["gothic_coffee_table", 2.5, 2.5, 10, {"scale": 0.6}], ["bolt_action_rifle_7_62", 2.5, 2.5, 25, {"z": 0.3, "solid": false}], ["armchair_dining", 1.0, 4.1, 135, {}], ["horse_head", 4.1, 4.92, 180, {"z": 1.9, "solid": false}], ["bull_head", 0.08, 2.5, 90, {"z": 1.9, "solid": false}], ["lion_head", 4.92, 2.0, -90, {"z": 1.9, "solid": false}], ["vintage_cabinet_01", 4.05, 4.5, 180, {"scale": 0.85}], ["bolt_action_rifle_7_62", 0.08, 3.9, 90, {"z": 1.5, "solid": false}], ["wooden_crate_02", 0.55, 1.0, 90, {}], ["desk", 2.2, 0.5, 0, {"scale": 0.95}]],
	"U11": [["GothicBed_small", 1.9, 0.9, 0, {"scale": 0.8}], ["ClassicNightstand_01", 3.55, 0.45, 0, {"scale": 0.9}], ["hang_e", 0.08, 2.4, 90, {"z": 1.5}], ["Rockingchair_01", 3.2, 3.1, -130, {}]],
	"A01": [["trunk", 0.85, 1.0, 90, {}], ["wooden_crate_01", 3.4, 0.6, 0, {"solid": false}]],
	"A02": [["treasure_chest", 1.0, 5.3, 180, {}], ["trunk", 3.2, 5.15, 180, {}], ["vintage_suitcase", 5.0, 5.4, 170, {}], ["spinning_wheel_01", 7.3, 1.0, -45, {}], ["hang_e", 2.0, 0.08, 0, {"z": 1.0}], ["hang_c", 3.0, 0.5, 20, {"z": 0.0, "solid": false}], ["GreenChair_01", 6.8, 4.9, 165, {}], ["wooden_crate_02", 0.7, 1.0, 90, {}], ["wooden_crate_01", 5.0, 0.5, 15, {"solid": false}], ["Rockingchair_01", 5.2, 2.3, -120, {}], ["toy_horse", 4.2, 4.6, 100, {"solid": false}]],
	"A03": [["GothicBed_small", 3.9, 3.2, 180, {"scale": 0.85}], ["ClassicNightstand_01", 2.5, 3.6, 180, {"scale": 0.9}], ["closet_small", 0.42, 1.4, 90, {}], ["vintage_oil_lamp", 2.5, 3.6, 0, {"z": 0.63, "solid": false, "scale": 0.7}]],
	"A04": [["bell", 2.4, 0.12, 0, {"z": 1.75, "solid": false, "scale": 0.45, "backed": true}], ["bell", 3.2, 0.12, 0, {"z": 1.8, "solid": false, "scale": 0.4, "backed": true}], ["bell", 4.0, 0.12, 0, {"z": 1.75, "solid": false, "scale": 0.45, "backed": true}], ["bell_big", 7.6, 4.3, 0, {}], ["mech", 1.3, 4.9, 90, {}], ["power_box_01", 0.1, 3.0, 90, {"z": 1.3, "solid": false}], ["modular_industrial_pipes_01", 8.92, 3.0, -90, {"z": 1.0, "solid": false}], ["wooden_crate_02", 4.8, 5.5, 90, {}]],
	"A05": [["gears", 2.5, 2.5, 0, {"solid": false}], ["bell_big", 2.5, 4.2, 30, {"scale": 0.7}], ["wooden_ladder", 0.5, 0.6, 0, {"solid": false}]],
	"A06": [["wooden_crate_01", 2.4, 2.4, 0, {"solid": false}]],
	"B01": [["wooden_crate_01", 5.3, 0.4, 0, {"solid": false}], ["wooden_bucket_01", 0.5, 0.35, 0, {"solid": false}]],
	"B02": [["wooden_barrels_01", 1.7, 2.8, 0, {"scale": 0.55}], ["wine_barrel_01", 0.6, 0.6, 0, {}], ["wine_barrel_01", 6.4, 0.7, 20, {}], ["worn_metal_rack", 2.5, 0.35, 0, {}], ["worn_metal_rack", 4.2, 0.35, 0, {}], ["wine_bottles_01", 2.5, 0.35, 0, {"z": 1.05, "solid": false}], ["bottles", 4.2, 0.35, 0, {"z": 0.6, "solid": false}], ["wine_bottles_01", 4.2, 0.35, 0, {"z": 1.45, "solid": false}]],
	"B03": [["wooden_bucket_01", 0.5, 3.5, 0, {"solid": false}], ["shovel", 3.8, 0.3, 0, {"solid": false}], ["wine_barrel_01", 3.4, 3.4, 0, {}], ["coal", 1.6, 2.6, 0, {}]],
	"B04": [["boiler", 4.0, 3.0, 90, {}], ["modular_industrial_pipes_01", 0.1, 1.5, 90, {"z": 1.0, "solid": false}], ["modular_industrial_pipes_01", 7.9, 3.5, -90, {"z": 1.0, "solid": false}], ["valve", 7.85, 1.2, -90, {"z": 1.2, "solid": false}], ["power_box_01", 0.08, 4.5, 90, {"z": 1.4, "solid": false}], ["wine_barrel_01", 7.0, 5.3, 0, {}], ["shovel", 0.2, 5.5, 90, {"solid": false}], ["worn_metal_rack", 1.2, 5.6, 180, {}]],
	"B05": [["desk", 2.0, 0.5, 0, {"scale": 0.9}], ["wooden_stool_01", 2.0, 1.3, 0, {}], ["power_box_01", 3.92, 2.5, -90, {"z": 1.4, "solid": false}], ["vintage_radio_transceiver", 2.5, 0.5, 0, {"z": 0.76, "solid": false, "scale": 0.7}]],
	"B06": [["old_military_compressor", 3.5, 2.5, 90, {}], ["modular_industrial_pipes_01", 0.1, 2.5, 90, {"z": 1.0, "solid": false}], ["modular_industrial_pipes_01", 6.9, 2.5, -90, {"z": 1.0, "solid": false}], ["valve", 3.5, 4.85, 180, {"z": 1.3, "solid": false}], ["switchbox", 5.8, 4.92, 180, {"z": 1.1, "solid": false}]],
	"B07": [["valve", 8.85, 1.5, -90, {"z": 1.2, "solid": false}], ["modular_industrial_pipes_01", 4.0, 0.1, 0, {"z": 1.0, "solid": false}]],
	"B11": [["valve", 1.2, 5.25, 180, {"z": 1.3, "solid": false}]],
	"B12": [["switchbox", 3.92, 2.0, -90, {"z": 1.1, "solid": false}], ["desk", 2.0, 3.5, 180, {"scale": 0.8}], ["wooden_stool_01", 2.0, 2.7, 0, {}]],
}

# Second layer for the rooms the art direction calls out: each has its own furniture, its own story on the tables.
const ROOMS_MORE := {
	"G06": [["bronze_candelabra", 1.95, 6.45, 180, {"z": 0.93, "solid": false, "scale": 0.7}], ["fireplace", 0.0, 3.7, 90, {}], ["over_mantel", 0.64, 3.7, 90, {"z": 2.0, "scale": 2.5}], ["mantel_clock", 0.3, 3.7, 90, {"z": 1.62, "solid": false}], ["wooden_candlestick", 0.28, 2.9, 90, {"z": 1.62, "solid": false}], ["wooden_candlestick", 0.28, 4.5, 90, {"z": 1.62, "solid": false}],
		["candelabra_floor_lit", 0.65, 1.9, 0, {}], ["candelabra_floor_lit", 0.65, 5.5, 0, {}], ["candelabra_floor_lit", 7.45, 5.3, 0, {}],
		["sideboard", 2.7, 6.55, 180, {}], ["tea_set_01", 2.7, 6.45, 180, {"z": 0.93, "solid": false}], ["brass_goblets", 3.45, 6.45, 180, {"z": 0.93, "solid": false}],
		["GothicCabinet_01", 7.5, 2.9, -90, {}], ["mirror_oval", 7.9, 4.4, -90, {"z": 1.15, "solid": false}], ["hanging_picture_frame_03", 1.0, 6.9, 180, {"z": 1.6, "solid": false}],
		["WoodenChair_01", 7.5, 1.3, -90, {}], ["brass_goblets", 3.75, 3.25, 0, {"z": 0.77, "solid": false, "scale": 0.8}], ["brass_goblets", 4.25, 4.2, 180, {"z": 0.77, "solid": false, "scale": 0.8}]],
	"G04": [["antique_table", 4.4, 0.7, 0, {}], ["candle_tray", 4.2, 0.7, 0, {"z": 0.76, "solid": false}], ["book_stack", 4.7, 0.65, 25, {"z": 0.76, "solid": false}], ["tea_set_01", 2.8, 3.45, 20, {"z": 0.46, "solid": false}], ["candelabra_floor_lit", 2.3, 6.3, 0, {}], ["candelabra_floor_lit", 5.7, 6.3, 0, {}], ["sofa_02", 1.0, 2.6, 90, {}], ["throw_pillows_01", 1.0, 2.6, 90, {"z": 0.42, "solid": false}], ["standing_picture_frame_01", 3.4, 6.72, 180, {"z": 1.62, "solid": false}], ["standing_picture_frame_02", 4.6, 6.72, 180, {"z": 1.62, "solid": false}], ["brass_vase_01", 7.6, 4.95, 0, {"z": 1.21, "solid": false}], ["over_mantel", 4.0, 6.42, 180, {"z": 2.2, "scale": 2.5}]],
	"G05": [["piano", 1.35, 5.45, 180, {}], ["WoodenChair_01", 1.35, 4.5, 0, {}], ["candle_holder", 0.8, 5.5, 180, {"z": 1.26, "solid": false}], ["leather_books", 1.8, 5.5, 170, {"z": 1.26, "solid": false, "scale": 0.8}], ["vintage_sofa", 5.6, 0.6, 0, {}], ["chess_set", 3.6, 4.15, 20, {"z": 0.36, "solid": false}], ["candelabra_floor_lit", 0.7, 5.3, 0, {}], ["WoodenChair_01", 5.6, 5.2, -150, {}], ["round_wooden_table_01", 1.2, 1.0, 0, {}], ["ceramic_vase_04", 1.2, 1.0, 0, {"z": 0.78, "solid": false}]],
	"G08": [["grandfather_krag", 5.45, 8.5, 180, {}], ["candelabra_floor_lit", 1.2, 8.3, 0, {}], ["candelabra_floor_lit", 4.8, 8.3, 0, {}], ["gothic_statue", 0.7, 6.0, 90, {}], ["gothic_statue", 5.3, 6.0, -90, {}], ["antique_estoc", 0.1, 5.0, 90, {"z": 1.5, "solid": false}], ["horse_head", 5.92, 5.6, -90, {"z": 2.2, "solid": false}]],
	"G03": [["candelabra_floor_lit", 14.0, 2.85, 0, {}], ["candelabra_floor_lit", 2.0, 0.35, 0, {}], ["gothic_statue", 21.0, 0.8, 0, {}], ["ceramic_vase_02", 8.0, 0.32, 0, {}], ["wall_clock", 7.5, 3.12, 180, {"z": 2.0, "solid": false}]],
	"G17": [["medieval_books", 4.2, 3.3, 30, {"solid": false}], ["leather_books", 4.8, 4.75, 15, {"z": 0.78, "solid": false, "scale": 0.8}], ["clipboard", 1.5, 2.2, 15, {"z": 0.76, "solid": false}], ["round_spectacles", 2.3, 2.25, -20, {"z": 0.76, "solid": false}], ["magnifying_glass_01", 2.2, 2.45, 40, {"z": 0.76, "solid": false}], ["binder_notebook", 1.4, 2.5, -30, {"z": 0.76, "solid": false}], ["book_encyclopedia_set_01", 4.3, 2.7, 70, {"solid": false, "scale": 0.7}], ["binder_notebook", 4.6, 3.1, 110, {"solid": false}], ["round_wooden_table_01", 4.8, 4.9, 0, {}], ["chess_set", 4.8, 4.9, 15, {"z": 0.78, "solid": false}], ["WoodenChair_01", 4.3, 5.7, 170, {}], ["vintage_binocular", 1.75, 0.45, 20, {"z": 0.95, "solid": false}], ["seadogs_compass", 2.1, 0.5, 0, {"z": 0.95, "solid": false}]],
	"G07": [["safe", 0.5, 3.9, 110, {}], ["clipboard", 2.1, 3.5, 10, {"z": 0.74, "solid": false}], ["round_spectacles", 2.55, 3.85, 25, {"z": 0.74, "solid": false}], ["vintage_pocket_watch", 3.15, 3.88, 0, {"z": 0.74, "solid": false}], ["wicker_basket_02", 0.4, 3.9, 0, {"solid": false}], ["wall_clock", 4.92, 3.4, -90, {"z": 2.0, "solid": false}]],
	"G10": [["ceramic_pot", 3.9, 3.3, 0, {"z": 0.85, "solid": false}], ["wooden_cutting_board", 4.7, 2.8, 15, {"z": 0.85, "solid": false}], ["yellow_onion", 4.6, 2.75, 0, {"z": 0.88, "solid": false}], ["lemon", 4.8, 2.9, 0, {"z": 0.88, "solid": false}], ["food_apple_01", 3.8, 2.75, 0, {"z": 0.85, "solid": false}], ["jug_01", 4.9, 3.25, 0, {"z": 0.85, "solid": false}], ["wooden_spoon", 3.5, 2.85, 40, {"z": 0.85, "solid": false}], ["painted_wooden_cabinet", 0.45, 1.6, 90, {}], ["brass_pot_02", 0.45, 1.6, 0, {"z": 1.02, "solid": false}], ["painted_wooden_shelves", 5.2, 0.12, 0, {"z": 1.5, "solid": false}], ["wall_clock", 2.2, 0.08, 0, {"z": 2.2, "solid": false}]],
	"G14": [["dustpan", 0.3, 3.5, 40, {"solid": false}], ["garden_gloves_01", 2.2, 1.3, 30, {"z": 0.86, "solid": false}]],
	"G13": [["painted_wooden_nightstand", 3.6, 3.4, 180, {}], ["wooden_lantern_01", 3.6, 3.4, 0, {"z": 0.6, "solid": false}], ["rubber_boots", 3.3, 2.6, 40, {"solid": false}], ["round_spectacles", 0.6, 2.8, 20, {"z": 0.74, "solid": false}]],
	"U11": [["painted_wooden_chair_01", 0.5, 1.2, 80, {}], ["rubber_boots", 0.6, 3.3, 30, {"solid": false}], ["vintage_crutches_01", 3.8, 2.0, -90, {"solid": false}]],
	"U05": [["forgotten_mirror", 6.5, 0.6, -40, {}], ["dressing_table", 0.5, 4.9, 90, {}], ["WoodenChair_01", 1.4, 4.9, -90, {}], ["apothecary", 0.45, 4.9, 90, {"z": 0.78, "solid": false, "scale": 0.7}], ["vintage_pocket_watch", 1.8, 5.5, 0, {"z": 0.7, "solid": false}], ["round_spectacles", 5.15, 5.6, 20, {"z": 0.7, "solid": false}], ["brass_candleholders", 0.42, 3.0, 90, {"z": 1.02, "solid": false, "scale": 0.8}], ["ceramic_vase_01", 0.45, 3.5, 0, {"z": 1.02, "solid": false}], ["vintage_suitcase", 6.3, 4.8, -80, {}], ["throw_pillows_01", 4.8, 2.2, 10, {"solid": false}]],
	"U03": [["doll", 5.0, 3.5, 200, {"z": 0.42, "solid": false}], ["doll", 3.4, 0.55, 20, {"z": 0.4, "solid": false, "scale": 0.8}], ["wheelchair_01", 5.3, 1.0, -135, {}], ["horse_statue_01", 3.9, 4.55, 180, {"z": 0.6, "solid": false}]],
	"U10": [["safe", 4.5, 0.6, -90, {}], ["ornate_war_hammer", 0.1, 2.9, 90, {"z": 1.4, "solid": false}], ["antique_estoc", 4.9, 3.0, -90, {"z": 1.3, "solid": false}], ["kite_shield", 0.09, 1.5, 90, {"z": 1.65, "solid": false}], ["ornate_medieval_mace", 2.5, 2.6, 30, {"z": 0.3, "solid": false}], ["hatchet", 2.1, 0.5, 15, {"z": 0.76, "solid": false}]],
	"G20": [["seeding_tray_01", 0.45, 3.2, 0, {"z": 0.42, "solid": false}], ["planter_box_02", 0.45, 3.2, 90, {}], ["trowel_01", 0.45, 3.4, 30, {"z": 0.42, "solid": false}], ["garden_gloves_01", 2.5, 2.4, 40, {"solid": false}], ["moss_01", 0.6, 5.0, 0, {"solid": false}], ["potted_plant_04", 2.6, 6.8, 0, {"solid": false}], ["can_rusted", 2.6, 4.1, 0, {"solid": false}]],
	"G21": [["wooden_table_02", 4.0, 2.6, 0, {}], ["planter_pot_clay", 3.7, 2.45, 0, {"z": 0.8, "solid": false}], ["potted_plant_04", 4.3, 2.75, 0, {"z": 0.8, "solid": false}], ["seeding_tray_01", 4.1, 2.4, 20, {"z": 0.8, "solid": false}], ["wooden_table_02", 7.4, 3.8, 90, {}], ["planter_pot_clay", 7.2, 4.3, 0, {"z": 0.8, "solid": false}], ["potted_plant_01", 5.6, 5.2, 40, {}], ["potted_plant_02", 2.2, 4.6, 0, {}], ["pachira_aquatica_01", 9.6, 5.3, 0, {"scale": 0.55}], ["wooden_bucket_02", 8.8, 2.2, 0, {"solid": false}], ["garden_gloves_01", 4.5, 2.5, 30, {"z": 0.8, "solid": false}], ["planter_box_02", 11.3, 4.2, -90, {}], ["seeding_tray_01", 10.8, 2.0, 0, {"z": 0.8, "solid": false}], ["moss_01", 3.0, 3.0, 0, {"solid": false}], ["moss_01", 7.0, 2.0, 40, {"solid": false}], ["rusted_spade_01", 4.6, 0.4, 0, {"solid": false}], ["potted_plant_04", 8.6, 0.6, 0, {"solid": false}], ["trowel_01", 5.2, 0.6, 20, {"solid": false}]],
	"B04": [["metal_toolbox", 2.0, 5.6, 0, {}], ["small_oil_can_01", 2.0, 5.6, 0, {"z": 0.3, "solid": false}], ["crowbar_01", 0.3, 3.6, 90, {"solid": false}], ["rusted_spade_01", 7.7, 4.6, -90, {"solid": false}], ["can_rusted", 6.6, 1.0, 0, {"solid": false}]],
	"B02": [["old_military_crate", 6.2, 3.4, 170, {"scale": 0.7}], ["street_rat", 3.2, 1.2, 40, {"solid": false}], ["mousetrap", 2.6, 0.9, 0, {"solid": false}]],
	"A02": [["wheelchair_01", 1.5, 3.2, 60, {}], ["vintage_crutches_01", 7.6, 4.2, -90, {"solid": false}], ["mirror_oval", 7.8, 2.0, -90, {"solid": false, "z": 0.25}], ["gothic_statue", 1.1, 1.1, 45, {}], ["hanging_picture_frame_02", 3.8, 5.6, 170, {"z": 0.0, "solid": false}]],
}

# room: [kind, x, y, optional z or wall yaw]. kinds: chandelier, chandelier2, lantern, sconce (x, y, yaw), iron (x, y, yaw), lamp (x, y, z), candles (x, y, z),
# fire (x, y), caged (x, y), bulb (x, y, yaw), glow (x, y, z, energy, range, colour name)
const LIGHTS := {
	"G02": [["lantern", 1.8, 2.0], ["sconce", 0.09, 1.6, 90], ["sconce_failing", 3.51, 1.0, -90]],
	"G03": [["sconce", 3.0, 3.1, 180], ["sconce", 10.0, 3.1, 180], ["sconce", 17.0, 3.1, 180], ["sconce", 12.5, 0.09, 0], ["sconce", 20.0, 0.09, 0]],
	"G04": [["chandelier_dim", 3.6, 3.0], ["lamp", 6.3, 1.2, 0.95], ["sconce", 0.09, 1.5, 90], ["sconce", 0.09, 4.0, 90]],
	"G05": [["chandelier_dim", 3.5, 3.0], ["sconce", 0.09, 1.8, 90], ["sconce", 1.2, 5.91, 180], ["candles", 6.4, 5.4, 1.2]],
	"G06": [["chandelier_dim", 4.0, 3.7], ["candles", 2.7, 6.3, 1.15], ["sconce", 7.91, 1.0, -90]],
	"G07": [["lamp", 2.5, 3.9, 1.0], ["bulb", 0.09, 2.5, 90]],
	"G08": [["chandelier2", 3.0, 1.2], ["sconce", 0.09, 7.4, 90], ["sconce", 5.91, 7.4, -90], ["sconce", 0.09, 2.6, 90], ["sconce", 5.91, 2.6, -90]],
	"G09": [["bulb", 2.0, 2.91, 180]],
	"G10": [["caged", 3.5, 3.0], ["bulb", 0.09, 4.5, 90], ["bulb", 6.91, 1.6, -90], ["glow", 2.0, 5.0, 0.5, 1.4, 5.0, "fire"]],
	"G11": [["bulb", 3.91, 2.0, -90]],
	"G12": [["caged", 2.5, 0.9], ["bulb", 9.5, 0.09, 0], ["bulb_dead", 4.5, 1.71, 180], ["caged", 16.5, 0.9]],
	"G13": [["lamp", 0.5, 1.0, 0.95]],
	"G14": [["caged", 2.5, 2.0]],
	"G15": [["bulb", 2.0, 3.41, 180]],
	"G16": [["sconce", 0.09, 2.2, 90]],
	"G17": [["chandelier_dim", 3.5, 3.7], ["lamp", 1.7, 2.3, 1.0], ["sconce", 5.5, 0.09, 0], ["sconce", 5.0, 6.91, 180], ["sconce", 0.09, 1.2, 90]],
	"G18": [["bulb", 0.09, 2.0, 90]],
	"G20": [["cage", 1.5, 5.0, 3.0], ["cage", 1.5, 1.8, 3.0], ["cage", 1.5, 8.2, 3.0], ["glow", 1.5, 5.0, 2.5, 1.4, 9.0, "cold"]],
	"G21": [["cage", 6.0, 3.5, 3.4], ["cage", 2.5, 3.5, 3.2], ["cage", 9.5, 3.5, 3.2], ["glow", 6.0, 3.5, 3.0, 1.6, 12.0, "cold"]],
	"G22": [["lamp", 3.6, 1.8, 0.85]],
	"G24": [["bulb", 0.09, 0.4, 90]],
	"G25": [["bulb", 0.3, 0.09, 0]],
	"G26": [["bulb", 2.0, 4.41, 180]],
	"U01": [["chandelier2", 3.0, 8.0], ["sconce", 0.09, 2.0, 90], ["sconce", 5.91, 6.0, -90]],
	"U02": [["sconce", 4.0, 0.09, 0], ["sconce", 9.0, 2.11, 180]],
	"U13": [["sconce", 4.0, 0.09, 0]],
	"U03": [["lamp", 3.9, 4.6, 0.95], ["sconce", 0.09, 1.2, 90]],
	"U04": [["lamp", 2.6, 4.6, 0.95], ["sconce", 0.09, 2.5, 90]],
	"U05": [["chandelier_dim", 3.5, 2.6], ["lamp", 1.9, 5.65, 1.05], ["sconce", 5.0, 5.91, 180]],
	"U06": [["bulb", 0.45, 2.91, 180]],
	"U07": [["bulb", 3.4, 2.91, 180]],
	"U08": [["chandelier_dim", 2.5, 3.0], ["lamp", 4.6, 3.3, 1.1], ["sconce", 0.09, 4.5, 90]],
	"U09": [["bulb", 2.0, 3.91, 180]],
	"U10": [["antler", 2.5, 2.5], ["sconce", 4.91, 3.8, -90], ["sconce", 0.09, 1.0, 90]],
	"U11": [["lamp", 3.55, 0.45, 0.9]],
	"U12": [["bulb", 2.0, 0.09, 0]],
	"A01": [["lantern_low", 2.0, 2.0]],
	"A02": [["lantern_low", 2.0, 3.0], ["lantern_low", 6.0, 2.5]],
	"A03": [["lamp", 2.5, 3.6, 0.85]],
	"A04": [["caged", 4.5, 3.0], ["bulb", 0.09, 1.0, 90]],
	"A05": [["lantern_low", 2.5, 1.0], ["lantern_low", 2.5, 3.6]],
	"A06": [["bulb", 2.6, 0.09, 0], ["lantern_low", 2.4, 2.4]],
	"A07": [["bulb", 0.09, 3.0, 90]],
	"B01": [["bulb", 0.09, 1.5, 90]],
	"B02": [["bulb", 0.09, 2.0, 90], ["bulb", 6.91, 2.0, -90]],
	"B03": [["bulb", 2.0, 3.91, 180]],
	"B04": [["glow", 4.0, 2.2, 0.8, 2.2, 5.0, "fire"], ["bulb", 0.09, 3.0, 90], ["bulb", 7.91, 2.0, -90]],
	"B05": [["lamp", 1.2, 0.5, 0.9]],
	"B06": [["bulb", 0.09, 4.0, 90], ["bulb", 6.91, 1.0, -90]],
	"B07": [["bulb", 1.0, 0.09, 0], ["bulb", 7.0, 2.91, 180]],
	"B08": [["glow", 8.5, 5.0, 2.0, 2.4, 9.0, "cold"], ["glow", 2.5, 3.5, 2.0, 1.6, 8.0, "cold"], ["bulb", 9.91, 5.2, -90]],
	"B09": [["glow", 5.5, 4.5, 3.6, 1.8, 11.0, "cold"], ["glow", 9.6, 5.0, 1.2, 0.8, 4.0, "warm_dim"]],
	"B10": [["bulb", 2.5, 0.09, 0], ["bulb", 7.0, 2.11, 180]],
	"B11": [["bulb", 0.09, 2.5, 90], ["bulb", 4.91, 3.5, -90]],
	"B12": [["lamp", 2.0, 3.4, 0.9]],
	"B13": [["glow", 4.0, 0.7, 1.0, 1.2, 5.0, "cold"], ["glow", 9.0, 0.7, 1.0, 1.2, 5.0, "cold"]],
}
# What a room is for decides how much it shows (docs/art/horror-principles.md): the save rooms are the brightest, steadiest,
# warmest places in the house, corridors light only the floor under each fitting and fall away into the dark, the big rooms
# keep their light to the walls and leave the middle and the ceiling dim, the service and lower floors belong to the torch.
const OPEN := ["G04", "G05", "G06", "G08", "G16", "G17", "G18", "G21", "U01", "U03", "U04", "U05", "U08", "U10", "U11", "B09"]
const MOODS := {
	#            light, reach, ambient, fog
	"refuge":   [1.0, 1.0, 0.24, 0.012],
	"open":     [0.75, 0.85, 0.15, 0.028],
	"corridor": [0.8, 0.75, 0.11, 0.06],
	"service":  [0.8, 0.8, 0.12, 0.04],
	"outdoor":  [1.0, 1.0, 0.12, 0.02],
}
const COLD_HEARTHS := ["G04"]       # the bible: the drawing-room ashes are long cold
const SWAYING := ["G08"]            # a chandelier that moves a little in the draught, and its shadows with it

func mood(room: String) -> String:
	var r = m._room(room)
	if r == null or r.is_empty():
		return "open"
	if r.kind == "outdoor":
		return "outdoor"
	if r.get("safe", false):
		return "refuge"
	if r.kind == "corridor":
		return "corridor"
	return "open" if room in OPEN else "service"

const COLORS := {"warm": Color(1.0, 0.82, 0.66), "warm_dim": Color(1.0, 0.76, 0.58), "candle": Color(1.0, 0.72, 0.48), "fire": Color(1.0, 0.6, 0.34), "bulb": Color(1.0, 0.85, 0.7), "cold": Color(0.58, 0.68, 0.85), "service": Color(0.94, 0.89, 0.78)}

var m: Manor
var _scenes := {}
var _size := {}
var _bulb_mesh: SphereMesh
var _flicker: Array = []          # {light, base, room, speed}
var key_lights := {}              # room -> [lights], the ones that may cast shadows while the player is near
var _shadowed: Array = []
var _t := 0.0
var placed: Array = []            # what went where, for --test=clear
var extra_models := false         # --test=props: look at models the tables don't use yet
var missing: Array = []           # models asked for that didn't load: a failure in --test=clear

func _init(world: Manor) -> void:
	m = world
	_bulb_mesh = SphereMesh.new()
	_bulb_mesh.radius = 0.035; _bulb_mesh.height = 0.07; _bulb_mesh.radial_segments = 8; _bulb_mesh.rings = 4

# ---------------------------------------------------------------- render layers
# Lights here don't cast shadows, so nothing would stop them shining through walls. Instead each room's surfaces sit on a render
# layer no touching room shares (rooms are coloured like a map) and each light reaches its own room's layer plus everything that
# isn't a room: the player, the Listener, doors, pickups (see light_mask). Bits 0-2 belong to the rest of the game.
const FIRST_ROOM_LAYER := 3       # bit index
const ROOM_LAYERS := 17
var _room_layers := {}

func _colour_rooms() -> void:
	var rooms: Array = m.data.ROOMS.filter(func(r): return r.kind != "outdoor")
	var touching := {}
	for a in rooms:
		touching[a.id] = []
		for b in rooms:
			if a.id == b.id:
				continue
			var gap := 0.9     # through a wall, or a floor
			var meet: bool = a.x[0] - gap < b.x[1] and b.x[0] - gap < a.x[1] and a.y[0] - gap < b.y[1] and b.y[0] - gap < a.y[1]
			if meet and absf(m._floor_z(a) - m._floor_z(b)) < 6.0:
				touching[a.id].append(b.id)
	for r in rooms:
		var used := {}
		for o in touching[r.id]:
			if _room_layers.has(o):
				used[_room_layers[o]] = true
		var c := 0
		while used.has(c) and c < ROOM_LAYERS - 1:
			c += 1
		_room_layers[r.id] = c

func room_layer(room: String) -> int:
	if _room_layers.is_empty():
		_colour_rooms()
	return 1 << (FIRST_ROOM_LAYER + int(_room_layers.get(room, 0)))

## What a room's lights reach: its own layer and everything that isn't another room's. Excluding only the other rooms (not the
## player's shadow body or the outside shell as well) matters: lights masked against those leave stale light/geometry pairs
## in Godot 4.7's culler, reported as "BUG, indexing did not unpair geometries from light" when the level is freed.
func light_mask(room: String) -> int:
	var all_rooms := ((1 << ROOM_LAYERS) - 1) << FIRST_ROOM_LAYER
	var own := room_layer(room) if _room_layers.has(room) else 0      # outdoors has no room layer of its own
	return (0xFFFFF & ~all_rooms) | own

func set_room_layer(n: Node, room: String) -> void:
	var r = m._room(room) if room != "" else null
	var bit: int = Wrenfield.OUTDOOR_LAYER if r != null and r.kind == "outdoor" else room_layer(room)
	if n is MeshInstance3D and (n as MeshInstance3D).layers != bit:
		(n as MeshInstance3D).layers = bit
	for mi in n.find_children("*", "MeshInstance3D", true, false):
		if mi.layers != bit:
			mi.layers = bit

# ---------------------------------------------------------------- loading and fitting
func _path(model: String) -> Array:
	if CAL.has(model):
		return CAL[model]
	if model in PH or (extra_models and ResourceLoader.exists(P % [model, model])):
		return [P % [model, model], 0.0, Vector3.ZERO]
	return []

func _scene(path: String) -> PackedScene:
	if not _scenes.has(path):
		_scenes[path] = load(path) if ResourceLoader.exists(path) else null
	return _scenes[path]

static func _bounds(n: Node, xf: Transform3D, out: Array) -> void:
	var x := xf
	if n is Node3D:
		x = xf * (n as Node3D).transform
	if n is MeshInstance3D and n.mesh:
		var a: AABB = x * n.mesh.get_aabb()
		out[0] = a if out[0] == null else (out[0] as AABB).merge(a)
	for c in n.get_children():
		_bounds(c, x, out)

## A calibrated instance: base rotation applied, scaled to its target height, standing on y = 0, centred on its footprint.
func make(model: String, extra_scale := 1.0) -> Node3D:
	var cal := _path(model)
	if cal.is_empty():
		return null
	var ps := _scene(cal[0])
	if ps == null:
		return null
	var inner: Node3D = ps.instantiate()
	inner.rotation_degrees = cal[2]
	var key: String = cal[0] + str(cal[2])
	if not _size.has(key):
		var holder := Node3D.new()
		holder.add_child(inner)
		var out: Array = [null]
		_bounds(holder, Transform3D.IDENTITY, out)
		holder.remove_child(inner)
		holder.free()
		_size[key] = out[0] if out[0] != null else AABB()
	var a: AABB = _size[key]
	var s: float = extra_scale
	if float(cal[1]) > 0.0 and a.size.y > 0.0001:
		s *= float(cal[1]) / a.size.y
	inner.scale = Vector3.ONE * s
	inner.position = -Vector3(a.get_center().x, a.position.y, a.get_center().z) * s
	var root := Node3D.new()
	root.name = model
	root.add_child(inner)
	root.set_meta("size", a.size * s)
	var tint: Array = TINT.get(model, [])
	for mi in root.find_children("*", "MeshInstance3D", true, false):
		_matte(mi, tint)
	return root

## Whatever the seller's shader settings were: nothing in this house is lacquered.
func _matte(mi: MeshInstance3D, tint: Array) -> void:
	if mi.mesh == null:
		return
	for s in mi.mesh.get_surface_count():
		var src = mi.mesh.surface_get_material(s)
		if src == null and not tint.is_empty():
			src = _blank
		if src is StandardMaterial3D:
			var key := [src, tint]
			var mat: StandardMaterial3D = _matte_cache.get(key)
			if mat == null:
				mat = src.duplicate()
				if not tint.is_empty():
					if tint.size() > 1:
						mat.albedo_texture = null
						mat.albedo_color = tint[0]
					else:
						mat.albedo_color *= tint[0]
				mat.roughness = maxf(mat.roughness, 0.68)
				mat.metallic_specular = 0.25
				if mat.clearcoat_enabled:
					mat.clearcoat_enabled = false
				if mat.metallic > 0.5:           # no reflection probes in this renderer setup: full metal renders black
					mat.metallic = 0.45
					mat.roughness = clampf(mat.roughness, 0.42, 0.55)
				_matte_cache[key] = mat
			mi.set_surface_override_material(s, mat)

var _matte_cache := {}
var _blank := StandardMaterial3D.new()

func _collider(pos: Vector3, yaw: float, size: Vector3, label := "") -> CollisionShape3D:
	var body := m.get_node_or_null("Props") as StaticBody3D
	if body == null:
		body = StaticBody3D.new(); body.name = "Props"; body.collision_layer = ArtSlice.L_PROP; body.collision_mask = 0; m.add_child(body)
	var cs := CollisionShape3D.new(); var b := BoxShape3D.new(); b.size = size; cs.shape = b
	cs.transform = Transform3D(Basis(Vector3.UP, yaw), pos + Vector3(0, size.y * 0.5, 0))
	if label != "":
		cs.name = label
	body.add_child(cs)
	return cs

## The tables think in spec coordinates, where north is +Y: 0 backs onto a south wall and faces north, 180 the reverse, 90 faces east.
## Models face their own +Z, and in the engine north is -Z.
static func table_yaw(degrees: float) -> float:
	return deg_to_rad(180.0 - degrees)

func place(room: String, model: String, x: float, y: float, yaw_deg: float, opt: Dictionary, parent: Node3D) -> Node3D:
	var n := make(model, float(opt.get("scale", 1.0)))
	if n == null:
		if not missing.has(model):
			push_warning("art: no model " + model)
			missing.append(model)
		return null
	var z: float = float(opt.get("z", 0.0))
	var yaw := table_yaw(yaw_deg)
	n.position = m.P(room, x, y, z)
	n.rotation.y = yaw
	set_room_layer(n, room)
	parent.add_child(n)
	var size: Vector3 = n.get_meta("size")
	if not opt.get("nosnap", false) and (opt.get("backed", false) or (z > 0.9 and not opt.get("solid", false))):
		_snap_to_wall(room, n, size)
	var solid: bool = opt.get("solid", z < 0.2 and size.y > 0.4)
	var e := {"room": room, "model": model, "pos": n.position, "yaw": yaw, "size": size, "wall": z > 0.5, "node": n, "src": _src}
	placed.append(e)
	if solid:
		e.cs = _collider(n.position, yaw, Vector3(size.x * 0.9, minf(size.y, 2.2), size.z * 0.9), room + "_" + model)
	if size.y < 0.6 and z > 0.0 or size.length() < 0.8:
		for mi in n.find_children("*", "MeshInstance3D", true, false):
			mi.visibility_range_end = 11.0     # small things stop being drawn across a long room
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	return n

## Small things stand on what is really under them. The heights in the tables are guesses; the top of a sideboard or a
## mantel is wherever its mesh says. Each small lifted piece drops (or rises) onto the highest upward-facing triangle of the
## furniture below its middle, within 35 cm of where it was put. extra: story props built outside place().
func settle_small(extra: Array) -> void:
	var under := furniture(extra)
	for e in placed:
		var n: Node3D = e.get("node")
		var sz: Vector3 = e.size
		if n == null or not is_instance_valid(n) or sz.y >= 0.6 or sz.x * sz.z > 0.5:
			continue
		var floor_y: float = m.P(e.room, 0, 0, 0).y
		if n.position.y - floor_y < 0.05:
			continue
		var top := _surface_under(n.global_position, 0.45, n, under)
		if top > -INF:
			n.position.y += top - n.global_position.y
			e.pos = n.position

## Everything something small could stand on.
func furniture(extra: Array) -> Array:
	var out: Array = []
	for e in placed:
		var n: Node3D = e.get("node")
		if n and is_instance_valid(n) and (e.size as Vector3).y >= 0.25:
			out.append(n)
	out.append_array(extra)
	return out

var _faces := {}

func _surface_under(p: Vector3, reach: float, skip: Node, nodes: Array) -> float:
	var best := -INF
	for f in nodes:
		if f == skip or not is_instance_valid(f) or not f.is_inside_tree():
			continue
		for mi in f.find_children("*", "MeshInstance3D", true, false):
			if mi.mesh == null or not mi.visible:
				continue
			var xf: Transform3D = mi.global_transform
			var box: AABB = xf * mi.mesh.get_aabb()
			if p.x < box.position.x or p.x > box.end.x or p.z < box.position.z or p.z > box.end.z:
				continue
			if box.position.y > p.y + reach or box.end.y < p.y - reach:
				continue
			if not _faces.has(mi.mesh):
				_faces[mi.mesh] = mi.mesh.get_faces()
			var tris: PackedVector3Array = _faces[mi.mesh]
			var lo: Vector3 = xf.affine_inverse() * (p - Vector3(0, reach, 0))
			# straight down through the piece, in the mesh's own space: the first upward face it meets within reach
			var from: Vector3 = xf.affine_inverse() * (p + Vector3(0, reach, 0))
			var span: Vector3 = lo - from
			for i in range(0, tris.size(), 3):
				var hit = Geometry3D.ray_intersects_triangle(from, span.normalized(), tris[i], tris[i + 1], tris[i + 2])
				if hit == null:
					continue
				var wp: Vector3 = xf * (hit as Vector3)
				if wp.y > p.y + reach or wp.y < p.y - reach:
					continue
				var nrm: Vector3 = (xf.basis * (tris[i + 1] - tris[i]).cross(tris[i + 2] - tris[i])).normalized()
				if absf(nrm.y) < 0.7:
					continue
				best = maxf(best, wp.y)
	return best

## Where along its wall a fitting can actually go: nearest spot clear of doors and windows, keeping within the room.
func free_spot(room: String, x: float, y: float, yaw: float, half: float) -> Vector2:
	var r = m._room(room)
	var along_x: bool = absf(sin(deg_to_rad(yaw))) < 0.5      # yaw 0/180 backs onto a wall running along X
	var length: float = (r.x[1] - r.x[0]) if along_x else (r.y[1] - r.y[0])
	var at: float = x if along_x else y
	var clash := func(s: float) -> bool:
		if s - half < 0.15 or s + half > length - 0.15:
			return true
		var abs_s: float = s + (r.x[0] if along_x else r.y[0])
		var abs_n: float = (r.y[0] + y) if along_x else (r.x[0] + x)
		for w in m.art.windows:
			if w.room != room:
				continue
			var wp: Vector3 = w.pos
			var ws: float = wp.x if along_x else -wp.z
			var wn: float = -wp.z if along_x else wp.x
			if absf(wn - abs_n) < 0.6 and absf(ws - abs_s) < float(w.w) * 0.5 + 0.55 + half:
				return true
		for wl in m.data.layout.walls:     # a wall of another thickness starts here: nothing straddles the step
			if (wl.axis == "y") == along_x and (wl.room == room or wl.neighbour == room) and absf(float(wl.at) - abs_n) < 0.6:
				for edge in [float(wl.s[0]), float(wl.s[1])]:
					if abs_s - half - 0.05 < edge and abs_s + half + 0.05 > edge and edge > (r.x[0] if along_x else r.y[0]) + 0.05 and edge < (r.x[1] if along_x else r.y[1]) - 0.05:
						return true
		for dr in m.data.DOORS:
			if dr.a != room and dr.b != room:
				continue
			# clear of the opening and its architrave (about 15 cm of moulding each side)
			if (dr.wall == "y") == along_x and absf(float(dr.at) - abs_n) < 0.6 and abs_s + half > float(dr.span[0]) - 0.32 and abs_s - half < float(dr.span[1]) + 0.32:
				return true
		return false
	for k in range(0, 40):
		var off := 0.2 * ceili(k * 0.5) * (1.0 if k % 2 == 0 else -1.0)
		if not clash.call(at + off):
			return Vector2(at + off, y) if along_x else Vector2(x, at + off)
	return Vector2.INF       # a wall that's all door and window: hang nothing rather than hang it on the door

## Wall thickness differs from wall to wall, so something hung "near the wall" can sink into it. Anything within 25 cm of the wall
## behind it sits on that wall's actual face.
func _snap_to_wall(room: String, n: Node3D, size: Vector3) -> void:
	var r = m._room(room)
	var back := -n.global_transform.basis.z if n.is_inside_tree() else Basis(Vector3.UP, n.rotation.y) * Vector3.BACK * -1.0
	var along_x: bool = absf(back.x) > 0.7
	if not along_x and absf(back.z) < 0.7:
		return
	var at_spec := Vector2(n.position.x, -n.position.z)
	var side := signf(back.x) if along_x else signf(-back.z)   # towards the wall, in spec axes
	var best := INF
	for w in m.data.layout.walls:
		if (w.axis == "x") != along_x or (w.room != room and w.neighbour != room):
			continue
		var run: float = at_spec.y if along_x else at_spec.x
		if run < float(w.s[0]) - 0.05 or run > float(w.s[1]) + 0.05:
			continue
		var plane: float = float(w.at) - side * float(w.t) * 0.5
		var gap: float = (plane - (at_spec.x if along_x else at_spec.y)) * side - size.z * 0.5
		if gap > -0.4 and gap < 0.35 and absf(gap) < absf(best):
			best = gap
	if best == INF:
		return
	var move: float = best - 0.012
	if along_x:
		n.position.x += side * move
	else:
		n.position.z -= side * move

# ---------------------------------------------------------------- rooms
var _src := "story"       # who is placing: story (Manor), hand (the tables), fixture (LIGHTS), auto (auto_dress)

func build() -> void:
	_src = "hand"
	for room in ROOMS:
		var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(m._room(room)) + 0.3), m)
		for e in ROOMS[room]:
			_entry(room, e, lvl)
	for room in ROOMS_MORE:
		var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(m._room(room)) + 0.3), m)
		for e in ROOMS_MORE[room]:
			_entry(room, e, lvl)
	for r in m.data.ROOMS:
		if r.kind == "outdoor":
			continue
		var room: String = r.id
		var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(r) + 0.3), m)
		_src = "fixture"
		for e in LIGHTS.get(room, []):
			_light(room, e, lvl)
		_fill(room, lvl)
	_src = "story"
	m.room_changed.connect(_on_room)

## Sets of pieces with one name in the tables.
func _entry(room: String, e: Array, lvl: Node3D) -> void:
	var name: String = e[0]; var x: float = e[1]; var y: float = e[2]; var yaw: float = e[3]; var opt: Dictionary = e[4]
	match name:
		"rug": _rug(room, x, y, yaw, opt, lvl, 1.5, 2.3)
		"runner": _rug(room, x, y, yaw, opt, lvl, 0.95, 14.0)
		"mirror":
			var q := free_spot(room, x, y, yaw, 0.5)
			if q == Vector2.INF:
				return
			place(room, "ornate_mirror_01", q.x, q.y, yaw, {"z": opt.get("z", 1.3), "scale": 1.5, "solid": false}, lvl)
		"hang_a", "hang_b", "hang_c", "hang_d", "hang_e", "hang_f", "hang_g": _hang(room, name, x, y, yaw, opt, lvl)
		"chair_set": _dining_chairs(room, x, y, lvl)
		"fireplace": place_fireplace(room, x, y, yaw, m.art.style_of(m._room(room))[1], lvl)
		"candelabra_floor_lit": candelabra_lit(room, "candelabra_floor", x, y, 0.0, yaw, lvl, 2.6)
		"candles_lit": candelabra_lit(room, "candelabra", x, y, float(opt.get("z", 0.9)), yaw, lvl, 1.8)
		"over_mantel":      # on the chimney breast, standing proud of the wall behind it
			var n := place(room, "fancy_picture_frame_01", x, y, yaw, {"z": opt.get("z", 2.1), "scale": opt.get("scale", 2.6), "solid": false, "nosnap": true}, lvl)
			if n:
				_canvas(n, room)
		"table_set", "hanging_pots", "radio", "typewriter_top", "coal", "mech", "table_large", "sideboard", "closet_small", "GothicBed_small": _special(room, name, x, y, yaw, opt, lvl)
		_: place(room, name, x, y, yaw, opt, lvl)

# Canvases for the frames (public domain, from Wikimedia Commons, listed in ASSETS.md). A house collects; it doesn't own one picture 30 times.
const PAINTINGS := 12
var _next_painting := 0
var _canvas_mats := {}

func _canvas(n: Node3D, room: String) -> void:
	var id: int = _next_painting % PAINTINGS
	_next_painting += 1
	var tex: Texture2D = load("res://assets/canvases/%d.jpg" % id)
	if tex == null:
		return
	var size: Vector3 = n.get_meta("size")
	var inner: Node3D = n.get_child(0)
	var upright: bool = tex.get_height() > tex.get_width()
	var w: float = size.x; var h: float = size.y
	if upright != (h > w):       # turn the frame to suit the canvas, about its middle
		var mid := Vector3(0, size.y * 0.5, 0)
		inner.transform = Transform3D(Basis(Vector3.BACK, PI * 0.5), mid) * Transform3D(Basis.IDENTITY, -mid) * inner.transform
		var t := w; w = h; h = t
	if not _canvas_mats.has(id):
		var mat := StandardMaterial3D.new()
		mat.albedo_texture = tex
		mat.albedo_color = Color(0.72, 0.68, 0.62)     # varnish gone brown
		mat.roughness = 0.72; mat.metallic_specular = 0.25
		var q_ratio: float = (w * 0.66) / (h * 0.66)
		var t_ratio := float(tex.get_width()) / tex.get_height()
		if t_ratio > q_ratio:
			mat.uv1_scale = Vector3(q_ratio / t_ratio, 1, 1); mat.uv1_offset = Vector3((1.0 - q_ratio / t_ratio) * 0.5, 0, 0)
		else:
			mat.uv1_scale = Vector3(1, t_ratio / q_ratio, 1); mat.uv1_offset = Vector3(0, (1.0 - t_ratio / q_ratio) * 0.5, 0)
		_canvas_mats[id] = mat
	var q := MeshInstance3D.new()
	var qm := QuadMesh.new(); qm.size = Vector2(w * 0.66, h * 0.66); q.mesh = qm
	q.material_override = _canvas_mats[id]
	q.position = Vector3(0, size.y * 0.5, size.z * 0.14)
	q.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	q.layers = room_layer(room)
	n.add_child(q)

func _hang(room: String, name: String, x: float, y: float, yaw: float, opt: Dictionary, lvl: Node3D) -> void:
	# different sizes and a little crooked, the way a wall of pictures gets after decades
	var kinds := {"hang_a": ["fancy_picture_frame_01", 2.4], "hang_b": ["fancy_picture_frame_02", 2.2], "hang_c": ["fancy_picture_frame_01", 1.7], "hang_d": ["fancy_picture_frame_02", 1.5], "hang_e": ["fancy_picture_frame_02", 1.9], "hang_f": ["fancy_picture_frame_01", 1.3], "hang_g": ["fancy_picture_frame_02", 1.2]}
	var k: Array = kinds[name]
	var q := free_spot(room, x, y, yaw, 0.55)
	if q == Vector2.INF:
		return
	var n := place(room, k[0], q.x, q.y, yaw, {"z": opt.get("z", 1.5), "scale": k[1], "solid": false}, lvl)
	if n:
		n.rotation.z = deg_to_rad(float((hash(room + name) % 5) - 2) * 0.7)
		if k[0].begins_with("fancy"):
			_canvas(n, room)

func _rug(room: String, x: float, y: float, yaw: float, opt: Dictionary, lvl: Node3D, w: float, length: float) -> void:
	var k: float = opt.get("scale", 1.0)
	var mi := MeshInstance3D.new()
	var p := PlaneMesh.new(); p.size = Vector2(w * k, length * k if length < 8.0 else length); mi.mesh = p
	mi.material_override = _rug_material(length > 8.0)
	mi.position = m.P(room, x, y, 0.012)
	mi.rotation.y = deg_to_rad(yaw)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.layers = room_layer(room)
	lvl.add_child(mi)

var _rug_mats := {}
func _rug_material(runner: bool) -> Material:
	if _rug_mats.has(runner):
		return _rug_mats[runner]
	var mat := StandardMaterial3D.new()
	mat.albedo_texture = load(MatLib.TEX_DIR + ("T0136.jpg" if runner else "T0137.jpg"))
	mat.albedo_color = Color(0.46, 0.42, 0.38)
	if runner:
		mat.uv1_scale = Vector3(1.0, 10.0, 1.0)
	var dirs := "res://assets/mats/dirty_carpet/"
	mat.normal_enabled = true; mat.normal_texture = load(dirs + "nor.jpg"); mat.normal_scale = 0.6
	mat.roughness = 1.0; mat.metallic_specular = 0.15
	_rug_mats[runner] = mat
	return mat

func _dining_chairs(room: String, x: float, y: float, lvl: Node3D) -> void:
	# six places and a head chair. They are not all pushed in: someone left in a hurry
	var at := [[-1.05, -1.1, 90, 0.0], [-1.05, 0.0, 87, 0.0], [-1.05, 1.1, 95, 0.05], [1.05, -1.1, -90, 0.0], [1.05, 0.0, -80, 0.22], [1.05, 1.1, -90, 0.0]]
	for a in at:
		var n := place(room, "dining_chair_02", x + a[0] + signf(a[0]) * a[3], y + a[1], a[2], {"solid": true}, lvl)
		if n:
			n.rotation_degrees.y += 0.0
	place(room, "armchair_dining", x, y + 2.45, 180, {"solid": true}, lvl)
	# the table's setting
	var top := 0.77
	for a in [[-0.4, -1.1], [-0.4, 0.0], [-0.4, 1.1], [0.4, -1.1], [0.4, 1.1]]:
		_setting(room, x + a[0], y + a[1], top, lvl)

func _setting(room: String, x: float, y: float, z: float, lvl: Node3D) -> void:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new(); c.top_radius = 0.12; c.bottom_radius = 0.09; c.height = 0.016; c.radial_segments = 20; mi.mesh = c
	mi.material_override = _porcelain()
	mi.position = m.P(room, x, y, z + 0.008)
	mi.visibility_range_end = 14.0
	lvl.add_child(mi)
	place(room, "cutlery", x + 0.17 * signf(x - 3.0), y, 0, {"z": z + 0.01, "solid": false, "scale": 0.8}, lvl)

var _porcelain_mat: StandardMaterial3D
func _porcelain() -> StandardMaterial3D:
	if _porcelain_mat == null:
		_porcelain_mat = StandardMaterial3D.new()
		_porcelain_mat.albedo_color = Color(0.34, 0.33, 0.29); _porcelain_mat.roughness = 0.42; _porcelain_mat.metallic_specular = 0.35
	return _porcelain_mat

func _special(room: String, name: String, x: float, y: float, yaw: float, opt: Dictionary, lvl: Node3D) -> void:
	match name:
		"table_set":
			var cloth := MeshInstance3D.new(); var cb := BoxMesh.new(); cb.size = Vector3(0.62, 0.006, 3.4); cloth.mesh = cb
			cloth.material_override = m.art.material("velvet")
			cloth.position = m.P(room, x, y, 0.765); cloth.layers = room_layer(room)
			lvl.add_child(cloth)
			candelabra_lit(room, "candelabra", x, y - 0.95, 0.77, 0, lvl)
			candelabra_lit(room, "candelabra", x, y + 0.95, 0.77, 0, lvl)
			place(room, "wooden_bowl_01", x, y, 0, {"z": 0.77, "solid": false}, lvl)
			for a in [[-0.05, 0.03], [0.05, -0.02], [0.0, -0.06]]:
				place(room, "food_apple_01", x + a[0], y + a[1], 0, {"z": 0.81, "solid": false}, lvl)
		"hanging_pots":
			# a rack over the worktable: rail on two rods, pans on hooks
			var h: float = m._room(room).get("h", 3.0)
			var top: float = minf(h - 0.1, 2.9)
			var wood: Material = m.art.material("rust")
			var rail := MeshInstance3D.new(); var b := BoxMesh.new(); b.size = Vector3(1.6, 0.03, 0.03); rail.mesh = b; rail.material_override = wood
			rail.position = m.P(room, x, y, 2.35); lvl.add_child(rail)
			for s in [-0.7, 0.7]:
				var rod := MeshInstance3D.new(); var r := BoxMesh.new(); r.size = Vector3(0.018, h - 2.35, 0.018); rod.mesh = r; rod.material_override = wood
				rod.position = m.P(room, x + s, y, 2.35 + (h - 2.35) * 0.5); lvl.add_child(rod)
			var rail_y: float = m.P(room, x, y, 2.35).y
			for pc in [["brass_pan_01", -0.45, 1.0], ["brass_pan_01", -0.1, 0.8], ["frying_pan", 0.3, 1.0]]:
				var pan := place(room, pc[0], x + pc[1], y, 0, {"z": 1.5, "solid": false, "scale": pc[2]}, lvl)
				if pan:      # hung by the handle: the pan stands on edge under its hook
					pan.rotate_object_local(Vector3.RIGHT, PI * 0.5)
					var out: Array = [null]
					_bounds(pan, lvl.global_transform, out)
					if out[0] != null:
						pan.position.y += rail_y - 0.02 - (out[0] as AABB).end.y
		"radio":
			# the set the tape recording came through: the room's focal point
			place(room, "wooden_table_02", x, y, yaw, {"solid": true}, lvl)
			place(room, "vintage_radio_transceiver", x, y, -90, {"z": 0.8, "solid": false}, lvl)
		"typewriter_top":
			pass      # the first typewriter stays exactly where the story has it: see Manor._typewriter
		"coal":
			var pile := MeshInstance3D.new(); var s := SphereMesh.new(); s.radius = 1.0; s.height = 1.2; s.radial_segments = 16; s.rings = 6; pile.mesh = s
			var coal := StandardMaterial3D.new(); coal.albedo_color = Color(0.03, 0.03, 0.035); coal.roughness = 0.6
			coal.normal_enabled = true; coal.normal_texture = load("res://assets/mats/mossy_rock/nor.jpg"); coal.normal_scale = 2.0; coal.uv1_scale = Vector3(5, 5, 5)
			pile.material_override = coal
			pile.position = m.P(room, x, y, 0.0); pile.scale = Vector3(1.2, 0.8, 1.0)
			lvl.add_child(pile)
			_collider(m.P(room, x, y, 0.0), 0.0, Vector3(1.6, 0.45, 1.3))
		"mech":
			# the bell frame: an open oak cradle holding the striking train
			place(room, "wooden_crate_02", x, y, yaw, {"solid": true}, lvl)
			place(room, "gears", x, y, yaw, {"z": 0.5, "solid": false}, lvl)
		"table_large":
			place(room, "wooden_table_02", x, y, 0, {"scale": 1.25, "solid": true}, lvl)
			place(room, "postcard_set_01", x, y, 0, {"z": 1.0, "solid": false}, lvl)
		"sideboard":
			place(room, "vintage_cabinet_01", x, y, yaw, {"solid": true}, lvl)
		"closet_small":
			place(room, "GothicCabinet_01", x, y, yaw, {"scale": 0.85, "solid": true}, lvl)
		"GothicBed_small":
			place(room, "GothicBed_01", x, y, yaw, {"scale": opt.get("scale", 0.8), "solid": true}, lvl)

## What a pickup looks like lying where it was left: small, plain and the right shape. Lying flat, centred on the holder.
func pickup_look(item: String, holder: MeshInstance3D, room: String) -> void:
	var iron := _plain(Color(0.09, 0.085, 0.08), 0.5, 0.45)
	var brass := _plain(Color(0.4, 0.3, 0.13), 0.42, 0.45)
	var paper := _plain(Color(0.62, 0.57, 0.46), 0.95, 0.0)
	var add := func(mesh: PrimitiveMesh, mat: Material, at: Vector3, rot := Vector3.ZERO):
		mesh.material = mat
		var mi := MeshInstance3D.new(); mi.mesh = mesh; mi.position = at; mi.rotation_degrees = rot
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.layers = room_layer(room)
		holder.add_child(mi)
	var box := func(sz: Vector3) -> BoxMesh:
		var b := BoxMesh.new(); b.size = sz; return b
	var cyl := func(r: float, h: float) -> CylinderMesh:
		var c := CylinderMesh.new(); c.top_radius = r; c.bottom_radius = r; c.height = h; c.radial_segments = 10; c.rings = 1; return c
	match item:
		"fire_poker":
			add.call(cyl.call(0.009, 0.72), iron, Vector3(0, -0.015, 0), Vector3(0, 0, 90))
			add.call(cyl.call(0.016, 0.1), brass, Vector3(-0.34, -0.015, 0), Vector3(0, 0, 90))
			add.call(box.call(Vector3(0.05, 0.012, 0.012)), iron, Vector3(0.37, -0.015, 0.012), Vector3(0, 40, 0))
		"pipe_wrench":
			var w := make("pipe_wrench", 1.0)
			if w:
				w.rotation_degrees = Vector3(90, 30, 0)
				set_room_layer(w, room)
				holder.add_child(w)
				holder.mesh = null
				return
		"bolt_cutters":
			for s in [-1.0, 1.0]:
				add.call(cyl.call(0.009, 0.5), iron, Vector3(-0.08, -0.015, s * 0.03), Vector3(0, s * 5.0, 90))
				add.call(box.call(Vector3(0.11, 0.012, 0.022)), iron, Vector3(0.2, -0.015, s * 0.009), Vector3.ZERO)
		"ribbon":     # a typewriter ribbon in its tin
			add.call(cyl.call(0.042, 0.022), iron, Vector3(0, -0.02, 0))
			add.call(cyl.call(0.03, 0.003), paper, Vector3(0, -0.008, 0))
		"generator_fuse":
			add.call(cyl.call(0.014, 0.05), _plain(Color(0.5, 0.48, 0.42), 0.3, 0.0), Vector3(0, -0.018, 0), Vector3(0, 0, 90))
			for s in [-1.0, 1.0]:
				add.call(cyl.call(0.015, 0.012), brass, Vector3(s * 0.03, -0.018, 0), Vector3(0, 0, 90))
		"herb":
			var f := make("fern_02", 0.16)
			if f:
				f.position.y = -0.03
				set_room_layer(f, room)
				holder.add_child(f)
				holder.mesh = null
				return
		_:
			if item.ends_with("_key"):
				add.call(box.call(Vector3(0.06, 0.004, 0.007)), brass, Vector3(0.01, -0.026, 0))
				add.call(cyl.call(0.014, 0.004), brass, Vector3(-0.03, -0.026, 0))
				add.call(box.call(Vector3(0.012, 0.004, 0.014)), brass, Vector3(0.034, -0.026, 0.009))
			else:          # papers: map fragments, diagrams
				add.call(box.call(Vector3(0.21, 0.002, 0.28)), paper, Vector3(0, -0.028, 0), Vector3(0, 12, 0))
	holder.mesh = null

func _plain(color: Color, rough: float, metal: float) -> StandardMaterial3D:
	var key := [color, rough, metal]
	if not _plain_cache.has(key):
		var p := StandardMaterial3D.new(); p.albedo_color = color; p.roughness = rough; p.metallic = metal; p.metallic_specular = 0.3
		_plain_cache[key] = p
	return _plain_cache[key]

var _plain_cache := {}

# ---------------------------------------------------------------- filling the walls
# The tables above place what each room is about. This fills the rest the way decades of living do: along every free stretch of
# wall, furniture from the room's kind with things on top, pictures above it, bits on the floor. Placed from the room's name, so the
# house is the same every run, and after the story's props, so it can keep clear of them, the doors and everything already there.
const KINDS := {
	"formal": {"wall": ["GothicCommode_01", "ClassicNightstand_01", "side_table_tall_01", "ClassicConsole_01", "GreenChair_01", "bookcases", "curio_stand", "Ottoman_01", "GothicCabinet_01", "potted_plant_01", "candelabra_floor", "potted_plant_02"],
		"top": ["antique_ceramic_vase_01", "ceramic_vase_01", "ceramic_vase_03", "wooden_candlestick", "mantel_clock", "book_stack", "bronze_candelabra", "standing_picture_frame_01", "candle_tray"],
		"hang": ["fancy_picture_frame_01", "fancy_picture_frame_02", "fancy_picture_frame_01", "fancy_picture_frame_02", "curio"], "floor": ["book_stack", "medieval_books", "vintage_suitcase"]},
	"bedroom": {"wall": ["GothicCommode_01", "ClassicNightstand_01", "vintage_suitcase", "GreenChair_01", "trunk", "Rockingchair_01", "side_table_tall_01", "Ottoman_01"],
		"top": ["ceramic_vase_01", "candle_holder", "medieval_books", "standing_picture_frame_01", "apothecary", "cherub_mirror"],
		"hang": ["fancy_picture_frame_01", "fancy_picture_frame_02", "ornate_mirror_01"], "floor": ["wicker_basket_01", "book_encyclopedia_set_01", "wooden_bucket_01"]},
	"service": {"wall": ["wooden_display_shelves_01", "wooden_crate_02", "wooden_crate_01", "wooden_table_02", "wooden_stool_01", "worn_metal_rack", "wine_barrel_01", "painted_wooden_bench"],
		"top": ["wooden_bowl_01", "pot_enamel_01", "brass_pot_01", "wicker_basket_01", "Lantern_01", "bottles", "frying_pan"],
		"hang": ["ladles", "coat_rack", "wall_clock", "hanging_picture_frame_03"], "floor": ["wooden_bucket_01", "wicker_basket_01", "wooden_broom", "wooden_crate_01"]},
	"attic": {"wall": ["trunk", "treasure_chest", "vintage_suitcase", "wooden_crate_02", "wooden_crate_01", "GreenChair_01", "Rockingchair_01", "wine_barrel_01", "wooden_stool_01", "ClassicNightstand_01"],
		"top": ["book_encyclopedia_set_01", "wicker_basket_01", "Lantern_01", "standing_picture_frame_01", "wooden_bowl_01"],
		"hang": [], "floor": ["wooden_bucket_01", "wicker_basket_01", "book_encyclopedia_set_01", "toy_horse"]},
	"cellar": {"wall": ["wooden_crate_02", "wooden_crate_01", "wine_barrel_01", "worn_metal_rack", "wooden_stool_01", "treasure_chest"],
		"top": ["Lantern_01", "wooden_bucket_01", "bottles", "wicker_basket_01"],
		"hang": ["modular_industrial_pipes_01"], "floor": ["wooden_bucket_01", "shovel", "pipe_wrench", "can_rusted"]},
}
const ROOM_PALETTE := {
	"G06": {"wall": ["WoodenChair_01", "side_table_tall_01", "ClassicNightstand_01"], "top": ["ceramic_vase_02", "wooden_candlestick", "brass_vase_01"], "hang": ["fancy_picture_frame_02"], "floor": ["wicker_basket_02"]},
	"G17": {"wall": ["bookcases", "bookcases", "side_table_tall_01"], "top": ["leather_books", "brass_vase_02", "candle_holder"], "hang": ["fancy_picture_frame_01"], "floor": ["book_stack", "medieval_books", "binder_notebook", "clipboard"]},
	"G16": {"wall": ["bookcases", "bookcase", "WoodenChair_01"], "top": ["book_encyclopedia_set_01"], "hang": ["fancy_picture_frame_02"], "floor": ["book_encyclopedia_set_01", "binder_notebook"]},
	"G10": {"wall": ["painted_wooden_cabinet", "wooden_table_02", "wine_barrel_01", "wooden_crate_02"], "top": ["ceramic_pot", "jug_01", "brass_pot_01", "wooden_bowl_02", "wooden_cutting_board"], "hang": ["painted_wooden_shelves", "ladles"], "floor": ["wicker_basket_02", "wooden_bucket_02", "dustpan"]},
	"G09": {"wall": ["painted_wooden_cabinet_02", "wooden_crate_01", "wooden_stool_01"], "top": ["ceramic_vase_02", "jug_01", "bottles", "apothecary"], "hang": ["painted_wooden_shelves"], "floor": ["wicker_basket_01"]},
	"U11": {"wall": ["painted_wooden_nightstand", "trunk", "painted_wooden_chair_01"], "top": ["wooden_lantern_01", "binder_notebook"], "hang": ["hanging_picture_frame_03"], "floor": ["rubber_boots", "wooden_bucket_02"]},
	"U03": {"wall": ["kid_rocker", "treasure_chest", "ClassicNightstand_01", "wooden_stool_01"], "top": ["toy_horse", "blocks", "ceramic_vase_03"], "hang": ["hanging_picture_frame_03", "fancy_picture_frame_02"], "floor": ["blocks", "toy_horse", "wicker_basket_01"]},
	"U05": {"wall": ["GothicCommode_01", "WoodenChair_01", "side_table_tall_01", "ClassicNightstand_01"], "top": ["brass_vase_03", "ceramic_vase_01", "standing_picture_frame_02", "book_encyclopedia_set_01"], "hang": ["fancy_picture_frame_01", "ornate_mirror_01"], "floor": ["vintage_suitcase"]},
	"U10": {"wall": ["vintage_cabinet_01", "WoodenChair_01", "old_military_crate", "side_table_01"], "top": ["brass_goblets", "hatchet", "vintage_binocular"], "hang": ["kite_shield", "bull_head", "fancy_picture_frame_02"], "floor": ["old_military_crate"]},
	"G20": {"wall": ["planter_box_01", "planter_box_02", "painted_wooden_bench"], "top": ["planter_pot_clay", "seeding_tray_01", "watering_can_metal_01"], "hang": [], "floor": ["planter_pot_clay", "moss_01", "can_rusted", "trowel_01"]},
	"G21": {"wall": ["planter_box_01", "planter_box_02", "potted_plant_02", "potted_plant_01", "wooden_table_02"], "top": ["planter_pot_clay", "seeding_tray_01", "potted_plant_04"], "hang": [], "floor": ["planter_pot_clay", "moss_01", "can_rusted", "garden_gloves_01"]},
	"B04": {"wall": ["worn_metal_rack", "metal_toolbox", "wine_barrel_01"], "top": ["small_oil_can_01", "can_rusted"], "hang": ["modular_industrial_pipes_01"], "floor": ["crowbar_01", "rusted_spade_01", "can_rusted"]},
}
const NOT_DRESSED := ["G01", "G19", "O05", "G23", "G25", "B08", "B09", "B13", "U09", "A07"]

func _kind_of(r: Dictionary) -> String:
	if r.level == "A":
		return "attic"
	if r.level == "B" or r.level == "N":
		return "cellar"
	if r.id in ["U03", "U04", "U05", "U06", "U11", "A03"]:
		return "bedroom"
	if r.id in ["G03", "G04", "G05", "G06", "G08", "G16", "G17", "U01", "U02", "U08", "U10", "U13"]:
		return "formal"
	return "service"

func _footprint(model: String, scale := 1.0) -> Vector3:
	var key := "%s@%.2f" % [model, scale]
	if not _footprints.has(key):
		var n := make(model, scale)
		_footprints[key] = n.get_meta("size") if n else Vector3.ZERO
		if n:
			n.free()
	return _footprints[key]

var _footprints := {}

func auto_dress() -> void:
	_src = "auto"
	for r in m.data.ROOMS:
		if r.kind == "outdoor" or r.id in NOT_DRESSED or r.has("ramp"):
			continue
		_dress_walls(r)
	_src = "story"

## Spots in spec coordinates that must stay reachable: a little way in from each door, and whatever the story wants pressed.
func _keep_clear(r: Dictionary) -> Array:
	var out := []
	for d in m.data.DOORS:
		if d.a != r.id and d.b != r.id:
			continue
		var mid: float = (d.span[0] + d.span[1]) * 0.5
		var half: float = (d.span[1] - d.span[0]) * 0.5
		for off in [0.4, 1.0]:
			var inward: float = off if ((r.x[0] + r.x[1]) * 0.5 if d.wall == "x" else (r.y[0] + r.y[1]) * 0.5) > float(d.at) else -off
			out.append(Vector3(float(d.at) + inward if d.wall == "x" else mid, mid if d.wall == "x" else float(d.at) + inward, 0.65 + half))
	for it in m.interactables:
		var p: Vector3 = it.pos
		out.append(Vector3(p.x, -p.z, 0.75))
	return out

func _dress_walls(r: Dictionary) -> void:
	var room: String = r.id
	var kind: Dictionary = ROOM_PALETTE.get(room, KINDS[_kind_of(r)])
	var w: float = r.x[1] - r.x[0]; var dp: float = r.y[1] - r.y[0]
	var narrow: float = minf(w, dp)
	var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(r) + 0.3), m)
	var rng := RandomNumberGenerator.new(); rng.seed = hash(room)
	var keep := _keep_clear(r)
	var taken: Array = []    # [x0, x1, y0, y1, height] in room-local metres
	for e in placed:
		if e.room == room:
			var s: Vector3 = e.size
			var b := Basis(Vector3.UP, e.yaw)
			var ex: float = absf(b.x.x) * s.x + absf(b.z.x) * s.z; var ey: float = absf(b.x.z) * s.x + absf(b.z.z) * s.z
			var cx: float = (e.pos as Vector3).x - r.x[0]; var cy: float = -(e.pos as Vector3).z - r.y[0]
			taken.append([cx - ex * 0.5, cx + ex * 0.5, cy - ey * 0.5, cy + ey * 0.5, s.y + (e.pos as Vector3).y - m._floor_z(r)])
	for id in m._props:
		var mi: MeshInstance3D = m._props[id]
		var box: Vector3 = mi.get_meta("box", Vector3.ZERO)
		var cx: float = mi.position.x - r.x[0]; var cy: float = -mi.position.z - r.y[0]
		if box.y > 0.3 and cx > -0.5 and cx < w + 0.5 and cy > -0.5 and cy < dp + 0.5:
			taken.append([cx - box.x * 0.5, cx + box.x * 0.5, cy - box.z * 0.5, cy + box.z * 0.5, box.y])
	var seen_here := {}
	var wall_count := {}
	# south, north, west, east: yaw as in the tables, length along the wall
	for side in [[0.0, w], [180.0, w], [90.0, dp], [-90.0, dp]]:
		var yaw: float = side[0]; var length: float = side[1]
		var along_x: bool = absf(yaw) < 1.0 or absf(yaw) > 179.0
		var at_local := func(s: float, depth: float) -> Vector2:
			match yaw:
				0.0: return Vector2(s, depth)
				180.0: return Vector2(s, dp - depth)
				90.0: return Vector2(depth, s)
			return Vector2(w - depth, s)
		var fits := func(c: Vector2, sx: float, sz: float, tall: float) -> bool:
			var hx: float = (sx if along_x else sz) * 0.5 + 0.08; var hy: float = (sz if along_x else sx) * 0.5 + 0.08
			for t in taken:
				if c.x - hx < t[1] and c.x + hx > t[0] and c.y - hy < t[3] and c.y + hy > t[2]:
					return false
			var world := Vector2(c.x + r.x[0], c.y + r.y[0])
			for q in keep:
				if absf(q.x - world.x) < hx + q.z * 0.6 and absf(q.y - world.y) < hy + q.z * 0.6:
					return false
			for wn in m.art.windows:
				if wn.room == room and tall > 0.75:
					var wp: Vector3 = wn.pos
					var wc := Vector2(wp.x - r.x[0], -wp.z - r.y[0])
					if absf(wc.x - c.x) < hx + float(wn.w) * 0.5 + 0.45 and absf(wc.y - c.y) < hy + float(wn.w) * 0.5 + 0.45 and (wc - c).length() < hx + hy + float(wn.w) + 0.6:
						return false
			return true
		# furniture along the wall
		var cur := 0.35 + rng.randf() * 0.5
		while narrow >= 2.4 and cur < length - 0.4:
			var model: String = kind.wall[rng.randi() % kind.wall.size()]
			if model == "curio_stand":
				model = "ClassicNightstand_01"
			if int(wall_count.get(model, 0)) >= 2:
				cur += 0.3
				continue
			wall_count[model] = int(wall_count.get(model, 0)) + 1
			var fp := _footprint(model)
			var free_depth: float = narrow - fp.z * 2.0
			if fp == Vector3.ZERO or fp.x > length - 0.5 or free_depth < 1.5 or cur + fp.x > length - 0.25:
				cur += 0.4
				continue
			var c: Vector2 = at_local.call(cur + fp.x * 0.5, fp.z * 0.5 + 0.08)
			if not fits.call(c, fp.x, fp.z, fp.y):
				cur += 0.35
				continue
			var n := place(room, model, c.x, c.y, yaw, {"backed": true}, lvl)
			if n:
				var hx: float = (fp.x if along_x else fp.z) * 0.5; var hy: float = (fp.z if along_x else fp.x) * 0.5
				taken.append([c.x - hx, c.x + hx, c.y - hy, c.y + hy, fp.y])
				if fp.y > 0.4 and fp.y < 1.25 and fp.z > 0.25 and not model.begins_with("Green") and not model.begins_with("Rocking") and model != "Ottoman_01":
					var count := 1 + (1 if fp.x > 0.8 else 0)
					for i in count:
						var top: String = kind.top[rng.randi() % kind.top.size()]
						var off := (float(i) - (count - 1) * 0.5) * fp.x * 0.5 + rng.randf_range(-0.05, 0.05)
						var tc: Vector2 = c + (Vector2(off, 0) if along_x else Vector2(0, off))
						place(room, top, tc.x, tc.y, yaw + rng.randf_range(-25.0, 25.0), {"z": fp.y, "solid": false, "scale": 0.7 if top == "book_encyclopedia_set_01" else 1.0}, lvl)
			cur += fp.x + rng.randf_range(0.2, 0.65)
		# pictures and fittings above it
		var pics: Array = kind.hang
		cur = 0.8 + rng.randf() * 0.7
		while not pics.is_empty() and cur < length - 0.6:
			var pic: String = pics[rng.randi() % pics.size()]
			if not pic.begins_with("fancy") and seen_here.has(pic):      # one of a thing per room; only pictures come in numbers
				cur += 0.5
				continue
			seen_here[pic] = true
			var k: float = {"fancy_picture_frame_01": 2.1, "fancy_picture_frame_02": 1.9, "ornate_mirror_01": 1.2}.get(pic, 1.0)
			var fp := _footprint(pic, k)
			var c: Vector2 = at_local.call(cur, 0.05)
			var clear := true
			for t in taken:   # nothing tall in front of it
				if t[4] > 1.3 and c.x > t[0] - fp.x * 0.5 - 0.15 and c.x < t[1] + fp.x * 0.5 + 0.15 and c.y > t[2] - fp.x * 0.5 - 0.15 and c.y < t[3] + fp.x * 0.5 + 0.15:
					clear = false
			var q := free_spot(room, c.x, c.y, yaw, fp.x * 0.5 + 0.1)
			if clear and fp != Vector3.ZERO and q != Vector2.INF and (q - c).length() < 0.05:
				var n := place(room, pic, c.x, c.y, yaw, {"z": rng.randf_range(1.35, 1.55), "scale": k, "solid": false}, lvl)
				if n and pic.begins_with("fancy"):
					n.rotation.z = deg_to_rad(rng.randf_range(-1.2, 1.2))
					_canvas(n, room)
				cur += rng.randf_range(1.3, 2.0)
			else:
				cur += 0.4
		# things left on the floor
		for i in rng.randi_range(1, 3):
			var bit: String = kind.floor[rng.randi() % kind.floor.size()]
			var fp := _footprint(bit)
			var edge: float = maxf(fp.x, fp.z) * 0.5 + 0.25
			var s := rng.randf_range(edge, maxf(length - edge, edge + 0.1))
			var c: Vector2 = at_local.call(s, maxf(rng.randf_range(0.28, 0.55), maxf(fp.x, fp.z) * 0.5 + 0.12))
			if fp != Vector3.ZERO and fits.call(c, fp.x, fp.z, fp.y):
				place(room, bit, c.x, c.y, yaw + rng.randf_range(-40.0, 40.0), {"solid": false, "scale": 0.7 if bit == "book_encyclopedia_set_01" else 1.0}, lvl)
				var hx: float = fp.x * 0.5
				taken.append([c.x - hx, c.x + hx, c.y - hx, c.y + hx, fp.y])

## Something for a pickup to sit on, unless furniture already stands there.
func stand(room: String, x: float, y: float, top: float) -> void:
	var at := m.P(room, x, y, 0.0)
	for e in placed:
		if e.get("wall", false) or (e.size as Vector3).y < 0.3:
			continue
		var local: Vector3 = Basis(Vector3.UP, e.yaw).inverse() * (at - (e.pos as Vector3))
		if absf(local.x) < e.size.x * 0.5 + 0.05 and absf(local.z) < e.size.z * 0.5 + 0.05:
			return
	for k in m._props:
		var mi: MeshInstance3D = m._props[k]
		var box: Vector3 = mi.get_meta("box", Vector3.ZERO)
		var d: Vector3 = mi.position - at
		if box.y > 0.3 and absf(d.x) < box.x * 0.5 + 0.05 and absf(d.z) < box.z * 0.5 + 0.05:
			return
	var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(m._room(room)) + 0.3), m)
	var best := ""
	var err := INF
	for k in ["wooden_stool_01", "ClassicNightstand_01", "side_table_tall_01", "wooden_table_02", "painted_wooden_cabinet"]:
		var h: float = _footprint(k).y
		if h > 0.0 and absf(h - top) < err:
			err = absf(h - top); best = k
	if best == "":
		return
	var k: float = clampf(top / _footprint(best).y, 0.88, 1.12)
	place(room, best, x, y, 0, {"solid": false, "scale": k}, lvl)

## What a story prop's box becomes. Returns true when a model took its place.
func dress_story_prop(id: String, holder: MeshInstance3D, size: Vector3, room: String) -> bool:
	if not STORY.has(id):
		return false
	var model: String = STORY[id]
	if model == "shelf_row":
		# a wall of books: cases side by side along the story's shelf line, not one stretched model
		var count := maxi(1, roundi(size.z / 1.75))
		for i in count:
			var c := make("bookcases")
			if c:
				var deep: float = (c.get_meta("size") as Vector3).z
				c.position = Vector3(size.x * 0.5 - deep * 0.5 - 0.02, -size.y * 0.5, size.z * ((i + 0.5) / count - 0.5))
				c.rotation.y = -PI / 2
				set_room_layer(c, room)
				holder.add_child(c)
				var upper := make("bookcases", 0.8)     # second tier, up to the ceiling
				if upper:
					upper.position = c.position + Vector3(0, 2.3, 0)
					upper.rotation.y = -PI / 2
					set_room_layer(upper, room)
					holder.add_child(upper)
		holder.mesh = null
		return true
	if model == "fireplace":
		var rid: String = room
		var h: float = m.art.ceiling_top(m._room(rid)) - m._floor_z(m._room(rid)) if rid != "" else 3.4
		var fp := _fireplace_node(rid, h, m.art.style_of(m._room(rid))[1] if rid != "" else "plaster")
		fp.position = Vector3(0, -size.y * 0.5, -0.4)    # back against the chimney wall behind the story's box
		set_room_layer(fp, room)
		holder.add_child(fp)
		holder.mesh = null
		return true
	var n := make(model)
	if n == null:
		return false
	var s: Vector3 = n.get_meta("size")
	if s.y < 0.001:
		return false
	# fits the story's footprint without distorting the model: the box is the collider it has to stay inside
	if id in STRETCH:       # a refectory table out of a low carved one: the legs carry the stretch
		var inner: Node3D = n.get_child(0)
		var f := Vector3(size.x / s.x, size.y / s.y, size.z / s.z)
		inner.scale *= f
		inner.position *= f
		n.position = Vector3(0, -size.y * 0.5, 0)
		set_room_layer(n, room)
		holder.add_child(n)
		holder.mesh = null
		return true
	var horizontal := minf(size.x / maxf(s.x, 0.01), size.z / maxf(s.z, 0.01))
	var swapped := minf(size.z / maxf(s.x, 0.01), size.x / maxf(s.z, 0.01))
	var k := clampf(maxf(horizontal, swapped), 0.72, 1.05)
	(n.get_child(0) as Node3D).scale *= k
	(n.get_child(0) as Node3D).position *= k
	if swapped > horizontal:
		n.rotation.y = PI / 2
	n.position = Vector3(0, -size.y * 0.5, 0)
	set_room_layer(n, room)
	holder.add_child(n)
	holder.mesh = null
	return true

## A mantel and surround worthy of the room: carved stone jambs, keystone, oak shelf, iron basket, logs burning. Stands on its local
## origin with its back at z = 0 and its front towards +z. wall_key is the room's wall finish, carried up the chimney breast.
func _fireplace_node(room: String, height: float, wall_key: String) -> Node3D:
	const W := 2.3
	const HW := W * 0.5
	var parts: Array = [
		["flags", -HW - 0.25, HW + 0.25, -0.95, 0.0, 0.0, 0.05],                 # hearth
		["brick", -HW + 0.3, HW - 0.3, -0.07, 0.0, 0.05, 1.15],                  # firebox
		["brick", -HW + 0.3, -HW + 0.34, -0.45, 0.0, 0.05, 1.15],
		["brick", HW - 0.34, HW - 0.3, -0.45, 0.0, 0.05, 1.15],
		["brick", -HW + 0.3, HW - 0.3, -0.45, 0.0, 1.12, 1.17],
		["stairwood", -HW, HW, -0.62, 0.0, 1.5, 1.57],                           # shelf and its mouldings
		["stairwood", -HW - 0.18, HW + 0.18, -0.68, 0.0, 1.57, 1.62],
		["stairwood", -HW + 0.04, HW - 0.04, -0.55, 0.0, 1.45, 1.5],
		["flags", -HW, HW, -0.47, 0.0, 1.15, 1.45],                              # lintel
		["flags", -0.16, 0.16, -0.52, 0.0, 1.12, 1.47],                          # keystone
		["flags", -0.5, -0.2, -0.49, 0.0, 1.27, 1.39], ["flags", 0.2, 0.5, -0.49, 0.0, 1.27, 1.39],
		[wall_key, -HW + 0.08, HW - 0.08, -0.4, 0.0, 1.62, height],              # chimney breast
		["trim", -HW + 0.08, HW - 0.08, -0.43, -0.4, 1.62, 1.72],
		["trim", -HW + 0.08, HW - 0.08, -0.43, -0.4, height - 0.3, height],
		["trim", -HW + 0.08, -HW + 0.2, -0.42, -0.4, 1.62, height], ["trim", HW - 0.2, HW - 0.08, -0.42, -0.4, 1.62, height],
	]
	for side in [-1.0, 1.0]:      # jambs: fluted shaft on a plinth under a capital
		var c: float = side * (HW - 0.16)
		parts.append(["flags", c - 0.16, c + 0.16, -0.47, 0.0, 0.05, 1.15])
		parts.append(["flags", c - 0.2, c + 0.2, -0.53, 0.0, 0.05, 0.32])
		parts.append(["flags", c - 0.2, c + 0.2, -0.53, 0.0, 1.03, 1.15])
		for f in [-0.09, 0.0, 0.09]:
			parts.append(["flags", c + f - 0.022, c + f + 0.022, -0.5, -0.47, 0.34, 1.01])
	# iron basket: front bars and legs
	for i in 7:
		var x := -0.5 + i * (1.0 / 6.0)
		parts.append(["rust", x - 0.012, x + 0.012, -0.42, -0.396, 0.13, 0.42])
	parts.append(["rust", -0.55, 0.55, -0.42, -0.14, 0.11, 0.135])
	parts.append(["rust", -0.55, 0.55, -0.43, -0.39, 0.3, 0.325])
	for s in [-1.0, 1.0]:
		parts.append(["rust", s * 0.55 - 0.03, s * 0.55 + 0.03, -0.45, -0.39, 0.05, 0.5])
	var root: Node3D = m.art.built(parts)
	# logs
	var bark: Material = m.art.material("darkplanks")
	for lg in [[-0.22, 0.25, 0.2, 12.0], [0.22, 0.24, 0.2, -8.0], [0.0, 0.34, 0.26, 4.0]]:
		var mi := MeshInstance3D.new(); var c := CylinderMesh.new(); c.top_radius = 0.06; c.bottom_radius = 0.07; c.height = 0.62; c.radial_segments = 8; c.rings = 1; mi.mesh = c
		mi.material_override = bark
		mi.position = Vector3(lg[0], lg[1], lg[2]); mi.rotation_degrees = Vector3(0, lg[3], 90)
		root.add_child(mi)
	var ember := MeshInstance3D.new(); var sm := SphereMesh.new(); sm.radius = 0.46; sm.height = 0.14; sm.radial_segments = 14; sm.rings = 4; ember.mesh = sm
	var cold: bool = room in COLD_HEARTHS
	var hot := StandardMaterial3D.new(); hot.roughness = 1.0
	if cold:      # a bed of grey ash
		hot.albedo_color = Color(0.32, 0.31, 0.3)
	else:
		hot.albedo_color = Color(0.05, 0.025, 0.02); hot.emission_enabled = true; hot.emission = Color(1.0, 0.3, 0.07); hot.emission_energy_multiplier = 1.6
	ember.material_override = hot; ember.position = Vector3(0, 0.16, 0.26); ember.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(ember)
	if not cold:
		for f in [[0.0, 0.0, 0.8], [-0.24, 25.0, 0.55], [0.22, -30.0, 0.6]]:
			flame(root, Vector3(f[0], 0.56 * float(f[2]) + 0.16, 0.26), Vector2(0.62, 1.05) * float(f[2]), f[1])
	set_room_layer(root, room)
	return root

func place_fireplace(room: String, x: float, y: float, yaw: float, wall_key: String, lvl: Node3D) -> void:
	var r = m._room(room)
	var n := _fireplace_node(room, m.art.ceiling_top(r) - m._floor_z(r), wall_key)
	n.position = m.P(room, x, y, 0.0)
	n.rotation.y = table_yaw(yaw)
	lvl.add_child(n)
	_snap_back(room, n)
	var fwd := Vector3(0, 0, 1).rotated(Vector3.UP, n.rotation.y)
	_collider(n.position + fwd * 0.27, n.rotation.y, Vector3(2.6, 1.6, 0.54), room + "_fireplace")
	placed.append({"room": room, "model": "fireplace", "pos": n.position + fwd * 0.3, "yaw": n.rotation.y, "size": Vector3(2.8, 1.6, 0.9), "wall": false})
	if not room in COLD_HEARTHS:
		_flicker_light(room, n.position + fwd * 0.5 + Vector3(0, 0.5, 0), lvl)

func _flicker_light(room: String, at: Vector3, lvl: Node3D) -> void:
	_omni(room, at, 3.6, 7.5, COLORS.fire, lvl, true, 0.2)

## Back of an origin-at-back piece hard against the wall behind it.
func _snap_back(room: String, n: Node3D) -> void:
	var dir := Vector3(0, 0, 1).rotated(Vector3.UP, n.rotation.y)
	var along_x: bool = absf(dir.x) > 0.7
	var side: float = -signf(dir.x) if along_x else signf(dir.z)
	var here: float = n.position.x if along_x else -n.position.z
	var run: float = -n.position.z if along_x else n.position.x
	var best := INF
	for w in m.data.layout.walls:
		if (w.axis == "x") != along_x or (w.room != room and w.neighbour != room):
			continue
		if run < float(w.s[0]) - 0.05 or run > float(w.s[1]) + 0.05:
			continue
		var plane: float = float(w.at) - side * float(w.t) * 0.5
		var gap: float = (plane - here) * side
		if absf(gap) < 0.6 and absf(gap) < absf(best):
			best = gap
	if best == INF:
		return
	if along_x:
		n.position.x += side * (best - 0.005)
	else:
		n.position.z -= side * (best - 0.005)

var _flame_mesh: QuadMesh
var _flame_mat: ShaderMaterial

## Real flame cards (the art slice's shader): two crossed quads. Local to parent.
func flame(parent: Node3D, at: Vector3, size: Vector2, yaw_deg := 0.0) -> void:
	if _flame_mat == null:
		_flame_mat = ShaderMaterial.new(); _flame_mat.shader = load("res://shaders/flame.gdshader")
		_flame_mesh = QuadMesh.new()
	for extra in [0.0, 90.0]:
		var mi := MeshInstance3D.new()
		var q := _flame_mesh.duplicate() as QuadMesh; q.size = size; mi.mesh = q
		mi.material_override = _flame_mat
		mi.position = at
		mi.rotation_degrees = Vector3(0, yaw_deg + extra, 180)   # the shader's flame is widest at v = 0
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		mi.visibility_range_end = 22.0
		parent.add_child(mi)

## A candelabra with its candles actually burning. The model's three candles sit at the top centre and out on two arms.
func candelabra_lit(room: String, model: String, x: float, y: float, z: float, yaw: float, lvl: Node3D, energy := 2.2) -> void:
	var n := place(room, model, x, y, yaw, {"z": z, "solid": z < 0.1}, lvl)
	if n == null:
		return
	var s: Vector3 = n.get_meta("size")
	var tips := [Vector3(0, s.y * 0.98, 0), Vector3(-s.x * 0.44, s.y * 0.9, 0), Vector3(s.x * 0.44, s.y * 0.9, 0)]
	for t in tips:
		flame(n, t, Vector2(0.035, 0.06) * clampf(s.y / 0.6, 1.0, 1.5))
	_omni(room, n.position + Vector3(0, s.y * 1.02, 0), energy, 5.0, COLORS.candle, lvl, false, 0.1)

# ---------------------------------------------------------------- lights
func _omni(room: String, at: Vector3, energy: float, rng: float, color: Color, lvl: Node3D, key := false, flicker := 0.0, failing := false) -> OmniLight3D:
	var md: Array = MOODS[mood(room)]
	energy *= md[0]
	rng *= md[1]
	if mood(room) == "refuge":       # nothing here wavers
		flicker = 0.0
	var o := OmniLight3D.new()
	o.position = at
	o.light_color = color
	o.light_energy = energy
	o.omni_range = rng
	o.omni_attenuation = 2.0
	o.light_specular = 0.16
	o.light_cull_mask = light_mask(room)
	o.shadow_enabled = false
	o.omni_shadow_mode = OmniLight3D.SHADOW_DUAL_PARABOLOID
	o.shadow_bias = 0.05
	o.distance_fade_enabled = true; o.distance_fade_begin = 20.0; o.distance_fade_length = 5.0
	lvl.add_child(o)
	if key:
		if not key_lights.has(room):
			key_lights[room] = []
		key_lights[room].append(o)
	if flicker > 0.0:
		_flicker.append({"light": o, "base": energy, "room": room, "amount": flicker, "speed": randf_range(7.0, 11.0), "seed": randf() * 50.0, "fail": failing})
	return o

func _glow(at: Vector3, color: Color, energy: float, lvl: Node3D, scale := 1.0) -> void:
	var mi := MeshInstance3D.new()
	mi.mesh = _bulb_mesh
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = Color(color.r * energy, color.g * energy, color.b * energy)
	mi.material_override = mat
	mi.position = at
	mi.scale = Vector3.ONE * scale
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	lvl.add_child(mi)

func _light(room: String, e: Array, lvl: Node3D) -> void:
	var r = m._room(room)
	var h: float = m.art.ceiling_top(r) - m._floor_z(r)
	var kind: String = e[0]
	match kind:
		"chandelier", "chandelier2", "chandelier_dim", "antler":
			var n := place(room, {"chandelier2": "Chandelier_03", "antler": "antler_chandelier"}.get(kind, "Chandelier_01"), e[1], e[2], 0, {"z": h + 0.0, "solid": false}, lvl)
			if n:
				n.position.y = m.P(room, 0, 0, h).y - (n.get_meta("size") as Vector3).y - 0.0
			# a pool around the fitting, not the whole room: the floor under it and the middle of the room stay dim
			var main: bool = kind in ["chandelier", "chandelier2"]
			var o := _omni(room, m.P(room, e[1], e[2], h - 1.1), (4.0 if room in SWAYING else 3.0) if main else 1.8, 4.5 if main else 3.5, COLORS.warm, lvl, room in SWAYING, 0.05)
			if n and room in SWAYING:
				_hang_swinging(room, n, o, m.P(room, e[1], e[2], h), lvl)
		"lantern", "lantern_low":
			var n := place(room, "lantern_chandelier_01", e[1], e[2], 0, {"z": h, "solid": false, "scale": 0.62 if h < 3.6 else 1.0}, lvl)
			if n:
				n.position.y = m.P(room, 0, 0, h).y - (n.get_meta("size") as Vector3).y
			_glow(m.P(room, e[1], e[2], h - 0.42), COLORS.warm, 2.4, lvl, 1.2)
			_omni(room, m.P(room, e[1], e[2], h - 0.65), 3.6 if kind == "lantern" else 3.2, 6.5, COLORS.warm, lvl, true, 0.04)
		"sconce", "sconce_failing":
			var yaw: float = e[3]
			var q := free_spot(room, e[1], e[2], yaw, 0.2)
			if q == Vector2.INF:
				q = Vector2(e[1], e[2])
			place(room, "sconce", q.x, q.y, yaw, {"z": 1.75, "solid": false}, lvl)
			var dir := Vector3(0, 0, 1).rotated(Vector3.UP, table_yaw(yaw))
			var at := m.P(room, q.x, q.y, 1.92) + dir * 0.17
			_glow(at, COLORS.warm, 2.8, lvl, 0.9)
			# held off the wall so it pools instead of burning a hot spot into the paper
			_omni(room, at + dir * 0.22, 3.0, 6.5, COLORS.warm, lvl, mood(room) == "open", 0.5 if kind == "sconce_failing" else 0.03, kind == "sconce_failing")
		"lamp":
			var at := m.P(room, e[1], e[2], e[3] + 0.12)
			_glow(at, COLORS.warm, 2.6, lvl)
			_omni(room, at, 3.2, 6.0, COLORS.warm, lvl, true, 0.04)
		"candles":
			var at := m.P(room, e[1], e[2], e[3])
			_glow(at, COLORS.candle, 3.4, lvl, 0.7)
			_omni(room, at, 2.6, 4.5, COLORS.candle, lvl, false, 0.12)
		"cage":
			var cg := place(room, "candle_cage", e[1], e[2], 0, {"z": float(e[3]) - 0.45, "solid": false}, lvl)
			if cg:      # on a chain from the roof
				var top: float = cg.position.y + (cg.get_meta("size") as Vector3).y
				var chain := MeshInstance3D.new(); var cm := CylinderMesh.new()
				cm.top_radius = 0.006; cm.bottom_radius = 0.006; cm.height = maxf(0.05, m.art.ceiling_top(r) - top); cm.radial_segments = 6; cm.rings = 1
				chain.mesh = cm; chain.material_override = m.art.material("rust")
				chain.position = Vector3(cg.position.x, top + cm.height * 0.5, cg.position.z)
				chain.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				set_room_layer(chain, room)
				lvl.add_child(chain)
			var at := m.P(room, e[1], e[2], e[3])
			_glow(at, COLORS.candle, 3.0, lvl, 0.8)
			_omni(room, at, 3.0, 6.0, COLORS.candle, lvl, false, 0.1)
		"fire":
			var at := m.P(room, e[1], e[2], 0.45) + Vector3(0, 0, 0.4)
			_omni(room, at, 3.6, 7.5, COLORS.fire, lvl, true, 0.2)
		"caged":
			var n := place(room, "caged_hanging_light", e[1], e[2], 0, {"z": h, "solid": false}, lvl)
			if n:
				n.position.y = m.P(room, 0, 0, h).y - (n.get_meta("size") as Vector3).y
			var at := m.P(room, e[1], e[2], minf(h - 0.65, 3.0))
			_glow(at, COLORS.service, 2.2, lvl)
			_omni(room, at, 4.2, 6.5, COLORS.service, lvl, true)
		"bulb":
			var yaw: float = e[3]
			var q := free_spot(room, e[1], e[2], yaw, 0.2)
			if q == Vector2.INF:
				q = Vector2(e[1], e[2])
			place(room, "industrial_wall_sconce", q.x, q.y, yaw, {"z": 1.85, "solid": false}, lvl)
			var dir := Vector3(0, 0, 1).rotated(Vector3.UP, table_yaw(yaw))
			var at := m.P(room, q.x, q.y, 1.95) + dir * 0.18
			_glow(at, COLORS.bulb, 1.8, lvl)
			_omni(room, at + dir * 0.2, 2.8, 5.5, COLORS.bulb, lvl)
		"bulb_dead":      # the fitting is there, the bulb in it has gone
			var yaw: float = e[3]
			var q := free_spot(room, e[1], e[2], yaw, 0.2)
			if q == Vector2.INF:
				q = Vector2(e[1], e[2])
			place(room, "industrial_wall_sconce", q.x, q.y, yaw, {"z": 1.85, "solid": false}, lvl)
		"glow":
			_omni(room, m.P(room, e[1], e[2], e[3]), e[4] * 2.6, e[5] * 1.2, COLORS[e[6]], lvl, true, 0.1 if e[6] == "fire" else 0.0)

## A save room is lit into its corners. Everywhere else the dark between the fittings is left to the (per-room) ambient.
func _fill(room: String, lvl: Node3D) -> void:
	if mood(room) != "refuge":
		return
	var r = m._room(room)
	var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
	var c := Vector3((r.x[0] + r.x[1]) * 0.5, m._floor_z(r) + h * 0.7, -(r.y[0] + r.y[1]) * 0.5)
	var size: float = maxf(r.x[1] - r.x[0], r.y[1] - r.y[0])
	var f := _omni(room, c, 0.45, size * 0.85 + 2.0, Color(0.78, 0.7, 0.6), lvl)
	f.omni_attenuation = 0.5

## Cold light falling in from the rain, one patch per window in rooms that have them. No shadows: this is the room's mood, not an event.
func window_lights(windows: Array) -> void:
	var count := {}
	for w in windows:
		var room: String = w.room
		count[room] = count.get(room, 0) + 1
		if count[room] > 2:
			continue
		var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(m._room(room)) + 0.3), m)
		var s := SpotLight3D.new()
		s.light_color = ManorArt.SIDE_LIGHT
		s.light_energy = 1.8
		s.light_cull_mask = light_mask(room)
		s.spot_range = 5.5
		s.spot_angle = 48.0
		s.spot_attenuation = 1.2
		s.spot_angle_attenuation = 1.6
		s.light_specular = 0.08
		s.shadow_enabled = false
		s.distance_fade_enabled = true; s.distance_fade_begin = 18.0; s.distance_fade_length = 4.0
		var at: Vector3 = w.pos
		at.y = w.top - 0.1
		lvl.add_child(s)
		s.global_position = at + (w.into as Vector3) * 0.05
		s.look_at(at + (w.into as Vector3) * 2.2 + Vector3(0, -2.4, 0), Vector3.UP)
		_shaft(room, w, lvl)

## The rain-light made visible: a soft additive beam from the window down into the room, with dust turning in it.
## Same shader as the art slice's cones (bright at the source end, UV.y = 1), so lightning lights it too.
func _shaft(room: String, w: Dictionary, lvl: Node3D) -> void:
	var into: Vector3 = w.into
	var dir := (into * 2.2 + Vector3(0, -2.4, 0)).normalized()
	var length := 3.4
	var src: Vector3 = (w.pos as Vector3) + Vector3(0, float(w.h) * 0.2, 0) + into * 0.08
	var cyl := CylinderMesh.new()
	cyl.bottom_radius = float(w.w) * 0.42
	cyl.top_radius = float(w.w) * 0.8
	cyl.height = length
	cyl.radial_segments = 12; cyl.rings = 1; cyl.cap_top = false; cyl.cap_bottom = false
	var mat := ShaderMaterial.new()
	mat.shader = MatLib.SH.light_cone
	mat.set_shader_parameter("color", ManorArt.SIDE_LIGHT)
	mat.set_shader_parameter("strength", 0.08)
	mat.set_shader_parameter("flash_gain", 0.5)
	var mi := MeshInstance3D.new()
	mi.mesh = cyl
	mi.material_override = mat
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.visibility_range_end = 18.0
	# +Y away from the window, so the narrow, bright end (bottom, UV.y = 1) sits at the glass
	var y := -dir
	var x := y.cross(Vector3.UP if absf(y.dot(Vector3.UP)) < 0.95 else Vector3.RIGHT).normalized()
	mi.transform = Transform3D(Basis(x, y, x.cross(y)), src + dir * length * 0.5)
	set_room_layer(mi, room)
	lvl.add_child(mi)
	var dust := GPUParticles3D.new()
	dust.amount = 14
	dust.lifetime = 9.0
	dust.preprocess = 9.0
	dust.local_coords = true
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	pm.emission_box_extents = Vector3(float(w.w) * 0.35, length * 0.4, float(w.w) * 0.35)
	pm.gravity = Vector3(0, -0.006, 0)
	pm.direction = Vector3(0, 1, 0); pm.spread = 180.0
	pm.initial_velocity_min = 0.005; pm.initial_velocity_max = 0.03
	pm.scale_min = 0.5; pm.scale_max = 1.2
	var fade := Gradient.new()
	fade.set_color(0, Color(1, 1, 1, 0)); fade.set_color(1, Color(1, 1, 1, 0))
	fade.add_point(0.2, Color(1, 1, 1, 1)); fade.add_point(0.8, Color(1, 1, 1, 1))
	var ramp := GradientTexture1D.new(); ramp.gradient = fade
	pm.color_ramp = ramp
	dust.process_material = pm
	var q := QuadMesh.new(); q.size = Vector2(0.008, 0.008)
	var dm := StandardMaterial3D.new()
	dm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	dm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	dm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	dm.vertex_color_use_as_albedo = true
	dm.albedo_color = Color(0.22, 0.25, 0.32)
	var mote := GradientTexture2D.new()      # round and soft, not a square fleck
	mote.fill = GradientTexture2D.FILL_RADIAL; mote.fill_from = Vector2(0.5, 0.5); mote.fill_to = Vector2(1.0, 0.5)
	mote.gradient = Gradient.new(); mote.gradient.set_color(0, Color.WHITE); mote.gradient.set_color(1, Color(1, 1, 1, 0))
	mote.width = 16; mote.height = 16
	dm.albedo_texture = mote
	q.material = dm
	dust.draw_pass_1 = q
	dust.visibility_aabb = AABB(-Vector3.ONE * length * 0.6, Vector3.ONE * length * 1.2)
	dust.visibility_range_end = 6.0
	dust.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	dust.transform = mi.transform
	set_room_layer(dust, room)
	lvl.add_child(dust)

# ---------------------------------------------------------------- decals
# Floors, authored: [kind, x, y, size, yaw]. What came in from the rain, what ran down, what was dragged.
const FLOOR_DECALS := {
	"G02": [["water", 1.8, 0.6, 2.2, 0], ["mud", 1.5, 0.45, 1.0, 40], ["mud", 2.2, 0.9, 0.8, 120], ["boot", 1.55, 1.05, 0.34, 8], ["boot", 2.0, 1.45, 0.34, -6], ["boot", 1.6, 1.95, 0.34, 4], ["boot", 2.0, 2.4, 0.32, -8], ["boot", 1.65, 2.85, 0.3, 5], ["mud", 1.8, 3.4, 0.5, 200]],
	"G03": [["boot", 3.1, 1.3, 0.3, 80], ["boot", 3.6, 1.7, 0.28, 95], ["soot", 18.0, 2.4, 1.1, 0]],
	"G04": [["soot", 4.0, 5.5, 1.5, 30]],
	"G10": [["water", 2.6, 4.8, 1.6, 0], ["soot", 2.2, 5.2, 1.2, 80], ["mud", 6.0, 1.0, 1.0, 10]],
	"G11": [["water", 1.6, 1.4, 1.9, 40], ["water", 2.8, 2.6, 1.2, 150]],
	"G12": [["mud", 4.0, 1.0, 1.0, 30], ["boot", 9.0, 1.3, 0.3, 90], ["boot", 9.5, 0.9, 0.3, 85]],
	"G15": [["mud", 2.0, 1.4, 1.5, 30], ["water", 2.3, 2.3, 1.5, 100]],
	"G20": [["water", 1.5, 3.0, 1.6, 20], ["water", 2.4, 6.5, 1.8, 120], ["mud", 0.8, 1.6, 1.0, 40]],
	"G21": [["water", 5.0, 3.0, 2.2, 70], ["water", 9.0, 4.0, 1.6, 160], ["mud", 1.8, 1.6, 1.2, 60]],
	"B01": [["water", 3.0, 1.5, 1.5, 20]],
	"B02": [["water", 3.5, 2.0, 2.0, 0], ["soot", 1.0, 3.0, 1.1, 20]],
	"B03": [["soot", 1.8, 2.6, 2.8, 0], ["soot", 2.6, 1.5, 1.4, 90]],
	"B04": [["soot", 4.0, 3.0, 2.8, 0], ["water", 6.5, 1.5, 1.6, 40]],
	"B07": [["water", 4.5, 1.5, 2.4, 0], ["water", 7.0, 1.6, 1.8, 90]],
	"U07": [["water", 2.0, 1.1, 1.3, 0]],
	"A02": [["soot", 4.0, 3.0, 1.8, 10]],
}
const DAMP_STYLES := ["plaster_bad", "brick", "mossy", "paper_worn", "darkplanks"]

func _decal_tex(kind: String) -> Texture2D:
	return load("res://assets/decals/%s.png" % kind)

func _decal(kind: String, at: Vector3, up: Vector3, size: Vector2, spin: float, lvl: Node3D) -> void:
	var dc := Decal.new()
	dc.texture_albedo = _decal_tex(kind)
	dc.size = Vector3(size.x, 0.4, size.y)
	dc.cull_mask = ((1 << 20) - 1) & ~(ViewModel.LAYER | Player.BODY_LAYER)
	dc.upper_fade = 0.05; dc.lower_fade = 0.05
	dc.distance_fade_enabled = true; dc.distance_fade_begin = 13.0; dc.distance_fade_length = 4.0
	dc.albedo_mix = 1.0
	dc.normal_fade = 0.25
	var right := up.cross(Vector3.FORWARD if absf(up.dot(Vector3.FORWARD)) < 0.9 else Vector3.RIGHT).normalized()
	var basis := Basis(right, up, right.cross(up)).rotated(up, spin)
	dc.transform = Transform3D(basis, at)
	lvl.add_child(dc)

func decals() -> void:
	for room in FLOOR_DECALS:
		var lvl: Node3D = m.levels.get(m._level_of(m._floor_z(m._room(room)) + 0.3), m)
		for e in FLOOR_DECALS[room]:
			_decal(e[0], m.P(room, e[1], e[2], 0.02), Vector3.UP, Vector2(e[3], e[3] * (2.0 if e[0] == "boot" else 1.0)) * (0.5 if e[0] == "boot" else 1.0), deg_to_rad(e[4]), lvl)
	# paper torn back and cracks in the plaster, every room a little: top of the wall where damp gets in, corners where the house moved
	for w in m.data.layout.walls:
		for owner in [w.room, w.neighbour]:
			if owner == null:
				continue
			var r = m._room(owner)
			if r.kind == "outdoor" or r.level == "B" or r.level == "N" or r.level == "A":
				continue
			var length: float = float(w.s[1]) - float(w.s[0])
			var seed_v := absi(hash(String(owner) + str(w.at) + str(w.s[0])))
			if length < 1.6 or seed_v % 3 == 0:
				continue
			var top: float = m.art.ceiling_top(r)
			var is_y: bool = w.axis == "y"
			var center: float = (r.y[0] + r.y[1]) * 0.5 if is_y else (r.x[0] + r.x[1]) * 0.5
			var sgn := 1.0 if center > float(w.at) else -1.0
			var plane: float = float(w.at) + sgn * float(w.t) * 0.5
			var up := Vector3(0, 0, -sgn) if is_y else Vector3(sgn, 0, 0)
			var lvl2: Node3D = m.levels.get(m._level_of(m._floor_z(r) + 0.3), m)
			var s: float = float(w.s[0]) + length * (0.15 + 0.7 * float(seed_v % 97) / 97.0)
			var z: float = top - 0.7 - float(seed_v % 7) * 0.12
			var clear := true
			for o in w.openings:
				if s > float(o.s[0]) - 0.8 and s < float(o.s[1]) + 0.8:
					clear = false
			if not clear or r.id == "G22":
				continue
			var at: Vector3 = Wrenfield.E.call(s, plane, z) if is_y else Wrenfield.E.call(plane, s, z)
			var kind_d: String = "peel" if seed_v % 2 == 0 else "crack"
			var sz: float = 0.35 + float(seed_v % 5) * 0.12 if kind_d == "peel" else 1.3
			var over_glass := false
			for wn in m.art.windows:
				if wn.room == owner and ((wn.pos as Vector3) - at).length() < float(wn.w) * 0.5 + float(wn.h) * 0.5 + 0.8:
					over_glass = true
			if over_glass:
				continue
			_decal(kind_d, at, up, Vector2(sz, sz), float(seed_v % 628) * 0.01 if kind_d == "peel" else 0.0, lvl2)
	# a stain on the ceiling here and there
	for r in m.data.ROOMS:
		if r.kind == "outdoor" or absi(hash(String(r.id) + "c")) % 2 == 0:
			continue
		var cx: float = lerpf(r.x[0], r.x[1], 0.3 + 0.4 * float(absi(hash(r.id)) % 10) / 10.0); var cy: float = lerpf(r.y[0], r.y[1], 0.3 + 0.4 * float(absi(hash(r.id + "y")) % 10) / 10.0)
		_decal("damp", Wrenfield.E.call(cx, cy, m.art.ceiling_top(r) - 0.01), Vector3.DOWN, Vector2(1.8, 1.8), 0.0, m.levels.get(m._level_of(m._floor_z(r) + 0.3), m))
	# damp climbing the walls of the rooms nobody kept up: on a long wall, away from the doors, placed from the room's name so it never moves
	for w in m.data.layout.walls:
		if w.room == null or w.get("exterior", false) == false:
			continue
		var r = m._room(w.room)
		if r.kind == "outdoor":
			continue
		var st: Array = m.art.style_of(r)
		if not (st[1] in DAMP_STYLES):
			continue
		var length: float = float(w.s[1]) - float(w.s[0])
		if length < 2.5:
			continue
		var h: float = r.get("h", m.data.LEVELS[r.level].get("h", 3.0))
		var seed_v := absi(hash(String(w.room) + str(w.at)))
		var s: float = float(w.s[0]) + length * (0.2 + 0.6 * float(seed_v % 100) / 100.0)
		var near_door := false
		for o in w.openings:
			if s > float(o.s[0]) - 1.2 and s < float(o.s[1]) + 1.2:
				near_door = true
		if near_door:
			continue
		var is_y: bool = w.axis == "y"
		var center: float = (r.y[0] + r.y[1]) * 0.5 if is_y else (r.x[0] + r.x[1]) * 0.5
		var sgn := 1.0 if center > float(w.at) else -1.0
		var plane: float = float(w.at) + sgn * (float(w.t) * 0.5)
		var z: float = m._floor_z(r) + h - 0.9
		var at: Vector3 = Wrenfield.E.call(s, plane, z) if is_y else Wrenfield.E.call(plane, s, z)
		var up := Vector3(0, 0, -sgn) if is_y else Vector3(sgn, 0, 0)
		_decal("damp", at, up, Vector2(2.2, 2.8), 0.0, m.levels.get(m._level_of(m._floor_z(r) + 0.3), m))

# ---------------------------------------------------------------- runtime
## Real shadows for the brightest lights of the room you are in, up to the quality budget. Everything else stays cheap.
## The room's mood also sets how far the dark comes in: ambient and fog ease towards it in tick().
func _on_room(room: String) -> void:
	for o in _shadowed:
		if is_instance_valid(o):
			o.shadow_enabled = false
	_shadowed.clear()
	var budget: int = [0, 1, 2, 3][int(Settings.get_v("quality"))]
	var pool: Array = key_lights.get(room, []).duplicate()
	pool.sort_custom(func(a, b): return a.light_energy > b.light_energy)
	for i in mini(budget, pool.size()):
		pool[i].shadow_enabled = true
		_shadowed.append(pool[i])
	if room != "":
		var md: Array = MOODS[mood(room)]
		ambient_target = md[2]
		fog_target = md[3]

var ambient_target := 0.1
var fog_target := 0.03
var _ambient := -1.0
var _sway: Array = []

## Jump straight to the room's level of dark (screenshots, loading a save) instead of easing in.
func settle() -> void:
	_ambient = ambient_target
	m.env.fog_density = fog_target

## Hang a fitting from a pivot at the ceiling so it can swing, light and all.
func _hang_swinging(room: String, n: Node3D, light: OmniLight3D, top: Vector3, lvl: Node3D) -> void:
	var pivot := Node3D.new()
	pivot.position = top
	lvl.add_child(pivot)
	for c in [n, light]:
		var at: Vector3 = c.position
		c.get_parent().remove_child(c)
		c.position = at - top
		pivot.add_child(c)
	_sway.append({"pivot": pivot, "room": room, "seed": randf() * 10.0})

func tick(delta: float) -> void:
	_t += delta
	# the dark settles in over a second or two rather than snapping when a door is crossed
	var k := 1.0 - exp(-delta * 1.5)
	_ambient = ambient_target if _ambient < 0.0 else lerpf(_ambient, ambient_target, k)
	m.env.ambient_light_energy = _ambient + m.flash
	m.env.fog_density = lerpf(m.env.fog_density, fog_target, k)
	for sw in _sway:
		var p: Node3D = sw.pivot
		p.rotation.x = sin(_t * 0.83 + sw.seed) * 0.03
		p.rotation.z = sin(_t * 0.61 + sw.seed * 1.7) * 0.022
	for f in _flicker:
		if f.room != m.current_room:
			continue
		var n: float = sin(_t * f.speed + f.seed) * 0.5 + sin(_t * f.speed * 2.3 + f.seed) * 0.3 + sin(_t * f.speed * 0.37) * 0.2
		var e: float = f.base * (1.0 + n * f.amount)
		if f.fail:      # a bad contact: it holds for a while, then stutters out
			var cut: float = sin(_t * 0.73 + f.seed) + sin(_t * 1.91 + f.seed * 2.0) * 0.6
			if cut > 1.2:
				e *= 0.03 if sin(_t * 31.0 + f.seed) > -0.2 else 0.6
		f.light.light_energy = e

# ---------------------------------------------------------------- tidy: the last word on every room's layout
# After everything is placed: fixtures and story pieces stay where they are; the tables' furniture goes next, then what
# auto_dress added. A piece that overlaps one already kept, pokes through a wall, stands in a door's swing, or hangs across
# a door or window slides along its wall to the nearest clear spot; if there is none it is taken out. Decoration is the
# one thing a room can do without.
const FIXTURES := ["sconce", "industrial_wall_sconce", "caged_hanging_light", "lantern_chandelier_01", "Chandelier_01", "Chandelier_03",
	"antler_chandelier", "candle_cage"]
var removed: Array = []          # [room, model, why], for the layout report

func tidy(story: Array) -> void:
	var order := {"fixture": 0, "story": 1, "hand": 2, "auto": 3}
	var entries := placed.filter(func(e): return e.get("node") != null and is_instance_valid(e.node))
	entries.sort_custom(func(a, b): return order.get(a.get("src", "story"), 1) < order.get(b.get("src", "story"), 1))
	var kept: Array = []
	for n in story:      # the story's own furniture (desks, tables, the fireplace) is where the script needs it
		var out: Array = [null]
		_bounds(n, (n.get_parent() as Node3D).global_transform, out)
		if out[0] == null:
			continue
		var a: AABB = out[0]
		var room: String = m.room_at(a.get_center() - Vector3(0, a.size.y * 0.5 - 0.05, 0))
		if room != "":
			kept.append({"e": {"model": String(n.name)}, "c": Vector2(a.get_center().x, a.get_center().z), "yaw": 0.0, "hx": a.size.x * 0.5, "hz": a.size.z * 0.5,
				"y0": a.position.y, "y1": a.end.y, "lift": 0.0, "hung": false, "lifted": false, "room": room})
	for e in entries:
		var info := _shape(e)
		if info.is_empty():
			continue
		if e.get("src", "story") in ["fixture", "story"] or e.model in FIXTURES or info.lifted:
			kept.append(info)
			continue
		var why := _conflict(info, kept)
		if why == "through a wall":      # backed a few centimetres into the plaster: bring it out to the wall face
			var d := _inside(info)
			if d != Vector2.ZERO:
				_apply_move(e, d)
				info = _shape(e)
				why = _conflict(info, kept)
		if why == "":
			kept.append(info)
			continue
		var moved := false
		for k in range(1, 17):
			var off := 0.15 * ceili(k * 0.5) * (1.0 if k % 2 == 1 else -1.0)
			var trial := _shifted(info, off)
			if _conflict(trial, kept) == "":
				_apply_shift(e, info, off)
				kept.append(trial)
				moved = true
				break
		if not moved:
			removed.append([e.room, e.model, why])
			_remove(e)

## Footprint of a placed piece: centre and axes on the floor plane (engine x/z), half sizes, how high it sits.
func _shape(e: Dictionary) -> Dictionary:
	var n: Node3D = e.node
	var sz: Vector3 = e.size
	if sz.x * sz.z < 0.0004:
		return {}
	var r = m._room(e.room)
	var lift: float = n.position.y - m._floor_z(r)
	var yaw: float = n.rotation.y
	var hung: bool = lift > 0.9 and _near_wall(e.room, Vector2(n.position.x, n.position.z), yaw, sz)
	return {"e": e, "c": Vector2(n.position.x, n.position.z), "yaw": yaw, "hx": sz.x * 0.5, "hz": sz.z * 0.5, "y0": n.position.y, "y1": n.position.y + sz.y,
		"lift": lift, "hung": hung, "lifted": lift > 0.05 and not hung and sz.y < 0.7, "room": e.room}

func _near_wall(room: String, c: Vector2, yaw: float, sz: Vector3) -> bool:
	var rect := _room_rect(room)
	var back := c - Vector2(sin(yaw), cos(yaw)) * (sz.z * 0.5 + 0.12)
	return not rect.has_point(back) or minf(minf(c.x - rect.position.x, rect.end.x - c.x), minf(c.y - rect.position.y, rect.end.y - c.y)) < sz.z * 0.5 + 0.15

func _room_rect(room: String) -> Rect2:
	var r = m._room(room)
	return Rect2(Vector2(r.x[0], -r.y[1]), Vector2(r.x[1] - r.x[0], r.y[1] - r.y[0]))

func _axes(i: Dictionary) -> Array:
	return [Vector2(cos(i.yaw), -sin(i.yaw)), Vector2(sin(i.yaw), cos(i.yaw))]

func _corners2(i: Dictionary) -> Array:
	var ax: Array = _axes(i)
	var out := []
	for sx in [-1.0, 1.0]:
		for sz in [-1.0, 1.0]:
			out.append(i.c + ax[0] * i.hx * sx + ax[1] * i.hz * sz)
	return out

func _pen(a: Dictionary, b: Dictionary) -> float:
	var pen := INF
	for o in [a, b]:
		for ax in _axes(o):
			var pa := _proj(a, ax); var pb := _proj(b, ax)
			pen = minf(pen, minf(pa[1], pb[1]) - maxf(pa[0], pb[0]))
	return pen

func _proj(i: Dictionary, ax: Vector2) -> Array:
	var lo := INF; var hi := -INF
	for p in _corners2(i):
		var d: float = p.dot(ax)
		lo = minf(lo, d); hi = maxf(hi, d)
	return [lo, hi]

func _conflict(i: Dictionary, kept: Array) -> String:
	var rect := _room_rect(i.room).grow(0.04)
	for p in _corners2(i):
		if not rect.has_point(p):
			return "through a wall"
	for k in kept:
		if k.room != i.room or k.y1 <= i.y0 + 0.02 or i.y1 <= k.y0 + 0.02 or k.lifted:
			continue
		if _pen(i, k) > (0.02 if i.hung else 0.04):
			return "overlapping " + str(k.e.model)
	var r = m._room(i.room)
	for d in m.data.DOORS:
		if d.a != i.room and d.b != i.room:
			continue
		var on_x: bool = d.wall == "x"
		var at: float = float(d.at)
		var lo: float = float(d.span[0]); var hi: float = float(d.span[1])
		var inward := 1.0 if ((r.x[0] + r.x[1]) * 0.5 if on_x else (r.y[0] + r.y[1]) * 0.5) > at else -1.0
		# spec rectangle of the leaf's swing on this side (and, for a hung piece, the opening and its architrave)
		var leaf: float = (hi - lo) * (0.5 if d.kind == "double" else 1.0)      # a pair of doors swings two half-width leaves
		var reach: float = leaf + 0.15 if not i.hung else 0.3
		var top: float = m._floor_z(r) + (2.6 if d.kind == "double" else 2.35)
		if i.hung and i.y0 > top + 0.3:      # an overdoor picture clears the architrave's head
			continue
		var a0: float = lo - (0.18 if i.hung else 0.1); var a1: float = hi + (0.18 if i.hung else 0.1)
		var b0: float = minf(at, at + inward * reach); var b1: float = maxf(at, at + inward * reach)
		var zone := Rect2(Vector2(b0, -a1), Vector2(b1 - b0, a1 - a0)) if on_x else Rect2(Vector2(a0, -b1), Vector2(a1 - a0, b1 - b0))
		if _rect_hits(i, zone):
			return "in front of door " + str(d.id)
	if i.hung:
		for w in m.art.windows:
			if w.room != i.room or i.y0 > float(w.top) or i.y1 < float(w.top) - float(w.h):
				continue
			var wp: Vector3 = w.pos
			var into: Vector3 = w.into
			var along := Vector2(-into.z, into.x)
			var half: float = float(w.w) * 0.5 + 0.15
			var c := Vector2(wp.x, wp.z) + Vector2(into.x, into.z) * 0.2
			var zone := Rect2(c - Vector2(absf(along.x) * half + 0.25, absf(along.y) * half + 0.25), Vector2(absf(along.x) * half + 0.25, absf(along.y) * half + 0.25) * 2.0)
			if _rect_hits(i, zone):
				return "across a window"
	return ""

func _rect_hits(i: Dictionary, zone: Rect2) -> bool:
	var box := {"c": zone.get_center(), "yaw": 0.0, "hx": zone.size.x * 0.5, "hz": zone.size.y * 0.5}
	return _pen(i, box) > 0.02

## Slid along its own width: along the wall it stands or hangs against.
func _shifted(i: Dictionary, off: float) -> Dictionary:
	var t := i.duplicate()
	t.c = i.c + _axes(i)[0] * off
	return t

## The smallest move that brings every corner of the footprint back inside the room.
func _inside(i: Dictionary) -> Vector2:
	var rect := _room_rect(i.room)
	var d := Vector2.ZERO
	for p in _corners2(i):
		d.x = maxf(d.x, rect.position.x - p.x) if p.x < rect.position.x else (minf(d.x, rect.end.x - p.x) if p.x > rect.end.x else d.x)
		d.y = maxf(d.y, rect.position.y - p.y) if p.y < rect.position.y else (minf(d.y, rect.end.y - p.y) if p.y > rect.end.y else d.y)
	return d * 1.05 if d.length() < 0.6 else Vector2.ZERO

func _apply_shift(e: Dictionary, i: Dictionary, off: float) -> void:
	_apply_move(e, _axes(i)[0] * off)

func _apply_move(e: Dictionary, d: Vector2) -> void:
	var n: Node3D = e.node
	n.position += Vector3(d.x, 0, d.y)
	e.pos = n.position
	if e.has("cs") and is_instance_valid(e.cs):
		(e.cs as CollisionShape3D).position += Vector3(d.x, 0, d.y)
	_carry(e, Vector3(d.x, 0, d.y))

## What stood on a piece goes with it.
func _carry(e: Dictionary, d: Vector3) -> void:
	var under := {"c": Vector2((e.pos as Vector3).x - d.x, (e.pos as Vector3).z - d.z), "yaw": (e.node as Node3D).rotation.y, "hx": (e.size as Vector3).x * 0.5, "hz": (e.size as Vector3).z * 0.5}
	var top: float = (e.pos as Vector3).y + (e.size as Vector3).y
	for o in placed:
		if o == e or o.get("node") == null or not is_instance_valid(o.node) or o.room != e.room:
			continue
		var on: Node3D = o.node
		if absf(on.position.y - top) < 0.25 and (o.size as Vector3).y < 0.7 and _covers2(under, Vector2(on.position.x, on.position.z)):
			on.position += d
			o.pos = on.position

func _covers2(i: Dictionary, p: Vector2) -> bool:
	var d: Vector2 = p - (i.c as Vector2)
	var ax: Array = _axes(i)
	return absf(d.dot(ax[0])) <= i.hx and absf(d.dot(ax[1])) <= i.hz

func _remove(e: Dictionary) -> void:
	var gone := {"c": Vector2((e.pos as Vector3).x, (e.pos as Vector3).z), "yaw": (e.node as Node3D).rotation.y, "hx": (e.size as Vector3).x * 0.5, "hz": (e.size as Vector3).z * 0.5}
	var top: float = (e.pos as Vector3).y + (e.size as Vector3).y
	for o in placed.duplicate():
		if o != e and o.get("node") != null and is_instance_valid(o.node) and o.room == e.room and absf((o.node as Node3D).position.y - top) < 0.25 and (o.size as Vector3).y < 0.7 and _covers2(gone, Vector2(o.node.position.x, o.node.position.z)):
			o.node.queue_free()
			placed.erase(o)
	if e.has("cs") and is_instance_valid(e.cs):
		e.cs.queue_free()
	e.node.queue_free()
	placed.erase(e)
