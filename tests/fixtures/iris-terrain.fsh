#version 120
varying vec2 texcoord;
uniform sampler2D texture;
void main() {
    vec4 albedo = texture2D(texture, texcoord);
    gl_FragColor = albedo;
}
