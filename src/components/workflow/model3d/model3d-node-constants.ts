import type { Model3DSourceFormat } from "./model3d-types";

export const MODEL3D_NODE_SIZE = {
  width: 460,
  height: 360,
} as const;

export const MODEL3D_SUPPORTED_FORMATS = ["fbx", "obj", "glb", "gltf"] as const satisfies readonly Model3DSourceFormat[];
