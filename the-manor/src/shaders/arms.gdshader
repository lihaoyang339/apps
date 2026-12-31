// First-person arms (Microsoft Rocketbox textures): matte cloth and skin, always drawn in front of the walls.
shader_type spatial;
render_mode depth_draw_opaque, cull_back;

uniform sampler2D color_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D spec_tex : hint_default_white, filter_linear_mipmap;
uniform float z_clip = 0.3;

void vertex() {
	Z_CLIP_SCALE = z_clip;
}

void fragment() {
	float s = texture(spec_tex, UV).r;
	ALBEDO = texture(color_tex, UV).rgb;
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	ROUGHNESS = mix(0.92, 0.6, s);
	SPECULAR = 0.12 + s * 0.2;
}
