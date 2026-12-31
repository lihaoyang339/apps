// Fullscreen film layer over the 3D view: vignette and fine animated grain. Multiplies only, reads no screen texture.
shader_type canvas_item;
render_mode blend_mul;

uniform float vignette = 0.46;
uniform float grain = 0.055;

void fragment() {
	vec2 p = (UV - 0.5) * vec2(1.0, 0.82);
	float v = 1.0 - vignette * smoothstep(0.32, 0.86, length(p) * 1.35);
	float n = fract(sin(dot(FRAGCOORD.xy + floor(TIME * 24.0) * 13.1, vec2(12.9898, 78.233))) * 43758.5453);
	COLOR = vec4(vec3(v * (1.0 - grain * n)), 1.0);
}
