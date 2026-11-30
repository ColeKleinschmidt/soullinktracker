// Chrome and Edge file access features that TypeScript's DOM types leave out.

type FileAccess = { mode: "read" };

interface FileSystemHandle {
  queryPermission(descriptor: FileAccess): Promise<PermissionState>;
  requestPermission(descriptor: FileAccess): Promise<PermissionState>;
}

interface DataTransferItem {
  getAsFileSystemHandle?(): Promise<FileSystemHandle | null>;
}

interface Window {
  showDirectoryPicker?(options?: FileAccess & { id?: string }): Promise<FileSystemDirectoryHandle>;
}
