import { normalizeMultiAngleCameraState } from "./multi-angle-camera";
import { normalizeMultiAnglePresetId } from "./multi-angle-presets";
import type {
  MultiAngleCameraStateInput,
  MultiAnglePresetId,
} from "./multi-angle-types";

function formatSignedAngle(value: number) {
  if (value === 0) return "0°";
  return `${value > 0 ? "+" : ""}${Number(value.toFixed(1))}°`;
}

function describeHorizontalAngle(yaw: number) {
  const magnitude = Math.abs(yaw);
  const side = yaw >= 0 ? "右" : "左";

  if (magnitude < 8) return "标准正面视角";
  if (magnitude >= 172) return "完整背面视角";
  if (magnitude < 45) return `${side}前方三分之四视角`;
  if (magnitude <= 115) return `${side}侧视角`;
  return `${side}后方三分之四视角`;
}

function describeVerticalAngle(pitch: number) {
  if (pitch >= 40) return "高机位俯拍";
  if (pitch > 10) return "轻度俯拍";
  if (pitch <= -40) return "贴近地面的强仰拍";
  if (pitch < -10) return "低机位仰拍";
  return "平视机位";
}

function describeDistance(distance: number) {
  if (distance <= 2.8) return "近距离取景";
  if (distance >= 6) return "远距离全景取景";
  return "中等距离取景";
}

function describeFieldOfView(fov: number) {
  if (fov >= 95) return "超广角视场并保留明显透视张力";
  if (fov >= 70) return "广角视场";
  if (fov <= 40) return "窄视场并呈现轻度长焦压缩";
  return "标准视场";
}

function describeRoll(roll: number) {
  if (Math.abs(roll) < 3) return "保持水平画面";
  return `${roll > 0 ? "顺时针" : "逆时针"}滚转形成荷兰角构图`;
}

function getPresetPrompt(presetId: MultiAnglePresetId) {
  switch (presetId) {
    case "fisheye":
      return "使用鱼眼镜头语义，允许画面边缘出现适度弯曲，但主体中心结构必须稳定。";
    case "tilted":
      return "强化荷兰角的动势感，但不要让主体发生物理倾倒或结构变形。";
    case "panoramic-overhead":
      return "采用宽幅全景式俯拍关系，展示更多环境，同时保持主体仍是唯一视觉中心。";
    case "back-view":
      return "重点生成可信的主体背面视图，背部结构必须延续原图可见设计语言。";
    default:
      return "";
  }
}

export function buildMultiAngleAutoPrompt(input: {
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
}) {
  const camera = normalizeMultiAngleCameraState(input.camera);
  const presetId = normalizeMultiAnglePresetId(input.presetId);
  const presetPrompt = getPresetPrompt(presetId);

  return [
    "以原图为唯一视觉参考，只移动虚拟相机，不旋转、翻转或重新摆放主体。",
    `相机视角：${describeHorizontalAngle(camera.yaw)}，${describeVerticalAngle(camera.pitch)}，${describeDistance(camera.distance)}，${describeFieldOfView(camera.fov)}，${describeRoll(camera.roll)}。`,
    `相机参数：水平环绕 ${formatSignedAngle(camera.yaw)}，俯仰 ${formatSignedAngle(camera.pitch)}，距离 ${Number(camera.distance.toFixed(2))}，视场角 ${Number(camera.fov.toFixed(1))}°，画面滚转 ${formatSignedAngle(camera.roll)}。`,
    presetPrompt,
    "保持主体身份、造型、结构、比例、材质、纹理、颜色、背景与光照关系一致。",
    "不要镜像，不要拼图，不要生成多视角分镜，不要改变主体朝向，不要新增或删除主体部件。",
    "原图不可见的背面、侧面或遮挡区域由模型进行结构一致、材质连续的合理推断。",
  ]
    .filter(Boolean)
    .join("\n");
}

export function combineMultiAnglePrompt(autoPrompt: string, userPrompt: string) {
  const normalizedAutoPrompt = autoPrompt.trim();
  const normalizedUserPrompt = userPrompt.trim();

  if (!normalizedUserPrompt) return normalizedAutoPrompt;
  if (!normalizedAutoPrompt) return normalizedUserPrompt;

  return `${normalizedAutoPrompt}\n用户补充要求：${normalizedUserPrompt}`;
}

export function buildMultiAngleGenerationPrompt(input: {
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
  userPrompt?: string;
}) {
  return combineMultiAnglePrompt(
    buildMultiAngleAutoPrompt({ camera: input.camera, presetId: input.presetId }),
    input.userPrompt ?? ""
  );
}
