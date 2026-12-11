export const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
}

/** Opérations Drive dont le pipeline a besoin ; implémenté par l'API réelle et par un double en mémoire. */
export interface DriveClient {
  listChildren(folderId: string): Promise<DriveFile[]>;
  download(fileId: string): Promise<Buffer>;
  move(fileId: string, fromFolderId: string, toFolderId: string): Promise<void>;
  createFolder(name: string, parentId: string): Promise<DriveFile>;
  createTextFile(
    name: string,
    content: string,
    parentId: string,
  ): Promise<DriveFile>;
}

export function isFolder(file: DriveFile): boolean {
  return file.mimeType === FOLDER_MIME_TYPE;
}
