import { zip } from "fflate";

export interface StagedFile {
  file: File;
  relativePath: string;
}

interface WebkitEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (
    success: (file: File) => void,
    error?: (err: DOMException) => void
  ) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebkitEntry[]) => void,
      error?: (err: DOMException) => void
    ) => void;
  };
}

function normalizePath(path: string, fallbackName: string): string {
  const cleaned = path
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .join("/");
  return cleaned || fallbackName;
}

async function readAllDirectoryEntries(entry: WebkitEntry): Promise<WebkitEntry[]> {
  if (!entry.createReader) return [];
  const reader = entry.createReader();
  const all: WebkitEntry[] = [];

  while (true) {
    const batch = await new Promise<WebkitEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function walkEntry(
  entry: WebkitEntry,
  parentPath: string,
  out: StagedFile[]
): Promise<void> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file!(resolve, reject);
    });
    const rel = normalizePath(
      parentPath ? `${parentPath}/${entry.name}` : entry.name,
      file.name
    );
    out.push({ file, relativePath: rel });
    return;
  }

  if (entry.isDirectory) {
    const dirPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
    const children = await readAllDirectoryEntries(entry);
    for (const child of children) {
      await walkEntry(child, dirPath, out);
    }
  }
}

export async function extractDroppedFiles(
  dataTransfer: DataTransfer
): Promise<StagedFile[]> {
  const out: StagedFile[] = [];
  const items = Array.from(dataTransfer.items || []);

  const entries: WebkitEntry[] = [];
  for (const item of items) {
    const withEntry = item as DataTransferItem & {
      webkitGetAsEntry?: () => WebkitEntry | null;
    };
    if (typeof withEntry.webkitGetAsEntry === "function") {
      const entry = withEntry.webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
  }

  if (entries.length > 0) {
    for (const entry of entries) {
      await walkEntry(entry, "", out);
    }
    return out;
  }

  // Fallback for browsers without webkitGetAsEntry
  const files = Array.from(dataTransfer.files || []);
  for (const file of files) {
    const withRel = file as File & { webkitRelativePath?: string };
    out.push({
      file,
      relativePath: normalizePath(withRel.webkitRelativePath || file.name, file.name),
    });
  }
  return out;
}

export function extractInputFiles(fileList: FileList | null): StagedFile[] {
  if (!fileList) return [];
  const out: StagedFile[] = [];
  for (const file of Array.from(fileList)) {
    const withRel = file as File & { webkitRelativePath?: string };
    out.push({
      file,
      relativePath: normalizePath(withRel.webkitRelativePath || file.name, file.name),
    });
  }
  return out;
}

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
  }) => Promise<FileSystemDirectoryHandle>;
}

export function isDirectDiskSaveSupported(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

export interface ReceivedFileStorage {
  kind: "direct-disk" | "opfs" | "memory";
  relativePath: string;
  name: string;
  type: string;
  size: number;
  getBlob?: () => Promise<Blob>;
  cleanup?: () => Promise<void>;
}

export interface FileSink {
  kind: "direct-disk" | "opfs" | "memory";
  write: (chunk: Uint8Array) => Promise<void>;
  close: () => Promise<ReceivedFileStorage>;
  abort: () => Promise<void>;
}

async function getNestedFileHandle(
  root: FileSystemDirectoryHandle,
  relativePath: string
): Promise<FileSystemFileHandle> {
  const parts = normalizePath(relativePath, "file").split("/");
  const fileName = parts.pop() || "file";
  let current = root;
  for (const dir of parts) {
    current = await current.getDirectoryHandle(dir, { create: true });
  }
  return current.getFileHandle(fileName, { create: true });
}

export async function createFileSink(options: {
  fileId: number;
  name: string;
  relativePath: string;
  type: string;
  size: number;
  directDirHandle?: FileSystemDirectoryHandle | null;
}): Promise<FileSink> {
  const { fileId, name, relativePath, type, size, directDirHandle } = options;

  // 1. Direct-to-disk streaming via File System Access API (Desktop Chrome/Edge)
  if (directDirHandle) {
    try {
      const handle = await getNestedFileHandle(directDirHandle, relativePath);
      const writable = await handle.createWritable();
      return {
        kind: "direct-disk",
        async write(chunk: Uint8Array) {
          const copy = new Uint8Array(chunk.byteLength);
          copy.set(chunk);
          await writable.write(copy);
        },
        async close() {
          await writable.close();
          return {
            kind: "direct-disk",
            relativePath,
            name,
            type,
            size,
          };
        },
        async abort() {
          await writable.abort().catch(() => {});
        },
      };
    } catch {
      // Fallback to OPFS or memory if directory permission fails
    }
  }

  // 2. Origin Private File System (OPFS) for large files (> 24 MB) to avoid RAM OOM
  const shouldUseOpfs =
    size >= 24 * 1024 * 1024 &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.storage?.getDirectory);

  if (shouldUseOpfs) {
    try {
      const opfsRoot = await navigator.storage.getDirectory();
      const tempName = `sb-${fileId}-${Date.now()}.bin`;
      const handle = await opfsRoot.getFileHandle(tempName, { create: true });
      const writable = await handle.createWritable();

      return {
        kind: "opfs",
        async write(chunk: Uint8Array) {
          const copy = new Uint8Array(chunk.byteLength);
          copy.set(chunk);
          await writable.write(copy);
        },
        async close() {
          await writable.close();
          return {
            kind: "opfs",
            relativePath,
            name,
            type,
            size,
            async getBlob() {
              const file = await handle.getFile();
              return new Blob([file], { type: type || "application/octet-stream" });
            },
            async cleanup() {
              await opfsRoot.removeEntry(tempName).catch(() => {});
            },
          };
        },
        async abort() {
          await writable.abort().catch(() => {});
          await opfsRoot.removeEntry(tempName).catch(() => {});
        },
      };
    } catch {
      // Fallback to memory buffer
    }
  }

  // 3. Fast in-memory chunk buffer
  const parts: ArrayBuffer[] = [];
  return {
    kind: "memory",
    async write(chunk: Uint8Array) {
      const buf = new ArrayBuffer(chunk.byteLength);
      new Uint8Array(buf).set(chunk);
      parts.push(buf);
    },
    async close() {
      const blob = new Blob(parts, {
        type: type || "application/octet-stream",
      });
      parts.length = 0;
      return {
        kind: "memory",
        relativePath,
        name,
        type,
        size,
        async getBlob() {
          return blob;
        },
      };
    },
    async abort() {
      parts.length = 0;
    },
  };
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadBundleAsZip(
  items: ReceivedFileStorage[],
  zipFilename = "swiftbeam-transfer.zip"
): Promise<void> {
  const zipInput: Record<string, [Uint8Array, { level: 0 }]> = {};
  const seenPaths = new Set<string>();

  for (const item of items) {
    if (!item.getBlob) continue;
    const blob = await item.getBlob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let path = normalizePath(item.relativePath, item.name);
    if (seenPaths.has(path)) {
      const dot = path.lastIndexOf(".");
      path =
        dot > 0
          ? `${path.slice(0, dot)}-${seenPaths.size}${path.slice(dot)}`
          : `${path}-${seenPaths.size}`;
    }
    seenPaths.add(path);
    // Level 0 (store) is instantaneous and preserves speed on already-compressed media/archives
    zipInput[path] = [bytes, { level: 0 }];
  }

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    zip(zipInput, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });

  const safeBuffer = new ArrayBuffer(zipped.byteLength);
  new Uint8Array(safeBuffer).set(zipped);
  triggerBrowserDownload(new Blob([safeBuffer], { type: "application/zip" }), zipFilename);
}
