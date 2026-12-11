import type { AccessTokenProvider } from "../google/auth.js";
import { request, requestJson, type FetchLike } from "../http/retry.js";
import { FOLDER_MIME_TYPE, type DriveClient, type DriveFile } from "./types.js";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const FILE_FIELDS = "id,name,mimeType,modifiedTime";

export class GoogleDriveClient implements DriveClient {
  constructor(
    private readonly auth: AccessTokenProvider,
    private readonly fetchImpl?: FetchLike,
  ) {}

  private get options() {
    return {
      service: "Google Drive",
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
    };
  }

  private async headers(
    extra: Record<string, string> = {},
  ): Promise<Record<string, string>> {
    return {
      Authorization: `Bearer ${await this.auth.getAccessToken()}`,
      ...extra,
    };
  }

  async listChildren(folderId: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${folderId.replace(/['\\]/g, "\\$&")}' in parents and trashed = false`,
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        orderBy: "name_natural",
        pageSize: "200",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      if (pageToken) params.set("pageToken", pageToken);
      const page = await requestJson<{
        files?: DriveFile[];
        nextPageToken?: string;
      }>(
        `${API}/files?${params}`,
        { headers: await this.headers() },
        this.options,
      );
      files.push(...(page.files ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  async download(fileId: string): Promise<Buffer> {
    const response = await request(
      `${API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      { headers: await this.headers() },
      this.options,
    );
    return Buffer.from(await response.arrayBuffer());
  }

  async move(
    fileId: string,
    fromFolderId: string,
    toFolderId: string,
  ): Promise<void> {
    const params = new URLSearchParams({
      addParents: toFolderId,
      removeParents: fromFolderId,
      supportsAllDrives: "true",
      fields: "id",
    });
    await request(
      `${API}/files/${encodeURIComponent(fileId)}?${params}`,
      {
        method: "PATCH",
        headers: await this.headers({ "Content-Type": "application/json" }),
        body: "{}",
      },
      this.options,
    );
  }

  async createFolder(name: string, parentId: string): Promise<DriveFile> {
    return requestJson<DriveFile>(
      `${API}/files?supportsAllDrives=true&fields=${FILE_FIELDS}`,
      {
        method: "POST",
        headers: await this.headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          name,
          mimeType: FOLDER_MIME_TYPE,
          parents: [parentId],
        }),
      },
      this.options,
    );
  }

  async createTextFile(
    name: string,
    content: string,
    parentId: string,
  ): Promise<DriveFile> {
    const boundary = `die-marketplace-${Date.now().toString(36)}`;
    const metadata = JSON.stringify({
      name,
      mimeType: "text/plain",
      parents: [parentId],
    });
    const body = [
      `--${boundary}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      metadata,
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      content,
      `--${boundary}--`,
      "",
    ].join("\r\n");
    return requestJson<DriveFile>(
      `${UPLOAD_API}/files?uploadType=multipart&supportsAllDrives=true&fields=${FILE_FIELDS}`,
      {
        method: "POST",
        headers: await this.headers({
          "Content-Type": `multipart/related; boundary=${boundary}`,
        }),
        body,
      },
      this.options,
    );
  }
}
