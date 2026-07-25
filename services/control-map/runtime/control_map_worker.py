import argparse
import colorsys
import json
import math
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
POSE_DETECTOR_INPUT_SIZE = (640, 640)
POSE_DETECTOR_NMS_THRESHOLD = 0.45
POSE_DETECTOR_CANDIDATE_SCORE_THRESHOLD = 0.1
POSE_DETECTOR_SCORE_THRESHOLD = 0.3
POSE_KEYPOINT_SCORE_THRESHOLD = 0.3
POSE_BODY_LIMBS = [
    [2, 3],
    [2, 6],
    [3, 4],
    [4, 5],
    [6, 7],
    [7, 8],
    [2, 9],
    [9, 10],
    [10, 11],
    [2, 12],
    [12, 13],
    [13, 14],
    [2, 1],
    [1, 15],
    [15, 17],
    [1, 16],
    [16, 18],
]
POSE_BODY_COLORS = [
    [255, 0, 0],
    [255, 85, 0],
    [255, 170, 0],
    [255, 255, 0],
    [170, 255, 0],
    [85, 255, 0],
    [0, 255, 0],
    [0, 255, 85],
    [0, 255, 170],
    [0, 255, 255],
    [0, 170, 255],
    [0, 85, 255],
    [0, 0, 255],
    [85, 0, 255],
    [170, 0, 255],
    [255, 0, 255],
    [255, 0, 170],
    [255, 0, 85],
]
POSE_HAND_EDGES = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 4],
    [0, 5],
    [5, 6],
    [6, 7],
    [7, 8],
    [0, 9],
    [9, 10],
    [10, 11],
    [11, 12],
    [0, 13],
    [13, 14],
    [14, 15],
    [15, 16],
    [0, 17],
    [17, 18],
    [18, 19],
    [19, 20],
]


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


def pose_nms(boxes: np.ndarray, scores: np.ndarray, threshold: float) -> list[int]:
    x1 = boxes[:, 0]
    y1 = boxes[:, 1]
    x2 = boxes[:, 2]
    y2 = boxes[:, 3]
    areas = (x2 - x1 + 1) * (y2 - y1 + 1)
    order = scores.argsort()[::-1]
    keep: list[int] = []
    while order.size > 0:
        index = int(order[0])
        keep.append(index)
        xx1 = np.maximum(x1[index], x1[order[1:]])
        yy1 = np.maximum(y1[index], y1[order[1:]])
        xx2 = np.minimum(x2[index], x2[order[1:]])
        yy2 = np.minimum(y2[index], y2[order[1:]])
        width = np.maximum(0.0, xx2 - xx1 + 1)
        height = np.maximum(0.0, yy2 - yy1 + 1)
        intersection = width * height
        overlap = intersection / (areas[index] + areas[order[1:]] - intersection)
        remaining = np.where(overlap <= threshold)[0]
        order = order[remaining + 1]
    return keep


def pose_multiclass_nms(
    boxes: np.ndarray,
    scores: np.ndarray,
    nms_threshold: float,
    score_threshold: float,
) -> np.ndarray:
    detections = []
    for class_index in range(scores.shape[1]):
        class_scores = scores[:, class_index]
        valid = class_scores > score_threshold
        if not np.any(valid):
            continue
        valid_scores = class_scores[valid]
        valid_boxes = boxes[valid]
        keep = pose_nms(valid_boxes, valid_scores, nms_threshold)
        if keep:
            classes = np.full((len(keep), 1), class_index, dtype=np.float32)
            detections.append(
                np.concatenate(
                    [valid_boxes[keep], valid_scores[keep, None], classes],
                    axis=1,
                )
            )
    if not detections:
        return np.empty((0, 6), dtype=np.float32)
    return np.concatenate(detections, axis=0)


def pose_detector_postprocess(outputs: np.ndarray) -> np.ndarray:
    grids = []
    expanded_strides = []
    for stride in (8, 16, 32):
        grid_height = POSE_DETECTOR_INPUT_SIZE[0] // stride
        grid_width = POSE_DETECTOR_INPUT_SIZE[1] // stride
        x_values, y_values = np.meshgrid(
            np.arange(grid_width), np.arange(grid_height)
        )
        grid = np.stack((x_values, y_values), axis=2).reshape(1, -1, 2)
        grids.append(grid)
        expanded_strides.append(np.full((*grid.shape[:2], 1), stride))
    grid = np.concatenate(grids, axis=1)
    strides = np.concatenate(expanded_strides, axis=1)
    predictions = outputs.copy()
    predictions[..., :2] = (predictions[..., :2] + grid) * strides
    predictions[..., 2:4] = np.exp(predictions[..., 2:4]) * strides
    return predictions


