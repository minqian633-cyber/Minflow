import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np


MAX_IMAGE_PIXELS = 40_000_000
LINEART_DETECT_RESOLUTION = 512
LINEART_DIMENSION_MULTIPLE = 64
MAX_LINEART_MODEL_DIMENSION = 2048
DEPTH_TARGET_SIZE = 518
DEPTH_DIMENSION_MULTIPLE = 14
DEPTH_IMAGE_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
DEPTH_IMAGE_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def read_image(input_path: Path) -> np.ndarray:
    source = np.fromfile(input_path, dtype=np.uint8)
    if source.size == 0:
        raise ValueError("The source image is empty.")
    image = cv2.imdecode(source, cv2.IMREAD_UNCHANGED)
    if image is None or image.size == 0:
        raise ValueError("The source image could not be decoded.")
    height, width = image.shape[:2]
    if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
        raise ValueError("The source image dimensions are unsupported.")
    return image


def to_bgr(image: np.ndarray) -> np.ndarray:
    if image.ndim == 2:
        return cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    if image.shape[2] == 4:
        return cv2.cvtColor(image, cv2.COLOR_BGRA2BGR)
    if image.shape[2] == 3:
        return image
    raise ValueError("The source image channel layout is unsupported.")


def run_canny(image: np.ndarray) -> np.ndarray:
    bgr = to_bgr(image)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 100, 200)
    return cv2.cvtColor(edges, cv2.COLOR_GRAY2BGR)


def lineart_model_size(height: int, width: int) -> tuple[int, int]:
    scale = LINEART_DETECT_RESOLUTION / min(height, width)
    if max(height, width) * scale > MAX_LINEART_MODEL_DIMENSION:
        scale = MAX_LINEART_MODEL_DIMENSION / max(height, width)
    target_height = max(
        LINEART_DIMENSION_MULTIPLE,
        int(round(height * scale / LINEART_DIMENSION_MULTIPLE)) * LINEART_DIMENSION_MULTIPLE,
    )
    target_width = max(
        LINEART_DIMENSION_MULTIPLE,
        int(round(width * scale / LINEART_DIMENSION_MULTIPLE)) * LINEART_DIMENSION_MULTIPLE,
    )
    return target_height, target_width


def run_lineart(image: np.ndarray, models_path: Path) -> np.ndarray:
    import onnxruntime as ort

    model_path = models_path / "sk_model.onnx"
    if not model_path.is_file():
        raise ValueError("The line-art ONNX model is missing.")

    bgr = to_bgr(image)
    original_height, original_width = bgr.shape[:2]
    target_height, target_width = lineart_model_size(original_height, original_width)
    resized = cv2.resize(bgr, (target_width, target_height), interpolation=cv2.INTER_AREA)
    rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB)
    tensor = np.ascontiguousarray(rgb.transpose(2, 0, 1)[None], dtype=np.float32) / 255.0

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(
        str(model_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    output = session.run(["line"], {"image": tensor})[0]
    if output.shape != (1, 1, target_height, target_width):
        raise ValueError("The line-art model returned an unsupported output shape.")

    control = 255 - np.clip(output[0, 0] * 255.0, 0, 255).astype(np.uint8)
    if (target_width, target_height) != (original_width, original_height):
        control = cv2.resize(
            control,
            (original_width, original_height),
            interpolation=cv2.INTER_LINEAR,
        )
    return cv2.cvtColor(control, cv2.COLOR_GRAY2BGR)


def depth_model_size(height: int, width: int) -> tuple[int, int]:
    scale_height = DEPTH_TARGET_SIZE / height
    scale_width = DEPTH_TARGET_SIZE / width
    scale = (
        scale_width
        if abs(1.0 - scale_width) < abs(1.0 - scale_height)
        else scale_height
    )
    target_height = max(
        DEPTH_DIMENSION_MULTIPLE,
        int(round(height * scale / DEPTH_DIMENSION_MULTIPLE))
        * DEPTH_DIMENSION_MULTIPLE,
    )
    target_width = max(
        DEPTH_DIMENSION_MULTIPLE,
        int(round(width * scale / DEPTH_DIMENSION_MULTIPLE))
        * DEPTH_DIMENSION_MULTIPLE,
    )
    return target_height, target_width


def run_depth(image: np.ndarray, models_path: Path) -> np.ndarray:
    import onnxruntime as ort

    model_path = models_path / "depth-anything-v2-small.onnx"
    if not model_path.is_file():
        raise ValueError("The Depth Anything V2 Small ONNX model is missing.")

    bgr = to_bgr(image)
    original_height, original_width = bgr.shape[:2]
    target_height, target_width = depth_model_size(original_height, original_width)
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    resized = cv2.resize(
        rgb,
        (target_width, target_height),
        interpolation=cv2.INTER_CUBIC,
    )
    normalized = resized.astype(np.float32) / 255.0
    tensor = np.ascontiguousarray(
        ((normalized - DEPTH_IMAGE_MEAN) / DEPTH_IMAGE_STD)
        .transpose(2, 0, 1)[None],
        dtype=np.float32,
    )

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(
        str(model_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    output = session.run(None, {"pixel_values": tensor})[0]
    if output.shape != (1, target_height, target_width):
        raise ValueError("The depth model returned an unsupported output shape.")
    depth = output[0]
    if not np.isfinite(depth).all():
        raise ValueError("The depth model returned non-finite values.")

    depth_min = float(depth.min())
    depth_range = max(float(depth.max()) - depth_min, 1e-6)
    control = np.clip((depth - depth_min) / depth_range * 255.0, 0, 255).astype(
        np.uint8
    )
    if (target_width, target_height) != (original_width, original_height):
        control = cv2.resize(
            control,
            (original_width, original_height),
            interpolation=cv2.INTER_CUBIC,
        )
    return cv2.cvtColor(control, cv2.COLOR_GRAY2BGR)


def process_image(processor: str, image: np.ndarray, models_path: Path | None) -> np.ndarray:
    if processor == "canny":
        return run_canny(image)
    if processor == "lineart":
        if models_path is None:
            raise ValueError("The line-art model directory is required.")
        return run_lineart(image, models_path)
    if processor == "depth":
        if models_path is None:
            raise ValueError("The depth model directory is required.")
        return run_depth(image, models_path)
    raise ValueError(f"The {processor} processor is not available in this runtime phase.")


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--processor", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--models")
    args = parser.parse_args()

    cv2.setNumThreads(1)
    result = process_image(
        args.processor,
        read_image(Path(args.input)),
        Path(args.models) if args.models else None,
    )
    encoded_ok, encoded = cv2.imencode(".png", result, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not encoded_ok or encoded.size == 0:
        raise ValueError("The Control Map output could not be encoded.")
    encoded.tofile(Path(args.output))

    height, width = result.shape[:2]
    print(
        json.dumps(
            {
                "processor": args.processor,
                "width": int(width),
                "height": int(height),
                "mimeType": "image/png",
                "runtimeName": (
                    f"ONNX Runtime / Minflow Private Runtime"
                    if args.processor in ("lineart", "depth")
                    else f"OpenCV {cv2.__version__} / Minflow Private Runtime"
                ),
            },
            separators=(",", ":"),
        )
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(json.dumps({"error": str(error)}, separators=(",", ":")), file=sys.stderr)
        raise SystemExit(1)
