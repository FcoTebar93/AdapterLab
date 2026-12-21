export type ArtifactRecord = {
  id: string;
  projectId: string;
  ownerType: string;
  ownerId: string;
  kind: string;
  storageKey: string;
  filename: string;
  contentType: string | null;
  format: string | null;
  checksumSha256: string;
  sizeBytes: number;
  createdAt: Date;
};
