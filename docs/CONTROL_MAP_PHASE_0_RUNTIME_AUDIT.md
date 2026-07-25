# Control Map Phase 0 Runtime Audit

Status: completed on 2026-07-25.

This phase validates the local runtime, model provenance, download size, disk cost, CPU execution, and the line-art conversion strategy before any canvas, Tauri, or Next.js production path is changed.

## Scope and boundary

Phase 0 does not add a workflow node or user-visible UI. It does not change:

- `WorkflowCanvas.tsx`
- canvas history, selection, notice, or overlay behavior
- Agent or workflow-agent behavior
- Provider or existing image-generation routes
- Crop, outpaint, redraw, or image generation
- Tauri commands or Next.js API routes

The tracked outputs are the fixed Windows x64 runtime manifest, its verification script, and this audit.

## Test environment

- Windows 11 64-bit, version `10.0.22631`
- Intel Core i7-12700H, 14 cores / 20 logical processors
- 16 GB system memory
- No system Python was installed
- Python 3.11.9 official embeddable package was extracted into an ignored Minflow test directory
- CPU inference used four worker threads where the processor supports it
- ONNX Runtime used `CPUExecutionProvider`

This proves the local path does not need a user-managed Python installation or changes to system `PATH`.

## Fixed runtime

The persistent base runtime contains only:

- Python 3.11.9 embeddable runtime
- NumPy 1.26.4
- OpenCV Headless 4.10.0.84
- ONNX Runtime CPU 1.20.1
- ONNX Runtime's fixed PyPI runtime dependencies: coloredlogs, flatbuffers, packaging, protobuf, SymPy, humanfriendly, mpmath, and pyreadline3

The first audit proved that a three-wheel `--no-deps` environment could complete the four MVP inference paths. Implementation review later found that this omitted dependencies declared by the official ONNX Runtime wheel and could fail on untested code paths on a clean user machine. The production manifest therefore includes those fixed official wheels. A fresh private-runtime install and import check measured the complete persistent base at 326,097,309 bytes.

The pip wheel is a temporary bootstrap tool. It is deleted after installing the fixed wheels and is not added to system Python.

## Model provenance

| Processor | Source | Revision | Download bytes | SHA-256 | License status |
| --- | --- | --- | ---: | --- | --- |
| Line art source | `lllyasviel/Annotators`, `sk_model.pth` | `982e7edaec38759d914a963c48c4726685de7d96` | 17,173,511 | `c686ced2...d90f0c6` | `other`, commercial review required |
| Depth | `onnx-community/depth-anything-v2-small`, `onnx/model.onnx` | `4472b7362082ad9968fee890ca0f1e5aca36b93d` | 99,060,839 | `afb6a5c2...a1df10c` | Apache-2.0 |
| Pose keypoints | `yzd-v/DWPose`, `dw-ll_ucoco_384.onnx` | `1a7144101628d69ee7a3768d1ee3a094070dc388` | 134,399,116 | `724f4ff2...3b1843` | Apache-2.0 |
| Person detector | `yzd-v/DWPose`, `yolox_l.onnx` | `1a7144101628d69ee7a3768d1ee3a094070dc388` | 216,746,733 | `7860ae79...55a411` | Apache-2.0 |

Important provenance distinction:

- The depth ONNX file is an `onnx-community` conversion of `depth-anything/Depth-Anything-V2-Small`; it is not published under the original Depth Anything organization.
- The two pose files are the public DWPose files used by common ControlNet preprocessors and point back to the Apache-2.0 DWPose implementation, but the model repository is hosted under `yzd-v` rather than `IDEA-Research`.
- These sources are acceptable for the current MVP because every revision and hash is pinned. They must not be described in the UI as files published by Python or Minflow.

## Line-art decision

The selected `sk_model.pth` has no traceable upstream ONNX artifact. Keeping it as PyTorch would add about 1.19 GB of persistent installed files even though the model itself is only 17.2 MB.

Phase 0 validated an install-time conversion instead:

1. Download the fixed official/public PTH and fixed PyPI wheels for PyTorch 2.5.1 CPU, typing-extensions 4.16.0, ONNX 1.17.0, and protobuf 7.35.1.
2. Build the `controlnet_aux` `Generator(3, 1, 3)` architecture from pinned source.
3. Export ONNX opset 17 with dynamic height and width.
4. Run ONNX checker and compare PyTorch and ONNX output.
5. Require the derived file size and SHA-256 from the runtime manifest.
6. Atomically promote `sk_model.onnx` only after all validation passes.
7. Delete the PTH, converter wheels, PyTorch files, ONNX conversion files, and staging directory.

