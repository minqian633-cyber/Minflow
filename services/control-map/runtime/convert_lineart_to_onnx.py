import argparse
import json
import sys
from pathlib import Path


def configure_converter_path(converter_site_packages: Path) -> None:
    if not converter_site_packages.is_dir():
        raise ValueError("The line-art converter packages are missing.")
    sys.path.insert(0, str(converter_site_packages))


def build_generator(torch, nn):
    class ResidualBlock(nn.Module):
        def __init__(self, features: int):
            super().__init__()
            self.conv_block = nn.Sequential(
                nn.ReflectionPad2d(1),
                nn.Conv2d(features, features, 3),
                nn.InstanceNorm2d(features),
                nn.ReLU(inplace=True),
                nn.ReflectionPad2d(1),
                nn.Conv2d(features, features, 3),
                nn.InstanceNorm2d(features),
            )

        def forward(self, value):
            return value + self.conv_block(value)

    class Generator(nn.Module):
        def __init__(self):
            super().__init__()
            self.model0 = nn.Sequential(
                nn.ReflectionPad2d(3),
                nn.Conv2d(3, 64, 7),
                nn.InstanceNorm2d(64),
                nn.ReLU(inplace=True),
            )

            down = []
            in_features = 64
            for _ in range(2):
                out_features = in_features * 2
                down.extend(
                    [
                        nn.Conv2d(in_features, out_features, 3, stride=2, padding=1),
                        nn.InstanceNorm2d(out_features),
                        nn.ReLU(inplace=True),
                    ]
                )
                in_features = out_features
            self.model1 = nn.Sequential(*down)
            self.model2 = nn.Sequential(*(ResidualBlock(in_features) for _ in range(3)))

            up = []
            for _ in range(2):
                out_features = in_features // 2
                up.extend(
                    [
                        nn.ConvTranspose2d(
                            in_features,
                            out_features,
                            3,
                            stride=2,
                            padding=1,
                            output_padding=1,
                        ),
                        nn.InstanceNorm2d(out_features),
                        nn.ReLU(inplace=True),
                    ]
                )
                in_features = out_features
            self.model3 = nn.Sequential(*up)
            self.model4 = nn.Sequential(
                nn.ReflectionPad2d(3),
                nn.Conv2d(64, 1, 7),
                nn.Sigmoid(),
            )

        def forward(self, value):
            value = self.model0(value)
            value = self.model1(value)
            value = self.model2(value)
            value = self.model3(value)
            return self.model4(value)

    return Generator()


def convert(source_path: Path, output_path: Path, converter_site_packages: Path) -> dict:
    configure_converter_path(converter_site_packages)

    import cv2
    import numpy as np
    import onnx
    import onnxruntime as ort
    import torch
    import torch.nn as nn

    torch.set_num_threads(1)
    model = build_generator(torch, nn)
    state = torch.load(source_path, map_location="cpu", weights_only=True)
    model.load_state_dict(state)
    model.eval()

    sample_image = np.full((512, 512, 3), 245, dtype=np.uint8)
    cv2.circle(sample_image, (256, 190), 110, (80, 150, 220), -1)
    cv2.rectangle(sample_image, (130, 300), (382, 455), (220, 120, 80), -1)
    cv2.line(sample_image, (80, 455), (432, 455), (25, 25, 25), 8)
    cv2.putText(
        sample_image,
        "MINFLOW",
        (135, 390),
        cv2.FONT_HERSHEY_SIMPLEX,
        1.2,
        (255, 255, 255),
        3,
    )
    sample_rgb = cv2.cvtColor(sample_image, cv2.COLOR_BGR2RGB)
    sample = (
        torch.from_numpy(sample_rgb)
        .float()
        .permute(2, 0, 1)
        .unsqueeze(0)
        / 255.0
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    torch.onnx.export(
        model,
        sample,
        output_path,
        input_names=["image"],
        output_names=["line"],
        dynamic_axes={
            "image": {2: "height", 3: "width"},
            "line": {2: "height", 3: "width"},
        },
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )

    checked_model = onnx.load(output_path)
    onnx.checker.check_model(checked_model)

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(
        str(output_path),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    with torch.inference_mode():
        torch_output = model(sample).cpu().numpy()
    onnx_output = session.run(["line"], {"image": sample.numpy()})[0]
    difference = np.abs(torch_output - onnx_output)
    maximum_error = float(difference.max())
    mean_error = float(difference.mean())
    if maximum_error > 0.00021 or mean_error > 0.000002:
        raise ValueError("The converted line-art model failed numerical validation.")

    dynamic_input = np.zeros((1, 3, 320, 512), dtype=np.float32)
    dynamic_output = session.run(["line"], {"image": dynamic_input})[0]
    if dynamic_output.shape != (1, 1, 320, 512):
        raise ValueError("The converted line-art model failed dynamic-shape validation.")

    return {
        "bytes": output_path.stat().st_size,
        "maxAbsError": maximum_error,
        "meanAbsError": mean_error,
        "dynamicShape": list(dynamic_output.shape),
    }


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--source", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--converter-site-packages", required=True)
    args = parser.parse_args()

    result = convert(
        Path(args.source),
        Path(args.output),
        Path(args.converter_site_packages),
    )
    print(json.dumps(result, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(json.dumps({"error": str(error)}, separators=(",", ":")), file=sys.stderr)
        raise SystemExit(1)
