import {
  BindGroup,
  type Container,
  color32BitToUniform,
  type DestroyOptions,
  getAdjustedBlendModeBlend,
  Matrix,
  Mesh,
  multiplyColors,
  RenderContainer,
  type Renderer,
  type Shader,
  State,
  UniformGroup,
  WebGLRenderer,
} from 'pixi.js';

/** The bind group slots Pixi's mesh draw fills: the renderer's global uniforms and the mesh's own. */
const GLOBAL_UNIFORMS_GROUP = 100;
const LOCAL_UNIFORMS_GROUP = 101;
const RGB_MASK = 0xffffff;
const ALPHA_MASK = 0xff000000;

/** The mesh uniforms Pixi's mesh pipe gives each mesh, here given once for every mesh drawn alike. */
type LocalUniforms = UniformGroup & {
  readonly uniforms: { uTransformMatrix: Matrix; readonly uColor: Float32Array; uRound: number };
};

/**
 * Draws terrain blocks, containers kept out of the scene graph, as one custom render: the meshes of
 * each block `shown` lists, in its order, as Pixi's mesh pipe would draw them, with one difference: a
 * mesh whose shader and tint the draw before it shared skips the shader's sync, its bindings and
 * uniforms already bound. Every mesh sits at the draw's own place, as a block at the world origin does.
 */
export class BlockDraw extends RenderContainer {
  private readonly local = new UniformGroup({
    uTransformMatrix: { value: new Matrix(), type: 'mat3x3<f32>' },
    uColor: { value: new Float32Array([1, 1, 1, 1]), type: 'vec4<f32>' },
    uRound: { value: 0, type: 'f32' },
  }) as LocalUniforms;
  private readonly localGroup = new BindGroup({ 0: this.local });
  private readonly drawState = State.for2d();

  /** `shown`: the blocks the last cull showed, in paint order, read on each render pass. */
  constructor(readonly shown: () => readonly Container[]) {
    super({});
  }

  override render(renderer: Renderer): void {
    if (!(renderer instanceof WebGLRenderer)) return;
    const { local } = this;
    local.uniforms.uTransformMatrix = this.groupTransform;
    local.uniforms.uRound = renderer._roundPixels;
    let synced: Shader | null = null;
    let syncedColour = -1;
    for (const block of this.shown()) {
      for (const mesh of block.children) {
        if (!(mesh instanceof Mesh) || mesh.shader === null) continue;
        const { shader } = mesh;
        // The colour Pixi's pipe would give the mesh: its tint over the draw's own colour and alpha.
        const colour =
          ((this.groupColorAlpha & ALPHA_MASK) |
            multiplyColors(mesh.localColor, this.groupColorAlpha & RGB_MASK)) >>>
          0;
        const skipSync = shader === synced && colour === syncedColour;
        if (!skipSync) {
          color32BitToUniform(colour, local.uniforms.uColor, 0);
          local.update();
          shader.groups[GLOBAL_UNIFORMS_GROUP] = renderer.globalUniforms.bindGroup;
          shader.groups[LOCAL_UNIFORMS_GROUP] = this.localGroup;
          this.drawState.blendMode = getAdjustedBlendModeBlend(this.groupBlendMode, mesh.texture.source);
          synced = shader;
          syncedColour = colour;
        }
        renderer.encoder.draw({ geometry: mesh.geometry, shader, state: this.drawState, skipSync });
      }
    }
  }

  override destroy(options?: DestroyOptions): void {
    super.destroy(options);
    this.localGroup.destroy();
  }
}
