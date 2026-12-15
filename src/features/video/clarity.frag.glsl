#version 300 es

precision highp float;
precision highp sampler2D;

uniform sampler2D frame;
uniform vec2 resolution;
uniform vec2 texel;          // 1.0 / resolution

uniform int filterId;        // 1 = unsharp mask, 2 = contrast adaptive sharpening
uniform bool qualityMode;    // CAS: use the full 3x3 neighbourhood
uniform float sharpness;     // 0..10
uniform float brightness;    // 1.0 = unchanged
uniform float contrast;
uniform float saturation;

out vec4 outColor;

const int FILTER_USM = 1;
const vec3 LUMA709 = vec3(0.2126, 0.7152, 0.0722);
// CAS sharpening peak for contrast 0.8
const float CAS_PEAK = 0.8 * -3.0 + 8.0;

vec3 px(vec2 uv, vec2 offset) {
    return texture(frame, uv + texel * offset).rgb;
}

// Neighbourhood:  a b c
//                 d e f
//                 g h i
vec3 sharpen(vec2 uv, vec3 e) {
    vec3 b = px(uv, vec2( 0,  1));
    vec3 d = px(uv, vec2(-1,  0));
    vec3 f = px(uv, vec2( 1,  0));
    vec3 h = px(uv, vec2( 0, -1));

    if (filterId == FILTER_USM) {
        vec3 a = px(uv, vec2(-1,  1));
        vec3 c = px(uv, vec2( 1,  1));
        vec3 g = px(uv, vec2(-1, -1));
        vec3 i = px(uv, vec2( 1, -1));
        // 3x3 Gaussian blur, then add back the detail it removed
        vec3 blur = ((a + c + g + i) + (b + d + f + h) * 2.0 + e * 4.0) / 16.0;
        return e + (e - blur) * sharpness / 3.0;
    }

    // AMD FidelityFX CAS
    vec3 minRgb = min(min(min(d, e), min(f, b)), h);
    vec3 maxRgb = max(max(max(d, e), max(f, b)), h);
    float headroom = 1.0;

    if (qualityMode) {
        vec3 a = px(uv, vec2(-1,  1));
        vec3 c = px(uv, vec2( 1,  1));
        vec3 g = px(uv, vec2(-1, -1));
        vec3 i = px(uv, vec2( 1, -1));
        minRgb += min(min(a, c), min(g, i));
        maxRgb += max(max(a, c), max(g, i));
        headroom = 2.0;
    }

    vec3 amp = clamp(min(minRgb, headroom - maxRgb) / max(maxRgb, 1e-4), 0.0, 1.0);
    amp = inversesqrt(amp);
    vec3 w = -1.0 / (amp * CAS_PEAK);
    vec3 sharpened = clamp(((b + d + f + h) * w + e) / (4.0 * w + 1.0), 0.0, 1.0);
    return mix(e, sharpened, sharpness / 2.0);
}

void main() {
    // The texture is uploaded without flipping, so flip Y here.
    vec2 uv = vec2(gl_FragCoord.x, resolution.y - gl_FragCoord.y) * texel;
    vec3 color = texture(frame, uv).rgb;

    if (sharpness > 0.0) {
        color = sharpen(uv, color);
    }

    color = mix(vec3(dot(color, LUMA709)), color, saturation);
    color = contrast * (color - 0.5) + 0.5;
    color = brightness * color;

    outColor = vec4(color, 1.0);
}
