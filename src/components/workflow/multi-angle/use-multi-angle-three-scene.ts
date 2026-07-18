import { useEffect, useRef, useState, type RefObject } from "react";
import {
  BackSide,
  Color,
  FrontSide,
  GridHelper,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  WebGLRenderer,
  type Material,
} from "three";
import { getMultiAngleCameraPosition, normalizeMultiAngleCameraState } from "./multi-angle-camera";
import type { MultiAngleCameraStateInput } from "./multi-angle-types";

export type MultiAngleSceneStatus =
  | "idle"
  | "loading"
  | "ready"
  | "image-error"
  | "renderer-error";

type MultiAngleThreeRuntime = {
  backMaterial: MeshBasicMaterial;
  backMesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  camera: PerspectiveCamera;
  container: HTMLDivElement;
  frontMaterial: MeshBasicMaterial;
  frontMesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  geometry: PlaneGeometry;
  grid: GridHelper;
  renderer: WebGLRenderer;
  scene: Scene;
  texture?: Texture;
};

function disposeMaterial(material: Material | Material[]) {
  if (Array.isArray(material)) {
    material.forEach((entry) => entry.dispose());
    return;
  }
  material.dispose();
}

function renderRuntime(runtime: MultiAngleThreeRuntime) {
  runtime.renderer.render(runtime.scene, runtime.camera);
}

function getTextureImageSize(texture: Texture) {
  const image = texture.image as
    | {
        height?: number;
        naturalHeight?: number;
        naturalWidth?: number;
        videoHeight?: number;
        videoWidth?: number;
        width?: number;
      }
    | undefined;
  const width = image?.naturalWidth ?? image?.videoWidth ?? image?.width;
  const height = image?.naturalHeight ?? image?.videoHeight ?? image?.height;

  if (!Number.isFinite(width) || !Number.isFinite(height) || !width || !height) return null;
  return { width, height };
}

function resizeRuntime(runtime: MultiAngleThreeRuntime) {
  const width = Math.max(runtime.container.clientWidth, 1);
  const height = Math.max(runtime.container.clientHeight, 1);

  runtime.camera.aspect = width / height;
  runtime.camera.updateProjectionMatrix();
  runtime.renderer.setSize(width, height, false);
  renderRuntime(runtime);
}

export function useMultiAngleThreeScene({
  camera,
  containerRef,
  imageUrl,
}: {
  camera: MultiAngleCameraStateInput;
  containerRef: RefObject<HTMLDivElement | null>;
  imageUrl: string;
}) {
  const runtimeRef = useRef<MultiAngleThreeRuntime | null>(null);
  const [status, setStatus] = useState<MultiAngleSceneStatus>(imageUrl ? "loading" : "idle");

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        alpha: false,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => {
        if (!cancelled) setStatus("renderer-error");
      });
      return () => {
        cancelled = true;
      };
    }

    const scene = new Scene();
    scene.background = new Color(0x17181b);

    const perspectiveCamera = new PerspectiveCamera(50, 1, 0.1, 100);
    const geometry = new PlaneGeometry(1, 1);
    const frontMaterial = new MeshBasicMaterial({
      color: 0xffffff,
      side: FrontSide,
      transparent: true,
    });
    const backMaterial = new MeshBasicMaterial({
      color: 0x73777f,
      side: BackSide,
    });
    const frontMesh = new Mesh(geometry, frontMaterial);
    const backMesh = new Mesh(geometry, backMaterial);
    frontMesh.position.y = 0.1;
    backMesh.position.y = 0.1;
    frontMesh.visible = false;
    backMesh.visible = false;
    scene.add(frontMesh, backMesh);

    const grid = new GridHelper(18, 18, 0x525864, 0x30343b);
    grid.position.y = -1.75;
    scene.add(grid);

    renderer.outputColorSpace = SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.display = "block";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.width = "100%";
    container.replaceChildren(renderer.domElement);

    const runtime: MultiAngleThreeRuntime = {
      backMaterial,
      backMesh,
      camera: perspectiveCamera,
      container,
      frontMaterial,
      frontMesh,
      geometry,
      grid,
      renderer,
      scene,
    };
    runtimeRef.current = runtime;
    resizeRuntime(runtime);

    const handleResize = () => resizeRuntime(runtime);
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(handleResize);
    resizeObserver?.observe(container);
    window.addEventListener("resize", handleResize);

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      window.removeEventListener("resize", handleResize);
      runtime.texture?.dispose();
      runtime.frontMaterial.map = null;
      runtime.geometry.dispose();
      runtime.frontMaterial.dispose();
      runtime.backMaterial.dispose();
      runtime.grid.geometry.dispose();
      disposeMaterial(runtime.grid.material);
      runtime.renderer.dispose();
      runtime.renderer.forceContextLoss();
      runtime.renderer.domElement.remove();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [containerRef]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    let cancelled = false;
    const commitStatus = (nextStatus: MultiAngleSceneStatus) => {
      queueMicrotask(() => {
        if (!cancelled && runtimeRef.current === runtime) setStatus(nextStatus);
      });
    };

    runtime.texture?.dispose();
    runtime.texture = undefined;
    runtime.frontMaterial.map = null;
    runtime.frontMaterial.needsUpdate = true;
    runtime.frontMesh.visible = false;
    runtime.backMesh.visible = false;

    const normalizedImageUrl = imageUrl.trim();
    if (!normalizedImageUrl) {
      commitStatus("idle");
      renderRuntime(runtime);
      return () => {
        cancelled = true;
      };
    }

    commitStatus("loading");
    const textureLoader = new TextureLoader();
    textureLoader.setCrossOrigin("anonymous");
    textureLoader.load(
      normalizedImageUrl,
      (texture) => {
        if (cancelled || runtimeRef.current !== runtime) {
          texture.dispose();
          return;
        }

        const imageSize = getTextureImageSize(texture);
        if (!imageSize) {
          texture.dispose();
          setStatus("image-error");
          renderRuntime(runtime);
          return;
        }

        const aspectRatio = imageSize.width / imageSize.height;
        const planeWidth = aspectRatio >= 1 ? 3.2 : 3.2 * aspectRatio;
        const planeHeight = aspectRatio >= 1 ? 3.2 / aspectRatio : 3.2;

        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = LinearFilter;
        runtime.texture = texture;
        runtime.frontMaterial.map = texture;
        runtime.frontMaterial.needsUpdate = true;
        runtime.frontMesh.scale.set(planeWidth, planeHeight, 1);
        runtime.backMesh.scale.set(planeWidth, planeHeight, 1);
        runtime.frontMesh.visible = true;
        runtime.backMesh.visible = true;
        setStatus("ready");
        renderRuntime(runtime);
      },
      undefined,
      () => {
        if (cancelled || runtimeRef.current !== runtime) return;
        setStatus("image-error");
        renderRuntime(runtime);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [imageUrl]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime) return;

    const normalizedCamera = normalizeMultiAngleCameraState(camera);
    const position = getMultiAngleCameraPosition(normalizedCamera);
    runtime.camera.fov = normalizedCamera.fov;
    runtime.camera.position.set(position.x, position.y, position.z);
    runtime.camera.up.set(0, 1, 0);
    runtime.camera.lookAt(runtime.frontMesh.position);
    runtime.camera.rotateZ((normalizedCamera.roll * Math.PI) / 180);
    runtime.camera.updateProjectionMatrix();
    renderRuntime(runtime);
  }, [camera]);

  return status;
}
