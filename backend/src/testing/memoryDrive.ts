import {
  FOLDER_MIME_TYPE,
  type DriveClient,
  type DriveFile,
} from "../drive/types.js";

interface Node extends DriveFile {
  parentId: string | null;
  content: Buffer;
}

/** Drive en mémoire pour les tests et la simulation locale. */
export class MemoryDrive implements DriveClient {
  private readonly nodes = new Map<string, Node>();
  private nextId = 1;

  constructor(private readonly now: () => number = Date.now) {}

  private add(
    name: string,
    mimeType: string,
    parentId: string | null,
    content: Buffer,
  ): Node {
    const node: Node = {
      id: `mem-${this.nextId++}`,
      name,
      mimeType,
      modifiedTime: new Date(this.now()).toISOString(),
      parentId,
      content,
    };
    this.nodes.set(node.id, node);
    return node;
  }

  private toFile({ id, name, mimeType, modifiedTime }: Node): DriveFile {
    return { id, name, mimeType, modifiedTime };
  }

  private get(id: string): Node {
    const node = this.nodes.get(id);
    if (!node) throw new Error(`Fichier Drive introuvable : ${id}`);
    return node;
  }

  addRootFolder(name: string): DriveFile {
    return this.toFile(this.add(name, FOLDER_MIME_TYPE, null, Buffer.alloc(0)));
  }

  addFile(
    name: string,
    mimeType: string,
    parentId: string,
    content: Buffer,
  ): DriveFile {
    return this.toFile(this.add(name, mimeType, parentId, content));
  }

  parentOf(id: string): string | null {
    return this.get(id).parentId;
  }

  readText(id: string): string {
    return this.get(id).content.toString("utf8");
  }

  async listChildren(folderId: string): Promise<DriveFile[]> {
    return [...this.nodes.values()]
      .filter((node) => node.parentId === folderId)
      .map((node) => this.toFile(node));
  }

  async download(fileId: string): Promise<Buffer> {
    return this.get(fileId).content;
  }

  async move(
    fileId: string,
    fromFolderId: string,
    toFolderId: string,
  ): Promise<void> {
    const node = this.get(fileId);
    if (node.parentId !== fromFolderId)
      throw new Error(`${fileId} n'est pas dans ${fromFolderId}`);
    node.parentId = toFolderId;
  }

  async createFolder(name: string, parentId: string): Promise<DriveFile> {
    return this.toFile(
      this.add(name, FOLDER_MIME_TYPE, parentId, Buffer.alloc(0)),
    );
  }

  async createTextFile(
    name: string,
    content: string,
    parentId: string,
  ): Promise<DriveFile> {
    return this.toFile(
      this.add(name, "text/plain", parentId, Buffer.from(content, "utf8")),
    );
  }
}
