export type LongPageType = "seamless_scene_longpage" | "reference_replicate_longpage";

export type LegacyLongPageType = "modular_a_plus_longpage";

export type LongPageTypeInput = LongPageType | LegacyLongPageType;

export type LongPageStrategyName = "SeamlessSceneLongPageStrategy" | "ReferenceReplicateLongPageStrategy";

export type LongPageClassificationType = LongPageType | "unknown_longpage";

export type LongPageRouteStrategy = "seamless" | "reference_replicate" | "fallback";

export type LongPageRouteLockType = "seamless_continuity_lock" | "design_system_lock" | "none";

export type LongPageRouteRepairType = "seam_repair" | "layout_boundary_repair" | "manual_select";

export type LongPageRouteGenerationMode = "anchor_first_sequential" | "module_by_module" | "manual_select";

export type LongPageQAPolicyType = "seam_qa" | "layout_boundary_qa";

export type GenerationQualityMode = "fast" | "standard" | "high_quality";

export type LongPageJobStatus =
  | "uploaded"
  | "classifying"
  | "awaiting_user_confirmation"
  | "routed"
  | "planning"
  | "generating_sections"
  | "qa_and_repair"
  | "joining"
  | "finalizing"
  | "success"
  | "failed";

export const LONG_PAGE_TYPES: LongPageType[] = ["seamless_scene_longpage", "reference_replicate_longpage"];

export const LONG_PAGE_MAX_SECTION_COUNT = 15;
export const LONG_PAGE_REFERENCE_REPLICATE_DEFAULT_SECTION_COUNT = 12;
export const LONG_PAGE_SEAMLESS_MAX_SECTION_COUNT = 8;

export const LONG_PAGE_TYPE_LABELS: Record<LongPageType, string> = {
  seamless_scene_longpage: "\u8fde\u7eed\u573a\u666f\u578b\u957f\u56fe\u590d\u523b",
  reference_replicate_longpage: "\u666e\u901a\u53c2\u8003\u590d\u523b\u957f\u56fe",
};

export const LONG_PAGE_TYPE_DESCRIPTIONS: Record<LongPageType, string> = {
  seamless_scene_longpage: "\u9002\u5408 DREO \u98ce\u6247\u8fd9\u7c7b\u4e0a\u4e0b\u753b\u9762\u8981\u8fde\u7eed\u3001\u63a5\u7f1d\u8981\u81ea\u7136\u7684\u8be6\u60c5\u9875\u3002",
  reference_replicate_longpage: "\u9002\u5408\u666e\u901a\u6a21\u5f0f\u4e8c\u53c2\u8003\u590d\u523b\uff1a\u590d\u523b\u53c2\u8003\u8be6\u60c5\u7ed3\u6784\u3001\u7248\u5f0f\u3001\u6a21\u5757\u548c\u89c6\u89c9\u8282\u594f\uff0c\u518d\u66ff\u6362\u5f53\u524d\u5546\u54c1\u3002",
};

export function normalizeLongPageType(value: unknown): LongPageType | null {
  if (value === "seamless_scene_longpage" || value === "reference_replicate_longpage") return value;
  if (value === "modular_a_plus_longpage") return "reference_replicate_longpage";
  return null;
}

export function isLongPageType(value: unknown): value is LongPageType {
  return normalizeLongPageType(value) === value;
}

export function isLongPageTypeInput(value: unknown): value is LongPageTypeInput {
  return normalizeLongPageType(value) !== null;
}

export function isReferenceReplicateLongPageType(value: unknown) {
  return normalizeLongPageType(value) === "reference_replicate_longpage";
}

export function normalizeGenerationQualityMode(value: unknown): GenerationQualityMode | null {
  if (value === "fast" || value === "standard" || value === "high_quality") return value;
  return null;
}

export interface LongPageImageMeta {
  width: number;
  height: number;
}

export interface LongPageVisualStructureScores {
  imageWidth: number;
  imageHeight: number;
  aspectRatio: number;
  sceneContinuityScore: number;
  backgroundContinuityScore: number;
  hardBoundaryScore: number;
  cardDensityScore: number;
  textDensityScore: number;
  tableDensityScore: number;
  iconDensityScore: number;
  sectionCountEstimate: number;
  lifestyleImageRatio: number;
  whiteBlockRatio: number;
  darkBlockRatio: number;
  horizontalBoundaryDensity: number;
  visualEdgeDensity: number;
}

export interface LongPageDetectedSignals extends LongPageVisualStructureScores {
  modularBoundaryScore: number;
  cardTableIconScore: number;
  fullBleedSceneScore: number;
}

