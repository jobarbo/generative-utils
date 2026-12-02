precision mediump float;

// Holes — a driven value (sound / knob / pressure) above a threshold eats holes
// in the image along a field. Below the threshold: untouched.
//   noiseMode 0  perlin: a drifting, domain-warped fbm field (blobs)
//   noiseMode 1  random: white noise per cell (grain), reshuffled `flicker`
//                times per time unit, gathered into `hotspots` regions —
//                change `hotspotSeed` for new regions.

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
uniform float uNoiseMode;  // 0 perlin, 1 random
// random mode
uniform float uRandomCell;      // grain cell, px @ short-edge 1000 (1 = per pixel on a 1000 px canvas)
uniform float uFlicker;         // reshuffles per time unit (0 = frozen grain)
uniform float uHotspots;        // number of regions 0–8 (0 = holes anywhere)
uniform float uHotspotSeed;     // which regions (integer: each value = a new layout)
uniform float uHotspotSize;     // region radius, short-edge units
uniform float uHotspotStrength; // 0 = regions ignored, 1 = holes only inside them
uniform float uHotspotDrift;    // how far the regions wander over time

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

/** 1 inside a region's core, fading to 0 at its radius. `q` in short-edge units. */
float hotspotWeight(vec2 q, vec2 extent) {
	if (uHotspots < 0.5) return 1.0;
	float seed = floor(uHotspotSeed) * 13.17 + uSeed;
	float w = 0.0;
	for (int i = 0; i < 8; i++) {
		float fi = float(i);
		if (fi >= uHotspots) break;
		vec2 h = vec2(random(vec2(fi, 1.3), seed), random(vec2(fi, 7.9), seed));
		vec2 c = (0.1 + 0.8 * h) * extent;
		float ph = fi * 2.4 + h.x * 6.2832;
		c += uHotspotDrift * 0.25 * vec2(sin(uTime * 0.7 + ph), cos(uTime * 0.53 + ph * 1.3));
		float r = max(uHotspotSize, 0.001) * (0.6 + 0.8 * random(vec2(fi, 3.3), seed));
		w = max(w, 1.0 - smoothstep(0.0, r, length(q - c)));
	}
	return w;
}

void main() {
	vec2 uv = vTexCoord;
	vec4 tex = texture2D(uTexture, uv);

	// short-edge = 1 so the holes stay round whatever the ratio
	float shortEdge = max(min(uResolution.x, uResolution.y), 1.0);
	vec2 q = uv * uResolution / shortEdge;

	float t = clamp(uThreshold, 0.0, 0.999);
	float open = clamp((uDrive - t) / (1.0 - t), 0.0, 1.0) * clamp(uAmount, 0.0, 1.0);
	float soft = max(uSoftness, 0.0005);

	float n;
	if (uNoiseMode < 0.5) {
		vec2 p = q * max(uNoiseScale, 0.01);
		// domain-warped drift: the field moves and morphs instead of just sliding
		vec2 drift = vec2(uTime * 0.31, -uTime * 0.23);
		vec2 warp = vec2(fbm(p + drift, uSeed + 3.1), fbm(p - drift, uSeed + 7.7)) - 0.5;
		n = fbm(p + warp * 1.5 + drift * 0.5, uSeed);
		// fbm piles up around 0.5: spread it so "open" sweeps the whole range
		n = clamp((n - 0.5) * 1.8 + 0.5, 0.0, 1.0);
	} else {
		// uniform white noise per cell: a share `open` of the cells are holes
		vec2 cell = floor(q * 1000.0 / max(uRandomCell, 1.0));
		float frame = mod(floor(uTime * max(uFlicker, 0.0)), 997.0);
		n = random(cell, uSeed + frame * 1.618);
		// outside the regions, push cells toward "never a hole"; the fade at a
		// region's edge thins them out, so the holes spread outward as `open` grows
		float k = clamp(uHotspotStrength, 0.0, 1.0) * (1.0 - hotspotWeight(q, uResolution / shortEdge));
		n = mix(n, 1.0 + 2.0 * soft, k);
	}

	float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
	n = mix(n, luma, clamp(uLumaBias, 0.0, 1.0));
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