def pose_detector_preprocess(image: np.ndarray) -> tuple[np.ndarray, float]:
    input_height, input_width = POSE_DETECTOR_INPUT_SIZE
    padded = np.full((input_height, input_width, 3), 114, dtype=np.uint8)
    ratio = min(input_height / image.shape[0], input_width / image.shape[1])
    resized = cv2.resize(
        image,
        (int(image.shape[1] * ratio), int(image.shape[0] * ratio)),
        interpolation=cv2.INTER_LINEAR,
    )
    padded[: resized.shape[0], : resized.shape[1]] = resized
    tensor = np.ascontiguousarray(padded.transpose(2, 0, 1), dtype=np.float32)
    return tensor, ratio


def run_pose_detector(session, image: np.ndarray) -> np.ndarray:
    tensor, ratio = pose_detector_preprocess(image)
    outputs = session.run(None, {session.get_inputs()[0].name: tensor[None]})
    if not outputs or outputs[0].ndim != 3 or outputs[0].shape[0] != 1:
        raise ValueError("The DWPose person detector returned an unsupported output shape.")
    predictions = pose_detector_postprocess(outputs[0])[0]
    if predictions.shape[1] < 6:
        raise ValueError("The DWPose person detector output is incomplete.")
    boxes = predictions[:, :4]
    scores = predictions[:, 4:5] * predictions[:, 5:]
    boxes_xyxy = np.empty_like(boxes)
    boxes_xyxy[:, 0] = boxes[:, 0] - boxes[:, 2] / 2.0
    boxes_xyxy[:, 1] = boxes[:, 1] - boxes[:, 3] / 2.0
    boxes_xyxy[:, 2] = boxes[:, 0] + boxes[:, 2] / 2.0
    boxes_xyxy[:, 3] = boxes[:, 1] + boxes[:, 3] / 2.0
    boxes_xyxy /= ratio
    detections = pose_multiclass_nms(
        boxes_xyxy,
        scores,
        POSE_DETECTOR_NMS_THRESHOLD,
        POSE_DETECTOR_CANDIDATE_SCORE_THRESHOLD,
    )
    if detections.size == 0:
        return np.empty((0, 4), dtype=np.float32)
    is_person = detections[:, 5] == 0
    is_confident = detections[:, 4] > POSE_DETECTOR_SCORE_THRESHOLD
    return detections[np.logical_and(is_person, is_confident), :4]