export interface LongPageLockCoverage {
  lockType: LongPageRouteLockType;
  metadataFields: string[];
  promptRules: string[];
  qaCheckpoints: string[];
  repairRules: string[];
  templateReusableFields: string[];
  prohibitedTemplateFields: string[];
  carriesThrough: {
    metadata: boolean;
    promptPlanning: boolean;
    sectionPayload: boolean;
    qaPolicy: boolean;
    templateSave: boolean;
  };
}

export interface LongPageClassifierResult {
  pageType: LongPageClassificationType;
  confidence: number;
  strategy: LongPageRouteStrategy;
  reason: string[];
  reasons: string[];
  fallbackPageType?: LongPageType;
  requiresUserConfirmation: boolean;
  scores: LongPageVisualStructureScores;
  detectedSignals: LongPageDetectedSignals;
  signals: {
    sceneContinuityScore: number;
    modularBoundaryScore: number;
    textDensityScore: number;
    cardTableIconScore: number;
    fullBleedSceneScore: number;
  };
  debug: {
    referenceImageUrl: string;
    fileNameUsedInClassification: false;
    userOverrideUsed: boolean;
  };
}

export interface TypographyRule {
  headline: string;
  subheadline: string;
  body: string;
  dataText?: string;
  badgeText?: string;
}

export interface LayoutRule {
  pageWidthStyle: string;
  safeMargin: string;
  sectionSpacing: string;
  gridSystem?: string;
  cardStyle?: string;
}

export interface PageMasterJson {
  pageType: LongPageType;
  pageStyleName: string;
  visualTone: string;
  colorPalette: string[];
  productIdentityRule: string;
  typographyRule: TypographyRule;
  layoutRule: LayoutRule;
  imageStyleRule: string;
  conversionLogic: string[];
  prohibitedReuse: string[];
}

export interface SeamlessContinuityLock {
  lockType: "seamless_continuity_lock";
  productIdentity: string;
  productMaterial: string;
  lighting: string;
  sceneLanguage: string;
  colorMood: string;
  typography: string;
  graphicLanguage: string;
  transitionRule: string;
  forbiddenDrift: string[];
}

export interface DesignSystemLock {
  lockType: "design_system_lock";
  brandTone: string;
  colorPalette: string[];
  typography: string;
  cardStyle: string;
  iconStyle: string;
  imageStyle: string;
  productConsistency: string;
  layoutRhythm: string;
  moduleSpacing: string;
  forbiddenDrift: string[];
}

export type LongPageLock = SeamlessContinuityLock | DesignSystemLock;

export interface CompactProductIdentitySummary {
  productMainColor: string;
  productSecondaryColor: string;
  productStructure: string;
  fanGuardShape?: string;
  bladeShape?: string;
  baseOrStandShape?: string;
  materialFeatures: string;
  proportionFeatures: string;
  nonChangeableIdentityPoints: string[];
  negativeIdentityRules: string[];
  summaryVersion: 1;
}

export type ProductGeometryLockSource = "auto_detected" | "user_input" | "generic_fallback";

export interface ProductGeometryLock {
  productCategory: string;
  detectedProductCategory: string;
  geometryType: string;
  geometryLockSource: ProductGeometryLockSource;
  mustKeep: string[];
  mustNotGenerate: string[];
  keyParts: Record<string, string | undefined>;
  geometryPriorityRules: string[];
  identityFailureRules: string[];
  appliedCategorySpecificRules: string[];
  previousCategoryCleared: boolean;
  isGenericFallback: boolean;
  productRenderCacheEnabled: false;
  productRenderCacheCandidate: boolean;
  lockVersion: 1;
}

export interface CompactReferenceStyleLock {
  colorSystem: string;
  backgroundSystem: string;
  visualTone: string;
  typographyStyle: string;
  moduleRhythm: string;
  heroStyle: string;
  featureBlockStyle: string;
  parameterCardStyle: string;
  comparisonBlockStyle: string;
  detailBlockStyle: string;
  bottomSummaryStyle: string;
  graphicElements: string[];
  styleDoRules: string[];
  styleAvoidRules: string[];
  summaryVersion: 1;
}

export interface CompactSourceSliceMapping {
  sectionId: number;
  sourceSliceId: string;
  sourceSliceIndex: number;
  sectionRole: string;
  targetLayoutType:
    | "hero"
    | "feature_explanation"
    | "parameter_card"
    | "comparison"
    | "product_detail"
    | "usage_scene"
    | "selling_point_grid"
    | "bottom_summary";
  compactSourceSliceSummary: string;
  sliceToSectionMappingConfidence: number;
  mappingVersion: 1;
}

