import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GpuTimer } from './GpuTimer.js';

// Post-processing pipeline (own lightweight compositor so the scene depth
// buffer stays addressable for motion blur and AO):
//   scene (HDR half-float, MSAA, depth texture)
//   -> GTAO (optional)
//   -> camera motion blur (depth reprojection) + auto exposure
//   -> bloom (optional, highlights only)
//   -> tone mapping + sRGB
//   -> FXAA (optional, low presets)
//   -> FPV camera: lens distortion, chromatic aberration, vignette, digital/analog image profile
//      (analog = full composite-video chain: FM link noise, sync errors, OSD in the signal, display lines)
// The OSD is a separate DOM canvas, so it is never distorted.

// GTAOPass (r186) dereferences normalRenderTarget even when an external depth buffer is
// supplied; give it a stand-in so depth-only (normals reconstructed from depth) mode works.
class DepthOnlyGTAOPass extends GTAOPass {
  setGBuffer(depthTexture, normalTexture) {
    if (depthTexture && !this.normalRenderTarget) this.normalRenderTarget = { depthTexture, dispose() {}, setSize() {} };
    else if (depthTexture && this.normalRenderTarget && !this.normalRenderTarget.isRenderTarget) this.normalRenderTarget.depthTexture = depthTexture;
    super.setGBuffer(depthTexture, normalTexture);
  }
}

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

const MOTION_BLUR_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tExposure;
uniform mat4 uInvViewProj;
uniform mat4 uPrevViewProj;
uniform float uScale;
uniform float uMaxLen;
uniform vec2 uResolution;
uniform float uEnabled;
uniform float uManualExposure;
uniform float uShutterLink;  // 0: fixed shutter, 1: shutter follows auto exposure
varying vec2 vUv;

float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }

void main() {
  vec4 c = texture2D( tColor, vUv );
  vec3 col = c.rgb;
  float autoExp = texture2D( tExposure, vec2( 0.5 ) ).r;
  if ( uEnabled > 0.5 && c.a > 0.5 ) {
    float d = texture2D( tDepth, vUv ).x;
    vec4 ndc = vec4( vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0 );
    vec4 wp = uInvViewProj * ndc; wp /= wp.w;
    vec4 pp = uPrevViewProj * wp;
    vec2 prevUv = ( pp.xy / pp.w ) * 0.5 + 0.5;
    // A real camera exposes longer when the scene is dark (auto exposure opening up) and very
    // briefly in sunlight: blur is short outdoors and grows indoors. Gain 1 = daylight reference.
    float gainStops = clamp( log2( max( autoExp, 0.05 ) ) / 3.0, 0.0, 1.0 );
    float shutter = mix( 1.0, mix( 0.55, 1.35, gainStops ), uShutterLink );
    vec2 vel = ( vUv - prevUv ) * uScale * shutter;
    float len = length( vel );
    float maxLen = uMaxLen * shutter;
    if ( len > maxLen ) vel *= maxLen / len;
    if ( len * uResolution.x > 0.8 ) {
      float j = ign( gl_FragCoord.xy ) - 0.5;
      vec3 acc = col; float wsum = 1.0;
      for ( int i = 0; i < MB_SAMPLES; i ++ ) {
        float t = ( float( i ) + 0.5 + j ) / float( MB_SAMPLES ) - 0.5;
        vec2 uv = clamp( vUv + vel * t, vec2( 0.001 ), vec2( 0.999 ) );
        vec4 s = texture2D( tColor, uv );
        float w = s.a;               // drone pixels (alpha 0) never smear into the world
        acc += s.rgb * w; wsum += w;
      }
      col = acc / wsum;
    }
  }
  gl_FragColor = vec4( col * autoExp * uManualExposure, 1.0 );
}
`;

const LUM_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tPrevExposure;
varying vec2 vUv;
void main() {
  vec3 c = texture2D( tColor, vUv ).rgb;
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  // centre-weighted metering like a small action camera
  vec2 d = vUv - 0.5;
  float w = 1.0 - smoothstep( 0.15, 0.75, length( d * vec2( 1.0, 1.4 ) ) ) * 0.6;
  // highlight protection: share of the frame that would clip at the current exposure
  float prevExp = texture2D( tPrevExposure, vec2( 0.5 ) ).r;
  float clip = smoothstep( 2.0, 4.0, l * prevExp );
  gl_FragColor = vec4( log( max( l, 1e-4 ) ) * w, w, clip * w, 1.0 );
}
`;