def pose_bbox_center_scale(box: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    x1, y1, x2, y2 = box
    center = np.array([(x1 + x2) * 0.5, (y1 + y2) * 0.5], dtype=np.float32)
    scale = np.array([x2 - x1, y2 - y1], dtype=np.float32) * 1.25
    return center, scale


def pose_fix_aspect_ratio(scale: np.ndarray, aspect_ratio: float) -> np.ndarray:
    width, height = scale
    if width > height * aspect_ratio:
        return np.array([width, width / aspect_ratio], dtype=np.float32)
    return np.array([height * aspect_ratio, height], dtype=np.float32)


def pose_rotate_point(point: np.ndarray, angle_radians: float) -> np.ndarray:
    sine, cosine = np.sin(angle_radians), np.cos(angle_radians)
    return np.array([[cosine, -sine], [sine, cosine]]) @ point


def pose_third_point(first: np.ndarray, second: np.ndarray) -> np.ndarray:
    direction = first - second
    return second + np.array([-direction[1], direction[0]])


def pose_warp_matrix(
    center: np.ndarray, scale: np.ndarray, output_size: tuple[int, int]
) -> np.ndarray:
    source_width = scale[0]
    destination_width, destination_height = output_size
    source_direction = pose_rotate_point(
        np.array([0.0, source_width * -0.5]), 0.0
    )
    destination_direction = np.array([0.0, destination_width * -0.5])
    source = np.zeros((3, 2), dtype=np.float32)
    source[0] = center
    source[1] = center + source_direction
    source[2] = pose_third_point(source[0], source[1])
    destination = np.zeros((3, 2), dtype=np.float32)
    destination[0] = [destination_width * 0.5, destination_height * 0.5]
    destination[1] = destination[0] + destination_direction
    destination[2] = pose_third_point(destination[0], destination[1])
    return cv2.getAffineTransform(source, destination)


def pose_preprocess_people(
    image: np.ndarray,
    boxes: np.ndarray,
    input_size: tuple[int, int],
) -> tuple[list[np.ndarray], list[np.ndarray], list[np.ndarray]]:
    if len(boxes) == 0:
        boxes = np.array(
            [[0, 0, image.shape[1], image.shape[0]]], dtype=np.float32
        )
    tensors = []
    centers = []
    scales = []
    mean = np.array([123.675, 116.28, 103.53], dtype=np.float32)
    standard_deviation = np.array([58.395, 57.12, 57.375], dtype=np.float32)
    for box in boxes:
        center, scale = pose_bbox_center_scale(box)
        scale = pose_fix_aspect_ratio(scale, input_size[0] / input_size[1])
        transform = pose_warp_matrix(center, scale, input_size)
        resized = cv2.warpAffine(
            image,
            transform,
            input_size,
            flags=cv2.INTER_LINEAR,
        )
        tensors.append((resized.astype(np.float32) - mean) / standard_deviation)
        centers.append(center)
        scales.append(scale)
    return tensors, centers, scales


def pose_simcc_maximum(
    simcc_x: np.ndarray, simcc_y: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    batch_size, keypoint_count, _ = simcc_x.shape
    flattened_x = simcc_x.reshape(batch_size * keypoint_count, -1)
    flattened_y = simcc_y.reshape(batch_size * keypoint_count, -1)
    x_locations = np.argmax(flattened_x, axis=1)
    y_locations = np.argmax(flattened_y, axis=1)
    locations = np.stack((x_locations, y_locations), axis=-1).astype(np.float32)
    scores = np.minimum(
        np.amax(flattened_x, axis=1), np.amax(flattened_y, axis=1)
    )
    locations[scores <= 0.0] = -1
    return (
        locations.reshape(batch_size, keypoint_count, 2),
        scores.reshape(batch_size, keypoint_count),
    )


def run_pose_estimator(
    session, image: np.ndarray, boxes: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    input_shape = session.get_inputs()[0].shape
    if (
        len(input_shape) != 4
        or not isinstance(input_shape[2], int)
        or not isinstance(input_shape[3], int)
    ):
        raise ValueError("The DWPose keypoint model input shape is unsupported.")
    input_size = (input_shape[3], input_shape[2])
    tensors, centers, scales = pose_preprocess_people(image, boxes, input_size)
    all_keypoints = []
    all_scores = []
    output_names = [output.name for output in session.get_outputs()]
    for index, tensor in enumerate(tensors):
        model_input = np.ascontiguousarray(
            tensor.transpose(2, 0, 1)[None], dtype=np.float32
        )
        outputs = session.run(
            output_names,
            {session.get_inputs()[0].name: model_input},
        )
        if len(outputs) != 2 or outputs[0].ndim != 3 or outputs[1].ndim != 3:
            raise ValueError("The DWPose keypoint model returned unsupported outputs.")
        keypoints, scores = pose_simcc_maximum(outputs[0], outputs[1])
        keypoints /= 2.0
        keypoints = (
            keypoints / np.array(input_size, dtype=np.float32) * scales[index]
            + centers[index]
            - scales[index] / 2.0
        )
        all_keypoints.append(keypoints[0])
        all_scores.append(scores[0])
    return np.array(all_keypoints), np.array(all_scores)


def pose_openpose_layout(
    keypoints: np.ndarray, scores: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    if keypoints.ndim != 3 or keypoints.shape[1:] != (133, 2):
        raise ValueError("The DWPose keypoint output shape is unsupported.")
    keypoint_info = np.concatenate((keypoints, scores[..., None]), axis=-1)
    neck = np.mean(keypoint_info[:, [5, 6]], axis=1)
    neck[:, 2] = np.logical_and(
        keypoint_info[:, 5, 2] > POSE_KEYPOINT_SCORE_THRESHOLD,
        keypoint_info[:, 6, 2] > POSE_KEYPOINT_SCORE_THRESHOLD,
    )
    keypoint_info = np.insert(keypoint_info, 17, neck, axis=1)
    mmpose_indices = [17, 6, 8, 10, 7, 9, 12, 14, 16, 13, 15, 2, 1, 4, 3]
    openpose_indices = [1, 2, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14, 15, 16, 17]
    keypoint_info[:, openpose_indices] = keypoint_info[:, mmpose_indices]
    return keypoint_info[..., :2], keypoint_info[..., 2]


def draw_pose_map(
    height: int, width: int, candidate: np.ndarray, scores: np.ndarray
) -> np.ndarray:
    canvas = np.zeros((height, width, 3), dtype=np.uint8)
    body = candidate[:, :18].copy().reshape(-1, 2)
    body_scores = scores[:, :18]
    subset = np.full(body_scores.shape, -1, dtype=np.int32)
    for person_index in range(body_scores.shape[0]):
        for point_index in range(body_scores.shape[1]):
            if body_scores[person_index, point_index] > POSE_KEYPOINT_SCORE_THRESHOLD:
                subset[person_index, point_index] = person_index * 18 + point_index

    for limb_index, limb in enumerate(POSE_BODY_LIMBS):
        for person in subset:
            indices = person[np.array(limb) - 1]
            if -1 in indices:
                continue
            x_values = body[indices, 0]
            y_values = body[indices, 1]
            center_x = int(np.mean(x_values))
            center_y = int(np.mean(y_values))
            length = float(
                np.linalg.norm(
                    [x_values[0] - x_values[1], y_values[0] - y_values[1]]
                )
            )
            angle = math.degrees(
                math.atan2(
                    y_values[0] - y_values[1], x_values[0] - x_values[1]
                )
            )
            polygon = cv2.ellipse2Poly(
                (center_x, center_y),
                (int(length / 2), 4),
                int(angle),
                0,
                360,
                1,
            )
            cv2.fillConvexPoly(canvas, polygon, POSE_BODY_COLORS[limb_index])

    canvas = (canvas * 0.6).astype(np.uint8)
    for point_index in range(18):
        for person in subset:
            body_index = int(person[point_index])
            if body_index < 0:
                continue
            x_value, y_value = body[body_index]
            cv2.circle(
                canvas,
                (int(x_value), int(y_value)),
                4,
                POSE_BODY_COLORS[point_index],
                -1,
            )

    visible = candidate.copy()
    visible[scores < POSE_KEYPOINT_SCORE_THRESHOLD] = -1
    faces = visible[:, 24:92]
    hands = np.vstack([visible[:, 92:113], visible[:, 113:]])
    for face in faces:
        for x_value, y_value in face:
            if x_value > 0 and y_value > 0:
                cv2.circle(
                    canvas,
                    (int(x_value), int(y_value)),
                    3,
                    (255, 255, 255),
                    -1,
                )
    for hand in hands:
        for edge_index, edge in enumerate(POSE_HAND_EDGES):
            x1, y1 = hand[edge[0]]
            x2, y2 = hand[edge[1]]
            if min(x1, y1, x2, y2) <= 0:
                continue
            color = tuple(
                int(channel * 255)
                for channel in colorsys.hsv_to_rgb(
                    edge_index / len(POSE_HAND_EDGES), 1.0, 1.0
                )
            )
            cv2.line(
                canvas,
                (int(x1), int(y1)),
                (int(x2), int(y2)),
                color,
                2,
            )
        for x_value, y_value in hand:
            if x_value > 0 and y_value > 0:
                cv2.circle(
                    canvas,
                    (int(x_value), int(y_value)),
                    4,
                    (0, 0, 255),
                    -1,
                )
    return canvas


def run_pose(image: np.ndarray, models_path: Path) -> np.ndarray:
    import onnxruntime as ort

    detector_path = models_path / "yolox_l.onnx"
    pose_path = models_path / "dw-ll_ucoco_384.onnx"
    if not detector_path.is_file() or not pose_path.is_file():
        raise ValueError("The DWPose ONNX models are missing.")
    bgr = to_bgr(image)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    detector = ort.InferenceSession(
        str(detector_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    pose = ort.InferenceSession(
        str(pose_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    boxes = run_pose_detector(detector, bgr)
    keypoints, keypoint_scores = run_pose_estimator(pose, bgr, boxes)
    candidate, scores = pose_openpose_layout(keypoints, keypoint_scores)
    return draw_pose_map(bgr.shape[0], bgr.shape[1], candidate, scores)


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
    if processor == "pose":
        if models_path is None:
            raise ValueError("The pose model directory is required.")
        return run_pose(image, models_path)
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
                    if args.processor in ("lineart", "depth", "pose")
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