export interface CleanVisualReversePrompt {
  sectionId: number;
  sourceSliceId: string;
  cleanVisualReversePromptEn: string;
  extractedFrom: "visualReversePromptEn" | "visualReversePromptCn" | "layoutFallback";
  extractionConfidence: number;
  rawLength: number;
  cleanPromptLength: number;
  droppedReasoningTextLength: number;
  rawArtifactPath?: string;
  promptVersion: 1;
}

export interface ReferenceStructuralLock {
  sectionId: number;
  sourceSliceId: string;
  layoutZones: string[];
  mainVisualPlacement: string;
  titlePlacement: string;
  copyBlockPlacement: string;
  cardGridStructure: string;
  iconRowStructure: string;
  tableOrParameterStructure: string;
  sceneOrDetailRole: string;
  mustFollowStructure: string[];
  allowedCreativeChanges: string[];
  forbiddenStructureChanges: string[];
  lockVersion: 1;
}

export interface SectionBoundaryContract {
  sectionId: number;
  referenceSliceId?: string;
  topBlendZonePx: number;
  bottomBlendZonePx: number;
  topNoTextZonePx: number;
  bottomNoTextZonePx: number;
  topNoSubjectZonePx: number;
  bottomNoSubjectZonePx: number;
  preferredOverlapRatio: number;
  continuationMode: "hard_continuation" | "soft_continuation";
  sourceBoundaryConfidence?: number;
}

export interface ReferenceSliceBoundaryPlan {
  sectionId: number;
  sliceId: string;
  slicingMode: LongPageType | "standard";
  sourceTop?: number;
  sourceBottom?: number;
  sourceBaseTop?: number;
  sourceBaseBottom?: number;
  sourceHeight?: number;
  plannedOverlapPx?: number;
  boundaryConfidence?: number;
}

export interface JoinMetrics {
  overlapSSIM: number;
  featureMatchCount: number;
  lineContinuityScore: number;
  textCrossingRisk: number;
  subjectCrossingRisk: number;
  brightnessDelta: number;
  colorTemperatureDelta: number;
  backgroundSmoothnessScore: number;
  objectOcclusionRisk: number;
  canFindLowEnergySeam: boolean;
}

export type JoinDecision =
  | "direct_stitch"
  | "seam_search_blend"
  | "bridge_regen"
  | "designed_separator"
  | "reject_pair";

export interface JoinPlan {
  pair: [number, number];
  metrics: JoinMetrics;
  decision: JoinDecision;
  reason: string[];
  overlapPx: number;
  fallback?: "regenerate_section" | "bridge_regen_pending" | "designed_separator_applied";
}

export interface LongPagePlannedSection {
  sectionId: number;
  index: number;
  pageType: LongPageType;
  strategyName: LongPageStrategyName;
  assetUrl?: string;
  boundaryContract?: SectionBoundaryContract;
  referenceSliceBoundaryPlan?: ReferenceSliceBoundaryPlan;
  moduleDNA?: ModuleDNA;
  promptPayloadHash?: string;
  qaResult?: LongPageQAReport;
}

export interface ModuleDNA {
  moduleId: number;
  moduleType: string;
  moduleName: string;
  moduleGoal: string;
  moduleGroup?: string;
  layoutRule: string;
  copyRule: string;
  imageRule: string;
  productRole: "hero" | "supporting" | "detail" | "none";
  textHierarchy: {
    headline?: string;
    subtitle?: string;
    body?: string;
    dataText?: string;
  };
  continuityDependency: {
    inheritsPageMaster: boolean;
    inheritsSeamlessLock?: boolean;
    inheritsDesignSystemLock?: boolean;
    relationToPrevious?: "hard_continuation" | "soft_continuation" | "separate_module";
    relationToNext?: "hard_continuation" | "soft_continuation" | "separate_module";
  };
  riskItems: string[];
}

export interface LongPageQAIssue {
  issueType: string;
  description: string;
  severity: "low" | "medium" | "high";
}

export interface LongPageScreenQAIssue extends LongPageQAIssue {
  screenNo: number;
  repairAction: "rewrite_prompt" | "regenerate_section";
}

export interface LongPageQAPolicy {
  qaType: LongPageQAPolicyType;
  lockType: LongPageRouteLockType;
  mustCheck: string[];
  failTriggers: string[];
  repairActions: string[];
}

export interface SeamQAReport {
  type: "seam_qa";
  pair: [number, number];
  pass: boolean;
  score: number;
  joinDecision?: JoinDecision;
  issues: LongPageQAIssue[];
  repairAction:
    | "none"
    | "rewrite_prompt"
    | "regenerate_section"
    | "retry_join_with_seam_search"
    | "bridge_regen"
    | "designed_separator"
    | "restart_from_anchor";
}

