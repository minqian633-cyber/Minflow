import { useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import { MousePointer2, ZoomIn } from "lucide-react";
import { normalizeMultiAngleCameraState } from "./multi-angle-camera";
import type { MultiAngleCameraState } from "./multi-angle-types";
import { useMultiAngleThreeScene } from "./use-multi-angle-three-scene";

type DragState = {
  camera: MultiAngleCameraState;
  pointerId: number;
  x: number;
  y: number;
};

export function MultiAngleViewport({
  camera,
  disabled = false,
  imageUrl,
  onCameraChange,
  onReset,
}: {
  camera: MultiAngleCameraState;
  disabled?: boolean;
  imageUrl: string;
  onCameraChange: (camera: MultiAngleCameraState) => void;
  onReset?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);
  const sceneStatus = useMultiAngleThreeScene({ camera, containerRef, imageUrl });

  const updateCamera = (patch: Partial<MultiAngleCameraState>) => {
    if (disabled) return;
    onCameraChange(normalizeMultiAngleCameraState({ ...camera, ...patch }));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      camera,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    setDragging(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId || disabled) return;

    onCameraChange(
      normalizeMultiAngleCameraState({
        ...dragState.camera,
        yaw: dragState.camera.yaw + (event.clientX - dragState.x) * 0.35,
        pitch: dragState.camera.pitch - (event.clientY - dragState.y) * 0.28,
      })
    );
  };

  const endPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setDragging(false);
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault();
    updateCamera({ distance: camera.distance + event.deltaY * 0.004 });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const increments: Partial<Record<string, Partial<MultiAngleCameraState>>> = {
      ArrowDown: { pitch: camera.pitch - 3 },
      ArrowLeft: { yaw: camera.yaw - 3 },
      ArrowRight: { yaw: camera.yaw + 3 },
      ArrowUp: { pitch: camera.pitch + 3 },
      "-": { distance: camera.distance + 0.2 },
      "=": { distance: camera.distance - 0.2 },
      "+": { distance: camera.distance - 0.2 },
    };
    const patch = increments[event.key];
    if (!patch) return;
    event.preventDefault();
    updateCamera(patch);
  };

  const statusMessage =
    sceneStatus === "renderer-error"
      ? "当前环境无法创建 3D 预览"
      : sceneStatus === "image-error"
        ? "图片载入失败，请检查图片来源"
        : sceneStatus === "idle"
          ? "等待图片"
          : sceneStatus === "loading"
            ? "正在载入图片"
            : null;

  return (
    <div
      aria-label="多角度 3D 相机视口"
      className={[
        "relative min-h-[300px] overflow-hidden rounded-2xl border border-white/10 bg-[#17181b] outline-none transition",
        disabled ? "cursor-not-allowed opacity-70" : dragging ? "cursor-grabbing" : "cursor-grab",
        "focus-visible:border-[#4ce9c6]/60 focus-visible:ring-2 focus-visible:ring-[#4ce9c6]/15",
      ].join(" ")}
      data-multi-angle-scene-status={sceneStatus}
      data-testid="multi-angle-viewport"
      onDoubleClick={disabled ? undefined : onReset}
      onKeyDown={handleKeyDown}
      onPointerCancel={endPointerDrag}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endPointerDrag}
      onWheel={handleWheel}
      role="application"
      tabIndex={disabled ? -1 : 0}
      style={{ touchAction: "none" }}
    >
      <div ref={containerRef} className="absolute inset-0" />

      <div className="mf-multi-angle-viewport-chip pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-white/10 bg-black/48 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 backdrop-blur">
        <span>Y {Math.round(camera.yaw)}°</span>
        <span className="text-white/25">/</span>
        <span>P {Math.round(camera.pitch)}°</span>
        <span className="text-white/25">/</span>
        <span>D {camera.distance.toFixed(1)}</span>
      </div>

      {statusMessage ? (
        <div className="mf-multi-angle-viewport-status pointer-events-none absolute inset-0 flex items-center justify-center bg-[#17181b]/72 text-sm text-zinc-400">
          <span className="mf-multi-angle-viewport-chip rounded-xl border border-white/10 bg-black/30 px-4 py-2 backdrop-blur">
            {statusMessage}
          </span>
        </div>
      ) : null}

      <div className="mf-multi-angle-viewport-status pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
        <span className="mf-multi-angle-viewport-chip inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/48 px-2.5 py-1.5 backdrop-blur">
          <MousePointer2 className="h-3.5 w-3.5" />
          拖动环绕相机
        </span>
        <span className="mf-multi-angle-viewport-chip inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/48 px-2.5 py-1.5 backdrop-blur">
          <ZoomIn className="h-3.5 w-3.5" />
          滚轮调整距离
        </span>
      </div>
    </div>
  );
}
