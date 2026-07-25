import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np


MAX_IMAGE_PIXELS = 40_000_000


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


def process_image(processor: str, image: np.ndarray) -> np.ndarray:
    if processor == "canny":
        return run_canny(image)
    raise ValueError(f"The {processor} processor is not available in this runtime phase.")


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--processor", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    cv2.setNumThreads(1)
    result = process_image(args.processor, read_image(Path(args.input)))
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
                "runtimeName": f"OpenCV {cv2.__version__} / Minflow Private Runtime",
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
