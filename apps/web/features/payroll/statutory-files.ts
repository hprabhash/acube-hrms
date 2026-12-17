// Saves a statutory file the API made (IMP-179) exactly as its bytes: no byte-order mark, no change
// of line endings, so the ECR stays in the format EPFO's upload reads and the PDF stays a PDF.
export function saveBytes(name: string, bytes: Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
