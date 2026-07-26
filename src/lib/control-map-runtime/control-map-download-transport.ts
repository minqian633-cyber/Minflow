import { execFile } from "node:child_process";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import type { Duplex } from "node:stream";
import { connect as tlsConnect } from "node:tls";

const WINDOWS_INTERNET_SETTINGS_KEY =
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
const MAX_REDIRECTS = 5;
const PROXY_CONNECT_TIMEOUT_MS = 20_000;

export type ControlMapDownloadResponse = {
  status: number;
  read: (onChunk: (chunk: Uint8Array) => Promise<void>) => Promise<void>;
  cancel: () => Promise<void> | void;
};

type OpenDownloadOptions = {
  headers?: Record<string, string>;
  proxyUrl?: string;
  signal: AbortSignal;
};

function normalizeProxyUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `http://${trimmed}`);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (!parsed.hostname) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function proxyFromWindowsServerValue(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const entries = trimmed.split(";").map((entry) => entry.trim()).filter(Boolean);
  const mapped = new Map<string, string>();
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator > 0) {
      mapped.set(entry.slice(0, separator).trim().toLowerCase(), entry.slice(separator + 1).trim());
    }
  }
  return normalizeProxyUrl(mapped.get("https") ?? mapped.get("http") ?? entries[0]);
}

function readWindowsInternetSettings() {
  return new Promise<string>((resolve) => {
    execFile(
      "reg.exe",
      ["query", WINDOWS_INTERNET_SETTINGS_KEY],
      { encoding: "utf8", timeout: 3_000, windowsHide: true },
      (error, stdout) => resolve(error ? "" : stdout)
    );
  });
}

function readRegistryValue(output: string, name: string) {
  const line = output
    .split(/\r?\n/)
    .find((candidate) => candidate.trimStart().toLowerCase().startsWith(name.toLowerCase()));
  if (!line) return undefined;
  const match = line.match(/^\s*\S+\s+REG_\S+\s+(.+?)\s*$/i);
  return match?.[1]?.trim();
}

export async function resolveControlMapSystemProxyUrl(
  environment: NodeJS.ProcessEnv = process.env,
  platform = process.platform
) {
  const noProxy = environment.NO_PROXY ?? environment.no_proxy;
  if (noProxy?.split(",").some((entry) => entry.trim() === "*")) return undefined;

  const environmentProxy = normalizeProxyUrl(
    environment.HTTPS_PROXY ??
      environment.https_proxy ??
      environment.HTTP_PROXY ??
      environment.http_proxy ??
      environment.ALL_PROXY ??
      environment.all_proxy
  );
  if (environmentProxy) return environmentProxy;
  if (platform !== "win32") return undefined;

  const settings = await readWindowsInternetSettings();
  const enabled = readRegistryValue(settings, "ProxyEnable");
  if (!enabled || !/^(?:0x)?1$/i.test(enabled)) return undefined;
  return proxyFromWindowsServerValue(readRegistryValue(settings, "ProxyServer"));
}

async function openDirectDownload(
  url: string,
  options: OpenDownloadOptions
): Promise<ControlMapDownloadResponse> {
  const response = await fetch(url, {
    headers: options.headers,
    redirect: "follow",
    signal: options.signal,
  });
  if (!response.body) throw new Error("Control Map download response was empty.");
  const reader = response.body.getReader();
  return {
    status: response.status,
    async read(onChunk) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        await onChunk(value);
      }
    },
    cancel: () => reader.cancel().then(() => undefined),
  };
}

function proxyAuthorizationHeader(proxy: URL) {
  if (!proxy.username && !proxy.password) return undefined;
  const username = decodeURIComponent(proxy.username);
  const password = decodeURIComponent(proxy.password);
  return `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
}

function openProxyTunnel(proxy: URL, target: URL, signal: AbortSignal) {
  return new Promise<Duplex>((resolve, reject) => {
    const targetPort = target.port || "443";
    const targetAuthority = `${target.hostname}:${targetPort}`;
    const authorization = proxyAuthorizationHeader(proxy);
    const request = (proxy.protocol === "https:" ? httpsRequest : httpRequest)({
      protocol: proxy.protocol,
      hostname: proxy.hostname,
      port: proxy.port || (proxy.protocol === "https:" ? 443 : 80),
      method: "CONNECT",
      path: targetAuthority,
      headers: {
        Host: targetAuthority,
        ...(authorization ? { "Proxy-Authorization": authorization } : {}),
      },
      signal,
    });
    request.setTimeout(PROXY_CONNECT_TIMEOUT_MS, () => {
      request.destroy(new Error("Control Map proxy connection timed out."));
    });
    request.once("connect", (response, socket, head) => {
      if (response.statusCode !== 200) {
        socket.destroy();
        reject(new Error("Control Map system proxy rejected the download connection."));
        return;
      }
      if (head.byteLength > 0) socket.unshift(head);
      resolve(socket);
    });
    request.once("error", reject);
    request.end();
  });
}

function responseBodyReader(response: IncomingMessage): ControlMapDownloadResponse {
  return {
    status: response.statusCode ?? 0,
    async read(onChunk) {
      for await (const chunk of response) {
        if (typeof chunk === "string") {
          await onChunk(Buffer.from(chunk));
        } else if (chunk instanceof Uint8Array) {
          await onChunk(chunk);
        } else {
          throw new Error("Control Map proxy returned an invalid download chunk.");
        }
      }
    },
    cancel: () => {
      response.destroy();
    },
  };
}

async function openProxiedDownload(
  url: string,
  options: OpenDownloadOptions,
  redirects = 0
): Promise<ControlMapDownloadResponse> {
  const target = new URL(url);
  const proxy = new URL(options.proxyUrl ?? "");
  if (target.protocol !== "https:") {
    throw new Error("Control Map proxy downloads require an HTTPS official source.");
  }
  const tunnel = await openProxyTunnel(proxy, target, options.signal);
  const secureSocket = tlsConnect({ socket: tunnel, servername: target.hostname });
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const request = httpsRequest(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        method: "GET",
        path: `${target.pathname}${target.search}`,
        headers: options.headers,
        // Do not set `agent` here (not even `false`): when `options.agent` is present,
        // Node ignores `createConnection` and dials the target directly, bypassing the proxy tunnel.
        createConnection: () => secureSocket,
        signal: options.signal,
      },
      resolve
    );
    request.once("error", reject);
    request.end();
  });

  const location = response.headers.location;
  if (location && response.statusCode && response.statusCode >= 300 && response.statusCode < 400) {
    response.destroy();
    if (redirects >= MAX_REDIRECTS) {
      throw new Error("Control Map proxy download exceeded the redirect limit.");
    }
    return openProxiedDownload(new URL(location, target).toString(), options, redirects + 1);
  }
  return responseBodyReader(response);
}

export function openControlMapDownload(
  url: string,
  options: OpenDownloadOptions
): Promise<ControlMapDownloadResponse> {
  return options.proxyUrl
    ? openProxiedDownload(url, options)
    : openDirectDownload(url, options);
}