const ADAPT_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tLum;
uniform sampler2D tPrev;
uniform float uDt;
uniform float uKey;
uniform vec2 uRange;
uniform float uSpeedUp;
uniform float uSpeedDown;
uniform float uReset;
varying vec2 vUv;
void main() {
  vec3 s = textureLod( tLum, vec2( 0.5 ), 20.0 ).rgb;
  float avgLog = s.x / max( s.y, 1e-4 );
  float clipped = s.z / max( s.y, 1e-4 );
  float prevE = texture2D( tPrev, vec2( 0.5 ) ).r;
  float target = uKey / exp( avgLog );
  // like a camera's highlight priority: when more than a few percent of the frame would clip,
  // expose for the highlights instead of the average (dark interiors with bright openings)
  // While clipping persists, keep stepping down from the current exposure; the balance point is
  // a few percent of clipped pixels (stable: the target never rises while protection is active).
  float protect = smoothstep( 0.04, 0.25, clipped );
  if ( protect > 0.001 ) target = min( target, prevE * ( 1.0 - 0.45 * protect ) );
  target = clamp( target, uRange.x, uRange.y );
  float prev = texture2D( tPrev, vec2( 0.5 ) ).r;
  float speed = target > prev ? uSpeedUp : uSpeedDown;  // opening up vs stopping down
  float e = uReset > 0.5 ? target : prev + ( target - prev ) * ( 1.0 - exp( -uDt * speed ) );
  gl_FragColor = vec4( e, 0.0, 0.0, 1.0 );
}
`;

const TONEMAP_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform float uContrast;
uniform float uSaturation;
uniform int uOperator;
varying vec2 vUv;
// colorspace_pars is always prepended by three.js; tonemapping_pars only when renderer tone mapping is on
#include <tonemapping_pars_fragment>
void main() {
  vec3 c = texture2D( tColor, vUv ).rgb;
  vec3 m;
  if ( uOperator == 0 ) m = AgXToneMapping( c );
  else if ( uOperator == 1 ) m = ACESFilmicToneMapping( c );
  else m = NeutralToneMapping( c );
  float l = dot( m, vec3( 0.2126, 0.7152, 0.0722 ) );
  m = mix( vec3( l ), m, uSaturation );
  m = clamp( ( m - 0.5 ) * uContrast + 0.5, 0.0, 1.0 );
  gl_FragColor = sRGBTransferOETF( vec4( m, 1.0 ) );
}
`;

