precision mediump float;

varying vec2 vTexCoord;

uniform sampler2D uTexture;
uniform float uTime;
uniform float uSeed; // Random seed for noise variation
uniform float uAmount; // Chromatic aberration intensity
uniform float uNoiseScale; // Noise field frequency (cells across the frame, default 6)
uniform float uNoiseSpeed; // Noise field drift per unit of time (default 0.2)
uniform float uHue;        // fringe hue override, degrees 0–360
uniform float uHueAmount;  // 0 = normal RGB split, 1 = fringes all in uHue

vec3 hueColor(float deg) {
	return clamp(abs(mod(deg / 60.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
}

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
	for (int i = 0; i < 6; i++) {
		value += amplitude * noise(st, seed);
		st *= 2.0;
		amplitude *= 0.5;
	}
	return value;
}

void main() {
	vec2 uv = vTexCoord;

	vec4 originalColor = texture2D(uTexture, uv);

	float aberrationAmount = (uAmount > 0.0) ? uAmount : 0.0;

	vec2 noiseCoord = uv * uNoiseScale + uTime * uNoiseSpeed;
	float noiseX = fbm(noiseCoord, uSeed + 234.567) * 2.0 - 1.0;
	float noiseY = fbm(noiseCoord + vec2(100.0, 100.0), uSeed + 567.890) * 2.0 - 1.0;

	// intensity field keeps its original ratio to the offset field (10 / 6, half speed)
	vec2 intensityCoord = uv * uNoiseScale * (10.0 / 6.0) + uTime * uNoiseSpeed * 0.5;
	float noiseIntensity = fbm(intensityCoord, uSeed + 890.234);
	float scaledAberration = aberrationAmount * (0.5 + noiseIntensity * 1.5);

	vec2 redOffset = uv + vec2(noiseX, noiseY) * scaledAberration;
	vec2 blueOffset = uv - vec2(noiseX, noiseY) * scaledAberration;
	vec2 greenOffset = uv + vec2(noiseY * 0.5, noiseX * 0.5) * scaledAberration;

	vec4 redChannel = texture2D(uTexture, redOffset);
	vec4 greenChannel = texture2D(uTexture, greenOffset);
	vec4 blueChannel = texture2D(uTexture, blueOffset);

	float redDiff = redChannel.r - originalColor.r;
	float greenDiff = greenChannel.g - originalColor.g;
	float blueDiff = blueChannel.b - originalColor.b;

	float saturationLevel = 1.0;
	redDiff *= saturationLevel;
	greenDiff *= saturationLevel;
	blueDiff *= saturationLevel;

	vec3 split = originalColor.rgb + vec3(redDiff, greenDiff, blueDiff);

	// hue override: wherever the channels separate, pull the pixel toward one
	// colour instead of the red / green / blue fringes (both sides of an edge)
	float fringe = clamp(max(max(abs(redDiff), abs(greenDiff)), abs(blueDiff)), 0.0, 1.0);
	vec3 locked = mix(originalColor.rgb, hueColor(uHue), fringe);

	gl_FragColor = vec4(mix(split, locked, clamp(uHueAmount, 0.0, 1.0)), 1.0);
}