import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const repoRoot = process.cwd();
const manifestPath = path.join(
  repoRoot,
  "services",
  "control-map",
  "manifests",
  "windows-x64.runtime.v1.json"
);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

const sha256Pattern = /^[0-9a-f]{64}$/;
const revisionPattern = /^[0-9a-f]{40}$/;
const requiredProcessors = ["canny", "lineart", "depth", "pose"];

assert.equal(manifest.manifestVersion, "1.0.0");
assert.equal(manifest.platform.os, "windows");
assert.equal(manifest.platform.arch, "x86_64");
assert.equal(manifest.constraints.cpuConcurrency, 1);
assert.equal(manifest.constraints.downloadPartSuffix, ".part");
assert.equal(manifest.constraints.requiresAtomicInstallSwitch, true);
assert.deepEqual(Object.keys(manifest.processors).sort(), requiredProcessors.sort());

const artifactsById = new Map();
for (const artifact of manifest.artifacts) {
  assert.equal(typeof artifact.id, "string");
  assert.equal(artifactsById.has(artifact.id), false, `duplicate artifact id: ${artifact.id}`);
  assert.equal(typeof artifact.fileName, "string", `${artifact.id} fileName`);
  assert.equal(Number.isSafeInteger(artifact.bytes) && artifact.bytes > 0, true, `${artifact.id} bytes`);
  assert.match(artifact.sha256, sha256Pattern, `${artifact.id} sha256`);
  assert.equal(artifact.url.startsWith("https://"), true, `${artifact.id} must use HTTPS`);
  assert.equal(/\/resolve\/main\//.test(artifact.url), false, `${artifact.id} cannot use a mutable main URL`);
  assert.equal(typeof artifact.license, "string", `${artifact.id} license`);
  assert.equal(typeof artifact.licenseReview, "string", `${artifact.id} license review`);

  if (artifact.url.includes("huggingface.co")) {
    assert.match(artifact.version, revisionPattern, `${artifact.id} Hugging Face revision`);
    assert.equal(artifact.url.includes(`/resolve/${artifact.version}/`), true, `${artifact.id} pinned URL`);
  }
  artifactsById.set(artifact.id, artifact);
}

function sumArtifactBytes(ids) {
  return ids.reduce((total, id) => {
    const artifact = artifactsById.get(id);
    assert.ok(artifact, `unknown artifact reference: ${id}`);
    return total + artifact.bytes;
  }, 0);
}

for (const [bundleId, bundle] of Object.entries(manifest.bundles)) {
  assert.equal(new Set(bundle.artifacts).size, bundle.artifacts.length, `${bundleId} duplicate reference`);
  assert.equal(sumArtifactBytes(bundle.artifacts), bundle.downloadBytes, `${bundleId} download total`);
}

const base = manifest.bundles.base;
const lineart = manifest.bundles["lineart-conversion"];
const depth = manifest.bundles.depth;
const pose = manifest.bundles.pose;
const estimates = manifest.featureInstallEstimates;
const derivedLineart = manifest.lineartConversion.derivedArtifact;
const requiredBaseRuntimeArtifacts = [
  "python-embed",
  "pip-bootstrap",
  "numpy-runtime",
  "opencv-runtime",
  "onnxruntime-cpu",
  "coloredlogs-runtime",
  "flatbuffers-runtime",
  "packaging-runtime",
  "protobuf-runtime",
  "sympy-runtime",
  "humanfriendly-runtime",
  "mpmath-runtime",
  "pyreadline3-runtime",
];

assert.deepEqual(
  [...base.artifacts].sort(),
  requiredBaseRuntimeArtifacts.sort(),
  "base must include the fixed ONNX Runtime dependency closure"
);
assert.equal(base.installedBytesMeasured, 326097309, "base installed bytes must match the clean private-runtime measurement");

assert.equal(estimates.canny.cleanInstallDownloadBytes, base.downloadBytes);
assert.equal(estimates.canny.postCleanupInstalledBytes, base.installedBytesMeasured);
assert.equal(estimates.lineart.cleanInstallDownloadBytes, base.downloadBytes + lineart.downloadBytes);
assert.equal(estimates.lineart.baseInstalledIncrementalDownloadBytes, lineart.downloadBytes);
assert.equal(
  estimates.lineart.postCleanupInstalledBytes,
  base.installedBytesMeasured + derivedLineart.bytes
);
assert.equal(estimates.depth.cleanInstallDownloadBytes, base.downloadBytes + depth.downloadBytes);
assert.equal(estimates.depth.baseInstalledIncrementalDownloadBytes, depth.downloadBytes);
assert.equal(
  estimates.depth.postCleanupInstalledBytes,
  base.installedBytesMeasured + artifactsById.get("depth-anything-v2-small").bytes
);
assert.equal(estimates.pose.cleanInstallDownloadBytes, base.downloadBytes + pose.downloadBytes);
assert.equal(estimates.pose.baseInstalledIncrementalDownloadBytes, pose.downloadBytes);
assert.equal(
  estimates.pose.postCleanupInstalledBytes,
  base.installedBytesMeasured + sumArtifactBytes(pose.artifacts)
);
assert.equal(
  estimates.all.cleanInstallDownloadBytes,
  base.downloadBytes + lineart.downloadBytes + depth.downloadBytes + pose.downloadBytes
);
assert.equal(
  estimates.all.postCleanupInstalledBytes,
  base.installedBytesMeasured + derivedLineart.bytes + depth.downloadBytes + pose.downloadBytes
);
assert.equal(
  manifest.constraints.minimumFreeBytesForLineartConversion > estimates.lineart.temporaryPeakInstalledBytesApprox,
  true,
  "lineart disk preflight must exceed measured temporary peak"
);

assert.equal(lineart.cleanupRequired, true);
assert.equal(manifest.lineartConversion.sourceArtifact, "lineart-source-pth");
assert.deepEqual(
  [...manifest.lineartConversion.temporaryArtifacts].sort(),
  lineart.artifacts.filter((id) => id !== "lineart-source-pth").sort()
);
assert.equal(artifactsById.get("lineart-source-pth").retention, "temporary-conversion");
assert.equal(
  artifactsById.get("lineart-source-pth").licenseReview,
  "required-before-commercial-release"
);
for (const id of manifest.lineartConversion.temporaryArtifacts) {
  assert.equal(artifactsById.get(id).retention, "temporary-conversion", `${id} must be temporary`);
}
assert.equal(manifest.lineartConversion.recipe.opset, 17);
assert.equal(manifest.lineartConversion.recipe.dynamicSpatialAxes, true);
assert.match(derivedLineart.sha256, sha256Pattern);
assert.equal(derivedLineart.bytes, 17217767);
assert.equal(manifest.lineartConversion.cleanup.deleteSourcePth, true);
assert.equal(manifest.lineartConversion.cleanup.deleteTemporaryWheels, true);
assert.equal(manifest.lineartConversion.cleanup.deleteTemporarySitePackages, true);
assert.equal(manifest.lineartConversion.cleanup.retainDerivedOnnxOnly, true);

for (const source of manifest.implementationSources) {
  assert.match(source.revision, revisionPattern, `${source.id} implementation revision`);
  assert.equal(source.repository.startsWith("https://github.com/"), true, `${source.id} repository`);
  assert.equal(typeof source.license, "string", `${source.id} license`);
  if (source.sha256) assert.match(source.sha256, sha256Pattern, `${source.id} source hash`);
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function sha256File(filePath) {
  const hash = createHash("sha256");
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

const artifactsDirIndex = process.argv.indexOf("--artifacts-dir");
if (artifactsDirIndex >= 0) {
  const artifactsDirArg = process.argv[artifactsDirIndex + 1];
  assert.ok(artifactsDirArg, "--artifacts-dir requires a path");
  const artifactsDir = path.resolve(repoRoot, artifactsDirArg);
  const verifiable = [
    ...manifest.artifacts,
    { id: "derived-lineart-onnx", ...derivedLineart },
  ];
  let verifiedCount = 0;
  for (const artifact of verifiable) {
    const artifactPath = path.join(artifactsDir, artifact.fileName);
    if (!(await exists(artifactPath))) continue;
    const metadata = await stat(artifactPath);
    assert.equal(metadata.size, artifact.bytes, `${artifact.id} downloaded size`);
    assert.equal(await sha256File(artifactPath), artifact.sha256, `${artifact.id} downloaded sha256`);
    verifiedCount += 1;
  }
  assert.equal(verifiedCount > 0, true, "artifact directory did not contain any manifest files");
  console.log(`Verified ${verifiedCount} available runtime artifacts.`);
}

console.log(
  `Control Map runtime manifest verification passed: ${manifest.artifacts.length} downloads, ` +
    `${manifest.implementationSources.length} pinned implementation sources.`
);
