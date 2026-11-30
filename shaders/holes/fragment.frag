precision mediump float;

// Holes — a driven value (sound / knob / pressure) above a threshold eats holes
// in the image along a drifting noise field. Below the threshold: untouched.

varying vec2 vTexCoord;

uniform sampler2D uTexture;
uniform vec2 uResolution;
uniform float uTime;       // jump-free clock (_phase)
uniform float uSeed;
uniform float uDrive;      // the mapped value, 0–1
uniform float uThreshold;  // holes start opening when drive passes this
uniform float uAmount;     // how far the holes open at drive = 1
uniform float uSoftness;   // hole edge width
uniform float uNoiseScale; // noise frequency (short-edge units)
uniform float uOctave;     // fbm octaves 1–6
uniform float uLumaBias;   // 0 = pure noise, 1 = holes follow the image's dark areas
uniform float uHoleMode;   // 0 dark, 1 light, 2 holeColor, 3 inverted image
uniform vec3 uHoleColor;
uniform float uInvert;     // 1 = image shows only inside the holes
uniform float uMix;

float random(vec2 st, float seed) {
	return fract(sin(dot(st.xy + seed, vec2(12.9898, 78.233))) * 43758.5453123);
}

float noise(vec2 st, float seed) {
	vec2 i = floor(st);
	vec2 f = fract(st);
	float a = random(i, seed);
	float b = random(i + vec2(1.0, 0.0), seed);
	float c = random(i + vec2(0.0, 1.0), seed);
	float d = random(i + vec2(1.0, 1.0), seed);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

float fbm(vec2 st, float seed) {
	float value = 0.0;
	float amplitude = 0.5;
	float norm = 0.0;
	for (int i = 0; i < 6; i++) {
		if (float(i) >= uOctave) break;
		value += amplitude * noise(st, seed + float(i) * 17.0);
		norm += amplitude;
		st = st * 2.03 + vec2(1.7, 9.2);
		amplitude *= 0.5;
	}
	return value / max(norm, 0.0001);
}

void main() {
	vec2 uv = vTexCoord;
	vec4 tex = texture2D(uTexture, uv);

	// short-edge = 1 so the holes stay round whatever the ratio
	float shortEdge = max(min(uResolution.x, uResolution.y), 1.0);
	vec2 p = uv * uResolution / shortEdge * max(uNoiseScale, 0.01);

	// domain-warped drift: the field moves and morphs instead of just sliding
	vec2 drift = vec2(uTime * 0.31, -uTime * 0.23);
	vec2 warp = vec2(fbm(p + drift, uSeed + 3.1), fbm(p - drift, uSeed + 7.7)) - 0.5;
	float n = fbm(p + warp * 1.5 + drift * 0.5, uSeed);
	// fbm piles up around 0.5: spread it so "open" sweeps the whole range
	n = clamp((n - 0.5) * 1.8 + 0.5, 0.0, 1.0);

	float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
	n = mix(n, luma, clamp(uLumaBias, 0.0, 1.0));

	float t = clamp(uThreshold, 0.0, 0.999);
	float open = clamp((uDrive - t) / (1.0 - t), 0.0, 1.0) * clamp(uAmount, 0.0, 1.0);
	float soft = max(uSoftness, 0.0005);
	// open = 0 → no hole at all, even with a soft edge
	float hole = (open <= 0.0) ? 0.0 : 1.0 - smoothstep(open - soft, open + soft, n);
	if (uInvert > 0.5) hole = 1.0 - hole;

	vec3 fill;
	if (uHoleMode < 0.5) fill = vec3(0.0);
	else if (uHoleMode < 1.5) fill = vec3(1.0);
	else if (uHoleMode < 2.5) fill = uHoleColor;
	else fill = 1.0 - tex.rgb;

	gl_FragColor = vec4(mix(tex.rgb, fill, hole * clamp(uMix, 0.0, 1.0)), tex.a);
}