Measured conversion result:

- Derived ONNX size: 17,217,767 bytes
- Derived ONNX SHA-256: `9b3b4c12b07fa57612612467639a2ab013e6a5094e9032adc99c3eeb246f3e28`
- The export was repeated twice and produced the same SHA-256
- ONNX checker: passed
- Dynamic `320 x 512` input: passed
- Maximum absolute PyTorch/ONNX error: `0.00020444`
- Mean absolute PyTorch/ONNX error: `0.00000110`

The exporter emits expected warnings for `InstanceNorm` without running statistics and a non-folded slice. The numerical comparison and deterministic output hash are the acceptance gates; warnings alone are not treated as success.

## CPU execution results

| Processor | Test input | Model/session load | Processing | Result |
| --- | --- | ---: | ---: | --- |
| Canny | 515 x 320 public DWPose sample crop | none | 0.020 s | non-empty edge image |
| Line art PTH | 512 x 512 synthetic image | 0.060 s | 1.780 s | non-empty black-background line map |
| Line art derived ONNX | 512 x 512 synthetic image | excluded from timing | 1.48-1.62 s | numerically equivalent output |
| Line art derived ONNX | 512 x 320 dynamic input | excluded from timing | 0.540 s | dynamic shape passed |
| Depth Anything V2 Small | 515 x 320 public DWPose sample crop, model input 518 x 322 | 0.517 s | 0.653 s | non-empty aligned depth map |
| YOLOX + DWPose + drawing | 515 x 320 public DWPose sample crop | 1.554 s | 1.138 s + 0.149 s + 0.009 s | 1 person, 77 visible keypoints, non-empty pose map |

These are functional measurements, not product performance guarantees. The worker must still expose progress and cancellation, and the UI must avoid promising a fixed duration.

## Download and disk estimates

All values below come from fixed upstream file metadata or measured extracted directories. They are bytes, not rounded marketing values.

| User action from a clean machine | Download bytes | Persistent bytes after cleanup |
| --- | ---: | ---: |
| First Canny use | 86,435,455 | 326,097,309 |
| First line-art use | 321,721,912 | 343,315,076 |
| First depth use | 185,496,294 | 425,158,148 |
| First pose use | 437,581,304 | 677,243,158 |
| Install all four processors | 771,928,600 | 793,521,764 |

The line-art conversion temporarily reaches about 1.5 GB of extracted files before cleanup. The installer must require at least 2.2 GB free space before starting that conversion because download archives and atomic staging coexist with extracted files.

The install dialog must calculate exact remaining bytes from the manifest and current installed state. It must not always show the clean-machine totals.

## Runtime decisions locked by Phase 0

- Downloads are lazy by processor. The user does not download all models when only Canny is requested.
- Every download uses a fixed HTTPS URL, byte count, and SHA-256.
- Hugging Face model URLs use 40-character revisions and never `main`.
- Partial downloads use `.part` and HTTP Range resume.
- The final runtime is promoted through an atomic directory switch.
- Base inference uses NumPy, OpenCV, and ONNX Runtime; the private environment also includes ONNX Runtime's fixed declared dependencies so clean-machine behavior does not depend on undeclared imports.
- PyTorch is an install-time line-art converter and is deleted after conversion.
- CPU inference concurrency is one.
- The worker must use controlled stdio/JSONL and must not open a localhost port.
- Desktop and local `npm run dev` resolve the same private runtime directory.
- Hosted Web uses the same processor contracts but a server-owned runtime.

## License boundary

The current non-commercial MVP may use `sk_model.pth`, as approved for this workstream. Its Hugging Face license metadata is `other`, so the manifest marks it `required-before-commercial-release`.

Before commercial distribution, Minflow must either obtain a clear redistribution/use basis for that weight or replace it with a model carrying an explicit acceptable license. This warning applies to the line-art weight, not to the Apache-2.0 `controlnet_aux` implementation source.

## Validation

Manifest structure and totals:

```powershell
node scripts\verify-control-map-runtime-manifest.mjs
```

Validate any downloaded artifacts that are present in a directory:

```powershell
node scripts\verify-control-map-runtime-manifest.mjs --artifacts-dir .codex-runlogs\control-map-phase-0\downloads
```

The downloaded models, private Python runtime, temporary PyTorch files, generated control maps, and cloned upstream repositories remain under `.codex-runlogs` and are not tracked.

## Phase 1 entry boundary

Phase 1 may add only the shared Control Map node data contract, node factory/defaults, save/restore normalization, and connection validation. It must not start model downloads, spawn Python, add the install dialog, create result assets, or change history behavior. Those remain separate later phases.
