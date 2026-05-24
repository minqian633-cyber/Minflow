export type WorkflowAssetSource = "upload" | "generated" | "import";

export type StoredWorkflowAsset = {
  id: string;
  kind: "image";
  blob: Blob;
  mimeType: string;
  fileName: string;
  width?: number;
  height?: number;
  source: WorkflowAssetSource;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowAssetDimensions = {
  width?: number;
  height?: number;
};

export type WorkflowAssetObjectUrl = {
  asset: StoredWorkflowAsset;
  url: string;
};

const DB_NAME = "minflow-workflow-assets";
const DB_VERSION = 1;
const ASSET_STORE = "assets";

let databasePromise: Promise<IDBDatabase> | null = null;

function createAssetId(source: WorkflowAssetSource) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `workflow-${source}-${Date.now()}-${randomId}`;
}

function openWorkflowAssetDatabase() {
  if (databasePromise) return databasePromise;

  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexeddb-unavailable"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error ?? new Error("indexeddb-open-failed"));
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ASSET_STORE)) {
        const store = database.createObjectStore(ASSET_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt");
        store.createIndex("source", "source");
      }
    };
  });

  return databasePromise;
}

function runAssetTransaction<T>(
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => IDBRequest<T> | void
) {
  return openWorkflowAssetDatabase().then(
    (database) =>
      new Promise<T | undefined>((resolve, reject) => {
        const transaction = database.transaction(ASSET_STORE, mode);
        const store = transaction.objectStore(ASSET_STORE);
        const request = callback(store);
        let result: T | undefined;

        if (request) {
          request.onerror = () => reject(request.error ?? new Error("indexeddb-request-failed"));
          request.onsuccess = () => {
            result = request.result;
          };
        }

        transaction.onerror = () => reject(transaction.error ?? new Error("indexeddb-transaction-failed"));
        transaction.oncomplete = () => resolve(result);
      })
  );
}

function decodeDataUrl(dataUrl: string) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new Error("invalid-data-url");

  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  const mimeType = /^data:([^;,]+)/i.exec(header)?.[1] ?? "application/octet-stream";

  if (/;base64/i.test(header)) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: mimeType });
  }

  return new Blob([decodeURIComponent(payload)], { type: mimeType });
}

async function readBlobFromUrl(url: string) {
  if (url.startsWith("data:")) return decodeDataUrl(url);

  const response = await fetch(url);
  if (!response.ok) throw new Error("asset-fetch-failed");
  return response.blob();
}

export function isTransientWorkflowAssetUrl(url?: string | null) {
  return Boolean(url?.startsWith("blob:") || url?.startsWith("data:"));
}

export async function putWorkflowAsset(asset: StoredWorkflowAsset) {
  await runAssetTransaction("readwrite", (store) => store.put(asset));
  return asset;
}

export async function getWorkflowAsset(id: string) {
  const asset = await runAssetTransaction<StoredWorkflowAsset>("readonly", (store) => store.get(id));
  return asset ?? null;
}

export function createWorkflowAssetObjectUrl(asset: StoredWorkflowAsset) {
  return URL.createObjectURL(asset.blob);
}

export async function loadWorkflowAssetObjectUrl(id: string): Promise<WorkflowAssetObjectUrl | null> {
  const asset = await getWorkflowAsset(id);
  if (!asset) return null;

  return {
    asset,
    url: createWorkflowAssetObjectUrl(asset),
  };
}

export async function storeWorkflowImageFile(file: File, dimensions: WorkflowAssetDimensions = {}) {
  const now = new Date().toISOString();
  return putWorkflowAsset({
    id: createAssetId("upload"),
    kind: "image",
    blob: file,
    mimeType: file.type || "application/octet-stream",
    fileName: file.name,
    width: dimensions.width,
    height: dimensions.height,
    source: "upload",
    createdAt: now,
    updatedAt: now,
  });
}

export async function storeWorkflowImageBlob(
  blob: Blob,
  fileName: string,
  dimensions: WorkflowAssetDimensions = {},
  source: WorkflowAssetSource = "generated"
) {
  const now = new Date().toISOString();

  return putWorkflowAsset({
    id: createAssetId(source),
    kind: "image",
    blob,
    mimeType: blob.type || "application/octet-stream",
    fileName,
    width: dimensions.width,
    height: dimensions.height,
    source,
    createdAt: now,
    updatedAt: now,
  });
}

export async function storeWorkflowImageUrl(
  url: string,
  fileName: string,
  dimensions: WorkflowAssetDimensions = {},
  source: WorkflowAssetSource = "generated"
) {
  const blob = await readBlobFromUrl(url);
  const now = new Date().toISOString();

  return putWorkflowAsset({
    id: createAssetId(source),
    kind: "image",
    blob,
    mimeType: blob.type || "application/octet-stream",
    fileName,
    width: dimensions.width,
    height: dimensions.height,
    source,
    createdAt: now,
    updatedAt: now,
  });
}
