// UI surfaces with a material instead of a frame: 0 dark leather, 1 archival paper, 2 dark oak, 3 drawing paper (map),
// 4 smoked glass over the game (pause). Procedural, so it scales to any size without seams or texture memory.
shader_type canvas_item;

uniform int kind = 0;
uniform vec4 tint : source_color = vec4(1.0);
uniform float edge_shade = 0.55;     // how much the borders darken: worn edges, a vignette, no drawn line
uniform float alpha = 1.0;

float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p *= 2.03; a *= 0.5; } return v; }

void fragment() {
	vec2 px = FRAGCOORD.xy;
	vec2 uv = UV;
	vec3 c;
	float e = smoothstep(0.0, 0.18, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
	if (kind == 0) {          // leather: pebbled grain, a few creases, darker where hands rubbed the edges
		float grain = fbm(px * 0.35) * 0.55 + n(px * 1.3) * 0.25;
		float crease = smoothstep(0.62, 0.66, fbm(px * 0.012 + 3.0)) * 0.25;
		c = vec3(0.105, 0.072, 0.056) * (0.78 + grain * 0.5) - crease * 0.03;
	} else if (kind == 1) {   // paper: warm stock, fibres, foxing spots and a tide-mark
		float fib = fbm(vec2(px.x * 0.6, px.y * 0.06)) * 0.06 + n(px * 0.9) * 0.04;
		float fox = smoothstep(0.78, 0.86, fbm(px * 0.02 + 7.0)) * 0.18;
		float tide = smoothstep(0.48, 0.5, fbm(px * 0.004)) * smoothstep(0.53, 0.5, fbm(px * 0.004)) * 0.2;
		c = vec3(0.86, 0.81, 0.69) * (0.92 + fib) - vec3(0.12, 0.16, 0.2) * fox - vec3(0.1, 0.12, 0.14) * tide;
	} else if (kind == 2) {   // dark oak: long grain along x
		float g = fbm(vec2(px.x * 0.004, px.y * 0.09)) ;
		c = vec3(0.13, 0.085, 0.055) * (0.75 + g * 0.6);
	} else if (kind == 3) {   // drawing paper: cooler, cleaner, faint grid of the draughtsman's sheet
		float fib = n(px * 0.8) * 0.03;
		vec2 gp = fract(px / 40.0);
		float grid = (step(gp.x, 0.025) + step(gp.y, 0.025)) * 0.035;
		c = vec3(0.8, 0.77, 0.68) * (0.95 + fib) - grid;
	} else {                  // smoked glass
		c = vec3(0.02, 0.018, 0.016) * (0.9 + n(px * 0.5) * 0.2);
	}
	c *= mix(1.0 - edge_shade, 1.0, e);
	COLOR = vec4(c * tint.rgb, tint.a * alpha);
}