const FXAA_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform vec2 uInvRes;
varying vec2 vUv;
float luma( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
void main() {
  vec3 rgbM = texture2D( tColor, vUv ).rgb;
  vec3 rgbNW = texture2D( tColor, vUv + vec2( -1.0, -1.0 ) * uInvRes ).rgb;
  vec3 rgbNE = texture2D( tColor, vUv + vec2( 1.0, -1.0 ) * uInvRes ).rgb;
  vec3 rgbSW = texture2D( tColor, vUv + vec2( -1.0, 1.0 ) * uInvRes ).rgb;
  vec3 rgbSE = texture2D( tColor, vUv + vec2( 1.0, 1.0 ) * uInvRes ).rgb;
  float lNW = luma( rgbNW ), lNE = luma( rgbNE ), lSW = luma( rgbSW ), lSE = luma( rgbSE ), lM = luma( rgbM );
  float lMin = min( lM, min( min( lNW, lNE ), min( lSW, lSE ) ) );
  float lMax = max( lM, max( max( lNW, lNE ), max( lSW, lSE ) ) );
  vec2 dir = vec2( -( ( lNW + lNE ) - ( lSW + lSE ) ), ( ( lNW + lSW ) - ( lNE + lSE ) ) );
  float red = max( ( lNW + lNE + lSW + lSE ) * 0.03125, 1.0 / 128.0 );
  float rcp = 1.0 / ( min( abs( dir.x ), abs( dir.y ) ) + red );
  dir = clamp( dir * rcp, -8.0, 8.0 ) * uInvRes;
  vec3 a = 0.5 * ( texture2D( tColor, vUv + dir * ( 1.0 / 3.0 - 0.5 ) ).rgb + texture2D( tColor, vUv + dir * ( 2.0 / 3.0 - 0.5 ) ).rgb );
  vec3 b = a * 0.5 + 0.25 * ( texture2D( tColor, vUv + dir * -0.5 ).rgb + texture2D( tColor, vUv + dir * 0.5 ).rgb );
  float lb = luma( b );
  gl_FragColor = vec4( ( lb < lMin || lb > lMax ) ? a : b, 1.0 );
}
`;

// ---------------------------------------------------------------------------------------------
// Output stage. The 3D image is rendered at an internal resolution (render scale).
//   SHARPEN (internal res): RCAS contrast-adaptive sharpening (algorithm from AMD FidelityFX
//            FSR 1, MIT). Running it before the upscale keeps it off the expensive output pixels.
//   OUTPUT  (native res, straight to the canvas): lens model + uv-domain FPV artefacts, sampling
//            the internal image with a Catmull-Rom bicubic filter (9 taps via bilinear fetches)
//            or plain bilinear, then colour-domain effects (noise, analog chroma, vignette).
//            Lens distortion and upscaling are one resample, never two, and only one
//            full-resolution pass touches the output.
// Radial lens model: r_d = r * (1 + k1 r^2 + k2 r^4) on normalized, aspect-correct coordinates,
// implemented as an inverse lookup with a zoom that keeps the corners inside the source image.
const UPSCALE_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform vec2 uSrcSize;      // internal render resolution
uniform vec2 uDstSize;      // output resolution
uniform float uK1;
uniform float uK2;
uniform float uCA;
uniform float uDistort;
uniform float uTime;
uniform int uProfile;       // 0 clean, 1 digital, 2 analog
uniform float uSignal;
uniform int uFilter;        // 0 bilinear, 1 Catmull-Rom bicubic
uniform float uVignette;
uniform float uNoise;
uniform sampler2D tExposure;  // adapted exposure (1x1): sensor gain for noise
uniform vec4 uLink;           // analog: x link noise (0 clean .. 1 no lock), y knock glitch, z multipath ghost, w VTX lost
uniform vec4 uAnalog;         // analog: x vertical roll (0..1), y ESC interference, z display lines, w colour (0 = B&W camera)
uniform float uLinePx;        // output pixels per video line
uniform sampler2D tOsd;       // OSD canvas (premultiplied), mixed into the analog signal like a VTX OSD chip
uniform float uOsd;
varying vec2 vUv;

float hash12( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }
float hash13( vec3 p3 ) { p3 = fract( p3 * 0.1031 ); p3 += dot( p3, p3.zyx + 31.32 ); return fract( ( p3.x + p3.y ) * p3.z ); }

vec2 distortUv( vec2 uv, float k1, float k2 ) {
  float aspect = uDstSize.x / uDstSize.y;
  vec2 p = ( uv - 0.5 ) * 2.0;
  p.x *= aspect;
  float r2 = dot( p, p ) / ( aspect * aspect + 1.0 );
  float f = 1.0 + k1 * r2 + k2 * r2 * r2;
  vec2 q = p * f / ( 1.0 + k1 + k2 );
  q.x /= aspect;
  return q * 0.5 + 0.5;
}

// Catmull-Rom with 9 bilinear fetches (after the well-known optimized TAA resolve formulation).
vec3 sampleCatmullRom( vec2 uv ) {
  vec2 pos = uv * uSrcSize;
  vec2 tc1 = floor( pos - 0.5 ) + 0.5;
  vec2 f = pos - tc1;
  vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) );
  vec2 w1 = 1.0 + f * f * ( -2.5 + 1.5 * f );
  vec2 w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) );
  vec2 w3 = f * f * ( -0.5 + 0.5 * f );
  vec2 w12 = w1 + w2;
  vec2 tc12 = ( tc1 + w2 / w12 ) / uSrcSize;
  vec2 tc0 = ( tc1 - 1.0 ) / uSrcSize;
  vec2 tc3 = ( tc1 + 2.0 ) / uSrcSize;
  vec3 c = vec3( 0.0 );
  c += textureLod( tColor, vec2( tc0.x, tc0.y ), 0.0 ).rgb * w0.x * w0.y;
  c += textureLod( tColor, vec2( tc12.x, tc0.y ), 0.0 ).rgb * w12.x * w0.y;
  c += textureLod( tColor, vec2( tc3.x, tc0.y ), 0.0 ).rgb * w3.x * w0.y;
  c += textureLod( tColor, vec2( tc0.x, tc12.y ), 0.0 ).rgb * w0.x * w12.y;
  c += textureLod( tColor, vec2( tc12.x, tc12.y ), 0.0 ).rgb * w12.x * w12.y;
  c += textureLod( tColor, vec2( tc3.x, tc12.y ), 0.0 ).rgb * w3.x * w12.y;
  c += textureLod( tColor, vec2( tc0.x, tc3.y ), 0.0 ).rgb * w0.x * w3.y;
  c += textureLod( tColor, vec2( tc12.x, tc3.y ), 0.0 ).rgb * w12.x * w3.y;
  c += textureLod( tColor, vec2( tc3.x, tc3.y ), 0.0 ).rgb * w3.x * w3.y;
  return clamp( c, 0.0, 1.0 );
}

vec3 sampleSrc( vec2 uv ) {
  return uFilter == 1 ? sampleCatmullRom( uv ) : textureLod( tColor, uv, 0.0 ).rgb;
}

float luma( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
vec3 rgb2yiq( vec3 c ) { return vec3( luma( c ), dot( c, vec3( 0.596, -0.274, -0.322 ) ), dot( c, vec3( 0.211, -0.523, 0.312 ) ) ); }
vec3 yiq2rgb( vec3 c ) { return vec3( c.x + 0.956 * c.y + 0.621 * c.z, c.x - 0.272 * c.y - 0.647 * c.z, c.x - 1.106 * c.y + 1.703 * c.z ); }
vec3 srcAt( vec2 suv ) { return textureLod( tColor, uDistort > 0.5 ? distortUv( suv, uK1, uK2 ) : suv, 0.0 ).rgb; }

// Analog FPV video: camera -> VTX (composite video, OSD inserted, FM over 5.8 GHz) -> receiver ->
// goggle display. Raster effects work on video lines (~480 per frame) in screen space; the lens
// model is applied where the picture is sampled.
vec3 analogVideo() {
  float n = uLink.x, glitch = uLink.y, ghost = uLink.z, lost = uLink.w;
  float py = ( 1.0 - vUv.y ) * uDstSize.y;                    // output pixel row from the top
  float lines = floor( uDstSize.y / uLinePx );
  float line = floor( py / uLinePx );
  float frame = mod( floor( uTime * 59.94 ), 1024.0 );
  // vertical hold: the video line shown on this display line (whole lines, so it stays on the raster)
  float vline = mod( line + floor( uAnalog.x * lines ), lines );
  float vy = ( vline + fract( py / uLinePx ) ) / lines;        // continuous frame position, 0 = top
  // horizontal sync: line timing jitter, bending, torn lines, flagging at the top of the frame
  float sync = smoothstep( 0.55, 1.0, n ) + glitch;
  float hx = ( hash13( vec3( vline, frame, 1.0 ) ) - 0.5 ) * ( 0.0007 + sync * 0.01 );
  hx += sin( vline * 0.043 + uTime * 2.3 ) * sync * 0.008;
  hx += step( 1.0 - sync * 0.05, hash13( vec3( vline, frame, 2.0 ) ) ) * ( hash13( vec3( vline, frame, 3.0 ) ) - 0.3 ) * 0.07;
  hx += sync * 0.03 * exp( -vy * 16.0 );
  vec2 suv = vec2( vUv.x + hx, 1.0 - ( vline + 0.5 ) / lines );

  // luma: limited bandwidth plus the camera's edge enhancement (bright halos along contrast edges)
  float bw = 1.0 / 680.0;
  float Y = luma( srcAt( suv ) ) * 0.5 + ( luma( srcAt( suv - vec2( bw, 0.0 ) ) ) + luma( srcAt( suv + vec2( bw, 0.0 ) ) ) ) * 0.25;
  float Yw = ( luma( srcAt( suv - vec2( bw * 3.5, 0.0 ) ) ) + luma( srcAt( suv + vec2( bw * 3.5, 0.0 ) ) ) ) * 0.5;
  Y += ( Y - Yw ) * 0.5;
  // chroma: about a quarter of the luma bandwidth and delayed, so colour smears right of edges
  vec2 cq = vec2( 1.0 / 170.0, 0.0 );
  vec2 cs = suv - vec2( 0.0035, 0.0 );
  vec3 kc = srcAt( cs ) * 0.36 + ( srcAt( cs - cq ) + srcAt( cs + cq ) ) * 0.22 + ( srcAt( cs - cq * 2.0 ) + srcAt( cs + cq * 2.0 ) ) * 0.1;
  vec2 IQ = rgb2yiq( kc ).yz;
  // multipath: a weaker, later copy of the signal = a ghost to the right
  if ( ghost > 0.01 ) {
    float gY = luma( srcAt( suv - vec2( 0.011 + 0.004 * sin( uTime * 0.6 ), 0.0 ) ) );
    float a = ghost * 0.45;
    Y = ( Y + gY * a ) / ( 1.0 + a );
  }
  // small analog camera: lifted blacks, a slight S-curve, muted colour
  Y = mix( Y, Y * Y * ( 3.0 - 2.0 * clamp( Y, 0.0, 1.0 ) ), 0.3 ) * 0.92 + 0.035;
  IQ *= 0.72;

  // OSD inserted at the VTX: shares the smear, noise and sync errors (kept sharp vertically to stay legible)
  if ( uOsd > 0.5 ) {
    vec2 ou = vec2( vUv.x + hx, 1.0 - vy );
    vec4 o = textureLod( tOsd, ou, 0.0 ) * 0.6 + textureLod( tOsd, ou - vec2( bw * 1.5, 0.0 ), 0.0 ) * 0.4;
    vec3 oy = rgb2yiq( o.rgb );
    Y = Y * ( 1.0 - o.a ) + oy.x;
    IQ = IQ * ( 1.0 - o.a ) + oy.yz * 0.8;
  }

  // FM noise: a grain floor that is always there, rising steeply towards threshold; streaky along lines
  vec3 nc = vec3( floor( vUv.x * 720.0 ), vline, frame );
  float nz = hash13( nc ) + hash13( nc + vec3( 0.0, 0.0, 517.0 ) ) - 1.0;
  Y += nz * ( 0.03 + n * n * 0.34 ) * ( 0.7 + 0.6 * ( 1.0 - clamp( Y, 0.0, 1.0 ) ) );
  // "sparklies": FM clicks near threshold, short streaks with a tail (white in the shadows)
  float sp = smoothstep( 0.18, 0.85, n ) * 0.24 + glitch * 0.04;
  float cw = 1.0 / 46.0;
  float cx = floor( vUv.x / cw );
  vec3 sid = vec3( cx, vline, frame + 211.0 );
  if ( hash13( sid ) < sp ) {
    float x = vUv.x / cw - cx - hash13( sid + 17.0 ) * 0.6;
    float len = 0.12 + 0.5 * hash13( sid + 29.0 );
    if ( x > 0.0 && x < len ) {
      float pol = Y < 0.5 || hash13( sid + 41.0 ) < 0.5 ? 1.0 : 0.0;
      Y = mix( Y, pol, exp( -x / len * 2.5 ) * 0.95 );
    }
  }
  // colour: subcarrier phase noise first (hue flicker, colour blotches), then the colour killer
  float ph = ( hash13( vec3( floor( vline / 8.0 ), frame, 5.0 ) ) - 0.5 ) * n * 1.4 + ( hash12( vec2( frame, 5.0 ) ) - 0.5 ) * n;
  IQ = mat2( cos( ph ), sin( ph ), -sin( ph ), cos( ph ) ) * IQ;
  vec3 bc = vec3( floor( vUv.x * 110.0 ), vline, frame + 97.0 );
  IQ += ( vec2( hash13( bc ), hash13( bc + 7.3 ) ) - 0.5 ) * n * 0.16;
  IQ *= ( 1.0 - smoothstep( 0.5, 0.7, n + ( hash12( vec2( frame, 9.0 ) ) - 0.5 ) * 0.12 + glitch * 0.4 ) ) * uAnalog.w;
  // receiver AGC pumping
  Y *= 1.0 + ( hash12( vec2( frame, 1.0 ) ) - 0.5 ) * ( n * 0.25 + glitch * 0.3 );
  // ESC switching noise: herringbone bars rolling through the picture under load
  if ( uAnalog.y > 0.001 ) {
    float band = pow( 0.5 + 0.5 * sin( vline * 0.11 - uTime * 7.3 ), 6.0 );
    Y += sin( vUv.x * 900.0 + vline * 1.7 + uTime * 130.0 ) * band * uAnalog.y * 0.07;
  }
  // blanking interval shows as a black bar while the picture rolls
  if ( uAnalog.x > 0.0 ) {
    float bar = 1.0 - step( 0.035, vy );
    Y = mix( Y, 0.015 + step( 0.026, vy ) * 0.12, bar );
    IQ *= 1.0 - bar;
  }
  // no lock at all: snow, with faint bands while the receiver hunts for sync
  float snowMix = max( smoothstep( 0.8, 1.0, n ), lost );
  if ( snowMix > 0.0 ) {
    vec3 sc = vec3( floor( vUv.x * 560.0 ), vline, frame + 401.0 );
    float s = hash13( sc ) * 0.6 + hash13( vec3( floor( vUv.x * 280.0 ), vline, frame + 733.0 ) ) * 0.4;
    s = clamp( ( s - 0.5 ) * 1.6 + 0.45, 0.0, 1.0 );
    s *= 0.8 + 0.4 * hash13( vec3( floor( vline / 5.0 ), frame, 11.0 ) );
    Y = mix( Y, s, snowMix );
    IQ *= 1.0 - snowMix;
  }
  vec3 col = clamp( yiq2rgb( vec3( Y, IQ ) ), 0.0, 1.0 );

  // goggle display: visible line structure, bright lines bloom into the gaps
  float fy = ( mod( floor( py ), uLinePx ) + 0.5 ) / uLinePx;
  float dd = abs( fy - ( uLinePx - 1.0 ) / ( 2.0 * uLinePx ) ) * 2.0;
  float beam = 1.0 - uAnalog.z * smoothstep( 0.2, 1.0, dd ) * ( 1.0 - 0.45 * clamp( Y, 0.0, 1.0 ) );
  return col * beam * ( 1.0 + uAnalog.z * 0.22 );
}

void main() {
  vec2 uv = vUv;
  vec3 col;
  if ( uProfile == 2 ) {
    col = analogVideo();
  } else {
    float bad = 1.0 - clamp( uSignal, 0.0, 1.0 );
    if ( uProfile == 1 && bad > 0.62 ) {
      vec2 block = floor( uv * uDstSize / 16.0 );
      if ( hash12( block + floor( uTime * 12.0 ) ) < ( bad - 0.62 ) * 2.2 ) uv = ( block + 0.5 ) * 16.0 / uDstSize;
    }
    vec2 g = uDistort > 0.5 ? distortUv( uv, uK1, uK2 ) : uv;
    col = sampleSrc( g );
    if ( uDistort > 0.5 && uCA > 0.0 ) {
      // fringes are small: bilinear is sufficient for the shifted red / blue channels
      col.r = textureLod( tColor, distortUv( uv, uK1 * ( 1.0 + uCA ), uK2 ), 0.0 ).r;
      col.b = textureLod( tColor, distortUv( uv, uK1 * ( 1.0 - uCA ), uK2 ), 0.0 ).b;
    }
    if ( uProfile == 1 && uNoise > 0.0 ) {
      // sensor noise: amplified by gain (dark scenes), strongest in the shadows, faint in bright areas,
      // mostly luma with a little chroma, generated at roughly sensor scale (2x2 output pixels)
      float gain = texture2D( tExposure, vec2( 0.5 ) ).r;
      float gn = clamp( log2( max( gain, 0.05 ) ) / 3.0, 0.0, 1.0 );
      vec2 cell = floor( vUv * uDstSize * 0.5 );
      float t = floor( uTime * 60.0 );
      float n = hash12( cell + t * 17.31 ) - 0.5;
      float cn = hash12( cell * 1.37 + t * 9.7 ) - 0.5;
      float y = luma( col );
      float shadow = ( 1.0 - y ) * ( 1.0 - y );
      float amp = uNoise * mix( 0.25, 1.6, gn ) * ( 0.25 + 0.75 * shadow );
      col += vec3( n ) * amp + vec3( cn, -cn * 0.4, cn * 0.8 ) * amp * 0.35;
    }
    if ( uProfile == 1 && bad > 0.9 ) col *= 1.0 - ( bad - 0.9 ) * 10.0 * 0.85;   // link gone: picture freezes to black
  }
  if ( uVignette > 0.0 ) {
    vec2 dd = ( vUv - 0.5 ) * vec2( uDstSize.x / uDstSize.y, 1.0 );
    col *= 1.0 - smoothstep( 0.45, 1.25, length( dd ) ) * uVignette;
  }
  gl_FragColor = vec4( col, 1.0 );
}
`;

const SHARPEN_FRAG = /* glsl */`
precision highp float;
uniform sampler2D tColor;
uniform vec2 uSize;
uniform float uSharpness;    // RCAS strength 0..1 (1 = strongest)
varying vec2 vUv;
float max3( float a, float b, float c ) { return max( a, max( b, c ) ); }
float min3( float a, float b, float c ) { return min( a, min( b, c ) ); }
// RCAS: robust contrast-adaptive sharpening. A limited negative lobe derived from the local
// min/max means it cannot overshoot (no halos); it backs off on noise.
void main() {
  vec2 px = 1.0 / uSize;
  vec3 b = texture2D( tColor, vUv + vec2( 0.0, -px.y ) ).rgb;
  vec3 d = texture2D( tColor, vUv + vec2( -px.x, 0.0 ) ).rgb;
  vec3 e = texture2D( tColor, vUv ).rgb;
  vec3 f = texture2D( tColor, vUv + vec2( px.x, 0.0 ) ).rgb;
  vec3 h = texture2D( tColor, vUv + vec2( 0.0, px.y ) ).rgb;
  float bL = b.b * 0.5 + ( b.r * 0.5 + b.g );
  float dL = d.b * 0.5 + ( d.r * 0.5 + d.g );
  float eL = e.b * 0.5 + ( e.r * 0.5 + e.g );
  float fL = f.b * 0.5 + ( f.r * 0.5 + f.g );
  float hL = h.b * 0.5 + ( h.r * 0.5 + h.g );
  float nz = 0.25 * ( bL + dL + fL + hL ) - eL;
  float range = max3( max3( bL, dL, eL ), fL, hL ) - min3( min3( bL, dL, eL ), fL, hL );
  nz = clamp( abs( nz ) / max( range, 1e-4 ), 0.0, 1.0 );
  nz = -0.5 * nz + 1.0;
  vec3 mn4 = min( min( b, d ), min( f, h ) );
  vec3 mx4 = max( max( b, d ), max( f, h ) );
  vec3 hitMin = mn4 / max( 4.0 * mx4, vec3( 1e-4 ) );
  vec3 hitMax = ( 1.0 - mx4 ) / min( 4.0 * mn4 - 4.0, vec3( -1e-4 ) );
  vec3 lobeRGB = max( -hitMin, hitMax );
  const float RCAS_LIMIT = 0.25 - 1.0 / 16.0;
  float lobe = max( -RCAS_LIMIT, min( max3( lobeRGB.r, lobeRGB.g, lobeRGB.b ), 0.0 ) ) * uSharpness * nz;
  gl_FragColor = vec4( clamp( ( lobe * ( b + d + f + h ) + e ) / ( 4.0 * lobe + 1.0 ), 0.0, 1.0 ), 1.0 );
}
`;

export const MOTION_BLUR_LEVELS = {
  off: { enabled: false, shutter: 0, samples: 1 },
  low: { enabled: true, shutter: 0.25, samples: 6 },
  medium: { enabled: true, shutter: 0.45, samples: 10 },
  high: { enabled: true, shutter: 0.7, samples: 14 },
};

function hdrTarget(w, h, opts = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    ...opts,
  });
}

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.width = 1; this.height = 1;       // internal render resolution
    this.outWidth = 1; this.outHeight = 1; // output (canvas) resolution
    this.settings = {
      msaa: 4, ao: false, bloom: true, motionBlur: 'medium', fxaa: false,
      toneMapping: 0, contrast: 1.04, saturation: 1.0,
      exposureComp: 0, autoExposure: true,
      renderScale: 1, upscaleFilter: 'bicubic', sharpness: 0.35,
    };
    this.camera = {
      fpv: true, k1: 0.18, k2: 0.04, ca: 0.012, vignette: 0.28,
      profile: 1, signal: 1, noise: 0.025, distort: true,
      scanlines: 0.5, color: 1, video: null, osd: null,
    };
    this.osdTexture = null;
    this.prevViewProj = new THREE.Matrix4();
    this.viewProj = new THREE.Matrix4();
    this.invViewProj = new THREE.Matrix4();
    this._hasPrev = false;
    this._resetExposure = true;
    this.time = 0;
    this.timings = {};

    this.mbMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: MOTION_BLUR_FRAG,
      defines: { MB_SAMPLES: 10 },
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, tExposure: { value: null },
        uInvViewProj: { value: this.invViewProj }, uPrevViewProj: { value: this.prevViewProj },
        uScale: { value: 1 }, uMaxLen: { value: 0.06 }, uResolution: { value: new THREE.Vector2() },
        uEnabled: { value: 1 }, uManualExposure: { value: 1 }, uShutterLink: { value: 1 },
      },
      depthTest: false, depthWrite: false,
    });
    this.lumMaterial = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: LUM_FRAG, uniforms: { tColor: { value: null }, tPrevExposure: { value: null } }, depthTest: false, depthWrite: false });
    this.adaptMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: ADAPT_FRAG,
      uniforms: {
        tLum: { value: null }, tPrev: { value: null }, uDt: { value: 0.016 }, uKey: { value: 0.2 },
        uRange: { value: new THREE.Vector2(0.25, 6) }, uSpeedUp: { value: 1.6 }, uSpeedDown: { value: 2.6 }, uReset: { value: 1 },
      },
      depthTest: false, depthWrite: false,
    });
    this.toneMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: TONEMAP_FRAG,
      uniforms: { tColor: { value: null }, toneMappingExposure: { value: 1 }, uContrast: { value: 1.04 }, uSaturation: { value: 1 }, uOperator: { value: 0 } },
      depthTest: false, depthWrite: false,
    });
    this.fxaaMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FXAA_FRAG,
      uniforms: { tColor: { value: null }, uInvRes: { value: new THREE.Vector2() } },
      depthTest: false, depthWrite: false,
    });
    this.upscaleMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: UPSCALE_FRAG,
      uniforms: {
        tColor: { value: null }, uSrcSize: { value: new THREE.Vector2() }, uDstSize: { value: new THREE.Vector2() },
        uK1: { value: 0.18 }, uK2: { value: 0.04 }, uCA: { value: 0.01 }, uDistort: { value: 1 }, uTime: { value: 0 },
        uProfile: { value: 1 }, uSignal: { value: 1 }, uFilter: { value: 1 }, uVignette: { value: 0.3 }, uNoise: { value: 0.02 }, tExposure: { value: null },
        uLink: { value: new THREE.Vector4() }, uAnalog: { value: new THREE.Vector4(0, 0, 0.5, 1) }, uLinePx: { value: 2 },
        tOsd: { value: null }, uOsd: { value: 0 },
      },
      depthTest: false, depthWrite: false,
    });
    this.sharpenMaterial = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: SHARPEN_FRAG,
      uniforms: { tColor: { value: null }, uSize: { value: new THREE.Vector2() }, uSharpness: { value: 0.35 } },
      depthTest: false, depthWrite: false,
    });
    this.timer = new GpuTimer(renderer.getContext());
    this.quad = new FullScreenQuad(null);

    this.lumTarget = hdrTarget(128, 64, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.lumTarget.texture.generateMipmaps = true;
    this.expTargets = [hdrTarget(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
      hdrTarget(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })];
    this.expIndex = 0;
    this.gtao = null;
    this.bloom = null;
    this.sceneTarget = null;
  }

  configure(settings) {
    const prevMsaa = this.settings.msaa;
    Object.assign(this.settings, settings);
    const mb = MOTION_BLUR_LEVELS[this.settings.motionBlur] || MOTION_BLUR_LEVELS.off;
    if (this.mbMaterial.defines.MB_SAMPLES !== mb.samples) {
      this.mbMaterial.defines.MB_SAMPLES = mb.samples;
      this.mbMaterial.needsUpdate = true;
    }
    if (prevMsaa !== this.settings.msaa && this.sceneTarget) this._createSceneTarget();
    this.toneMaterial.uniforms.uOperator.value = this.settings.toneMapping;
    this.toneMaterial.uniforms.uContrast.value = this.settings.contrast;
    this.toneMaterial.uniforms.uSaturation.value = this.settings.saturation;
  }

  setCameraEffects(c) { Object.assign(this.camera, c); }

  _createSceneTarget() {
    this.sceneTarget?.dispose();
    const depthTexture = new THREE.DepthTexture(this.width, this.height);
    depthTexture.type = THREE.UnsignedIntType;
    this.sceneTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: true, depthTexture, samples: this.settings.msaa,
    });
    if (this.gtao) this.gtao.setGBuffer(depthTexture);
  }

  // Output = canvas drawing-buffer size. Internal 3D resolution = output * renderScale.
  setSize(outWidth, outHeight, renderScale = this.settings.renderScale) {
    this.outWidth = Math.max(1, Math.floor(outWidth));
    this.outHeight = Math.max(1, Math.floor(outHeight));
    this.upscaleMaterial.uniforms.uDstSize.value.set(this.outWidth, this.outHeight);
    // whole output pixels per video line (~480 lines), so the display line pattern never beats
    this.upscaleMaterial.uniforms.uLinePx.value = Math.max(2, Math.round(this.outHeight / 480));
    this.setRenderScale(renderScale, true);
  }

  // Reallocates only the internal-resolution targets.
  setRenderScale(scale, force = false) {
    scale = Math.min(1, Math.max(0.3, scale));
    const w = Math.max(1, Math.round(this.outWidth * scale));
    const h = Math.max(1, Math.round(this.outHeight * scale));
    if (!force && w === this.width && h === this.height) return;
    this.settings.renderScale = scale;
    this.width = w; this.height = h;
    this._createSceneTarget();
    this.hdrA?.dispose(); this.hdrB?.dispose(); this.ldrA?.dispose(); this.ldrB?.dispose();
    this.hdrA = hdrTarget(w, h);
    this.hdrB = hdrTarget(w, h);
    const ldr = { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.ldrA = new THREE.WebGLRenderTarget(w, h, ldr);
    this.ldrB = new THREE.WebGLRenderTarget(w, h, ldr);
    if (this.gtao) this.gtao.setSize(...this._aoSize());
    if (this.bloom) this.bloom.setSize(w, h);
    this.mbMaterial.uniforms.uResolution.value.set(w, h);
    this.fxaaMaterial.uniforms.uInvRes.value.set(1 / w, 1 / h);
    this.upscaleMaterial.uniforms.uSrcSize.value.set(w, h);
    this.sharpenMaterial.uniforms.uSize.value.set(w, h);
    this.resetHistory();
  }

  // AO is low frequency: half resolution (bilinearly upsampled in the blend) costs about a quarter.
  _aoSize() {
    const f = this.settings.aoHalfRes === false ? 1 : 0.5;
    return [Math.max(1, Math.round(this.width * f)), Math.max(1, Math.round(this.height * f))];
  }

  _ensureEffects(scene, camera) {
    if (this.settings.ao && !this.gtao) {
      const [aw, ah] = this._aoSize();
      this.gtao = new DepthOnlyGTAOPass(scene, camera, aw, ah, { depthTexture: this.sceneTarget.depthTexture });
      this.gtao.output = GTAOPass.OUTPUT.Default;
      this.gtao.blendIntensity = 0.85;
      this.gtao.updateGtaoMaterial({ radius: 0.8, distanceExponent: 1.5, thickness: 1.5, scale: 1.0, samples: 12 });
      this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    }
    if (this.settings.bloom && !this.bloom) {
      // glow only from genuinely bright sources (sun, glints, LEDs): a low threshold veils lit floors
      this.bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.12, 0.45, 2.6);
    }
  }

  resetHistory() { this._hasPrev = false; this._resetExposure = true; }

  _blit(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(scene, camera, dt) {
    const r = this.renderer;
    this.time += dt;
    this._ensureEffects(scene, camera);
    const T = this.timer;
    T.beginFrame();

    // 1. scene (shadow maps are rendered inside renderer.render)
    T.begin('scene');
    r.setRenderTarget(this.sceneTarget);
    r.clear();
    r.render(scene, camera);

    let hdrIn = this.sceneTarget;
    // 2. ambient occlusion
    if (this.settings.ao && this.gtao) {
      T.begin('ao');
      this.gtao.camera = camera;
      this.gtao.render(r, this.hdrA, this.sceneTarget);
      hdrIn = this.hdrA;
    }

    // 3. exposure metering on the lit scene
    T.begin('post');
    this.lumMaterial.uniforms.tColor.value = hdrIn.texture;
    this.lumMaterial.uniforms.tPrevExposure.value = this.expTargets[this.expIndex].texture;
    this._blit(this.lumMaterial, this.lumTarget);
    const prev = this.expTargets[this.expIndex];
    const next = this.expTargets[1 - this.expIndex];
    const au = this.adaptMaterial.uniforms;
    au.tLum.value = this.lumTarget.texture;
    au.tPrev.value = prev.texture;
    au.uDt.value = Math.min(dt, 0.1);
    au.uReset.value = this._resetExposure ? 1 : 0;
    if (!this.settings.autoExposure) au.uRange.value.set(1, 1);
    else au.uRange.value.set(0.22, 8);
    this._blit(this.adaptMaterial, next);
    this.expIndex = 1 - this.expIndex;
    this._resetExposure = false;

    // 4. motion blur + exposure
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.invViewProj.copy(this.viewProj).invert();
    if (!this._hasPrev) this.prevViewProj.copy(this.viewProj);
    const mb = MOTION_BLUR_LEVELS[this.settings.motionBlur] || MOTION_BLUR_LEVELS.off;
    const mu = this.mbMaterial.uniforms;
    mu.tColor.value = hdrIn.texture;
    mu.tDepth.value = this.sceneTarget.depthTexture;
    mu.tExposure.value = next.texture;
    mu.uEnabled.value = mb.enabled && this._hasPrev ? 1 : 0;
    // blur length = motion during an exposure of `shutter` frames at 60 fps, independent of actual frame rate
    mu.uScale.value = mb.shutter * (1 / 60) / Math.max(dt, 1 / 240);
    mu.uMaxLen.value = 0.035 + mb.shutter * 0.05;
    mu.uManualExposure.value = Math.pow(2, this.settings.exposureComp);
    mu.uShutterLink.value = this.camera.exposureShutter === false ? 0 : 1;
    const hdrOut = hdrIn === this.hdrA ? this.hdrB : this.hdrA;
    this._blit(this.mbMaterial, hdrOut);
    this.prevViewProj.copy(this.viewProj);
    this._hasPrev = true;

    // 5. bloom (adds into hdrOut)
    if (this.settings.bloom && this.bloom) { T.begin('bloom'); this.bloom.render(r, null, hdrOut, dt, false); }

    // 6. tone map
    T.begin('post');
    this.toneMaterial.uniforms.tColor.value = hdrOut.texture;
    this._blit(this.toneMaterial, this.ldrA);
    let ldr = this.ldrA;
    if (this.settings.fxaa) {
      this.fxaaMaterial.uniforms.tColor.value = ldr.texture;
      this._blit(this.fxaaMaterial, this.ldrB);
      ldr = this.ldrB;
    }

    // 7. RCAS at internal resolution (bicubic upscales are slightly soft; native needs less)
    const sharp = this.settings.upscaleFilter === 'bilinear' ? 0 : this.settings.sharpness * (this.settings.renderScale < 0.99 ? 1 : 0.5);
    if (sharp > 0.001) {
      T.begin('sharpen');
      this.sharpenMaterial.uniforms.tColor.value = ldr.texture;
      this.sharpenMaterial.uniforms.uSharpness.value = sharp;
      const dst = ldr === this.ldrA ? this.ldrB : this.ldrA;
      this._blit(this.sharpenMaterial, dst);
      ldr = dst;
    }
    // 8. single native-resolution pass: lens + upscale + image profile, straight to the canvas
    T.begin('output');
    const c = this.camera;
    const uu = this.upscaleMaterial.uniforms;
    uu.tColor.value = ldr.texture;
    uu.uK1.value = c.k1; uu.uK2.value = c.k2; uu.uCA.value = c.fpv ? c.ca : 0;
    uu.uDistort.value = c.fpv && c.distort ? 1 : 0;
    uu.uTime.value = this.time;
    uu.uProfile.value = c.fpv ? c.profile : 0;
    uu.uSignal.value = c.signal;
    uu.uNoise.value = c.noise;
    uu.tExposure.value = this.expTargets[this.expIndex].texture;
    uu.uVignette.value = c.fpv ? c.vignette : 0.12;
    uu.uFilter.value = this.settings.upscaleFilter === 'bilinear' ? 0 : 1;
    const v = c.video;
    const analog = c.fpv && c.profile === 2;
    if (analog && v) {
      uu.uLink.value.set(v.noise, v.glitch, v.ghost, v.lost);
      uu.uAnalog.value.set(v.roll, v.esc, c.scanlines, c.color);
    } else {
      uu.uLink.value.set(0, 0, 0, 0);
      uu.uAnalog.value.set(0, 0, c.scanlines, c.color);
    }
    uu.uOsd.value = analog && c.osd ? 1 : 0;
    if (uu.uOsd.value) {
      const cv = c.osd;
      if (!this.osdTexture || this.osdTexture.image !== cv || this._osdW !== cv.width || this._osdH !== cv.height) {
        this.osdTexture?.dispose();
        this.osdTexture = new THREE.CanvasTexture(cv);
        this.osdTexture.minFilter = this.osdTexture.magFilter = THREE.LinearFilter;
        this.osdTexture.generateMipmaps = false;
        this.osdTexture.premultiplyAlpha = true;
        this._osdW = cv.width; this._osdH = cv.height;
      }
      this.osdTexture.needsUpdate = true;
      uu.tOsd.value = this.osdTexture;
    }
    this._blit(this.upscaleMaterial, null);
    T.endFrame();
  }

  dispose() {
    for (const t of [this.sceneTarget, this.hdrA, this.hdrB, this.ldrA, this.ldrB, this.lumTarget, ...this.expTargets]) t?.dispose();
    this.gtao?.dispose(); this.bloom?.dispose();
  }

  disableAO() { if (this.gtao) { this.gtao.dispose(); this.gtao = null; } }
  disableBloom() { if (this.bloom) { this.bloom.dispose(); this.bloom = null; } }
}