export interface LayoutBoundaryQAReport {
  type: "layout_boundary_qa";
  pair: [number, number];
  pass: boolean;
  score: number;
  issues: LongPageQAIssue[];
  repairAction: "none" | "adjust_spacing" | "rewrite_prompt" | "regenerate_section" | "update_design_system_lock";
}

export type LongPageQAReport = SeamQAReport | LayoutBoundaryQAReport;

export interface LongPageRepairSummary {
  qaEvaluated: boolean;
  passed: boolean;
  qaMode?: GenerationQualityMode;
  deliveryStatus?: "passed" | "needs_repair" | "blocked";
  blockingIssueCount?: number;
  majorIssueCount?: number;
  minorIssueCount?: number;
  qaIssueCount?: number;
  firstPassImageCount?: number;
  repairImageCount?: number;
  totalGeneratedImageCount?: number;
  repairedSectionIds?: number[];
  skippedRepairSectionIds?: number[];
  qaWarnings?: string[];
  repairRoundsUsed?: number;
  unresolvedScreenNos?: number[];
  reportCount: number;
  failedPairs: Array<[number, number]>;
  actions: string[];
  repairApplied: boolean;
  notes: string[];
  screenIssues?: LongPageScreenQAIssue[];
}

export interface LongPageSectionGenerationPayload {
  sectionId: number;
  pageType: LongPageType;
  strategyName: LongPageStrategyName;
  pageMaster: PageMasterJson;
  lock: LongPageLock;
  lockCoverage: LongPageLockCoverage;
  boundaryContract?: SectionBoundaryContract;
  referenceSliceBoundaryPlan?: ReferenceSliceBoundaryPlan;
  compactSourceSliceMapping?: CompactSourceSliceMapping;
  productGeometryLock?: ProductGeometryLock;
  cleanVisualReversePrompt?: CleanVisualReversePrompt;
  referenceStructuralLock?: ReferenceStructuralLock;
  moduleDNA: ModuleDNA;
  generationMode: "anchor_screen" | "sequential_screen" | "independent_module";
  requiresAnchorScreen: boolean;
  previousDependency: "anchor" | "previous_screen" | "design_system_only";
  qaType: "seam_qa" | "layout_boundary_qa";
  qaPolicy: LongPageQAPolicy;
  repairPolicy: {
    maxRepairAttempts: number;
    allowedActions: string[];
  };
}

export interface LongPageGenerationMetadata {
  jobId: string;
  status?: LongPageJobStatus;
  referenceImageUrl: string;
  imageWidth: number;
  imageHeight: number;
  isLongImage: boolean;
  classifierResult: LongPageClassifierResult;
  pageType: LongPageType;
  selectedPageType: LongPageType;
  userOverrodePageType: boolean;
  pageMaster: PageMasterJson;
  lock: LongPageLock;
  lockCoverage: LongPageLockCoverage;
  sections: LongPagePlannedSection[];
  modules: ModuleDNA[];
  moduleDNAList?: ModuleDNA[];
  strategyName: LongPageStrategyName;
  sectionGenerationPayloads: LongPageSectionGenerationPayload[];
  compactProductIdentitySummary?: CompactProductIdentitySummary;
  productGeometryLock?: ProductGeometryLock;
  compactReferenceStyleLock?: CompactReferenceStyleLock;
  sourceSliceMappings?: CompactSourceSliceMapping[];
  cleanVisualReversePrompts?: CleanVisualReversePrompt[];
  referenceStructuralLocks?: ReferenceStructuralLock[];
  referenceSliceBoundaryPlans?: ReferenceSliceBoundaryPlan[];
  boundaryContracts?: SectionBoundaryContract[];
  joinPlans?: JoinPlan[];
  qaPolicy: LongPageQAPolicy;
  qaReports: LongPageQAReport[];
  repairSummary?: LongPageRepairSummary;
  repairCount: number;
  stitchedImageUrl?: string;
  finalAssetUrl?: string;
  templateVersion?: number;
  strategyNotes: string[];
}

export interface LongPageTemplateStrategyMetadata {
  pageType: LongPageType;
  strategyName: LongPageStrategyName;
  moduleCount: number;
  qaType: "seam_qa" | "layout_boundary_qa";
  lockType: LongPageLock["lockType"];
  lockCoverage?: LongPageLockCoverage;
  referenceSliceBoundaryPlans?: ReferenceSliceBoundaryPlan[];
  boundaryContracts?: SectionBoundaryContract[];
  joinPlans?: JoinPlan[];
  moduleDNAList?: ModuleDNA[];
  qaReports?: LongPageQAReport[];
  repairCount?: number;
  templateVersion?: number;
  savedAt?: string;
}
