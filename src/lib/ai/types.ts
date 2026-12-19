/** Input file for the AI module (bytes + declared type). */
export interface FileInput {
  buffer: Buffer;
  mimeType: string;
  filename: string;
}
