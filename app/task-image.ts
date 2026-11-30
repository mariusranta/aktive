export async function prepareTaskImage(file: File) {
  if (!/^image\/(jpeg|png|webp|gif|avif|bmp)$/i.test(file.type) || file.size > 24000000) {
    throw new Error("Choose a JPG, PNG, WebP, GIF, AVIF, or BMP under 24 MB.");
  }
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the image.");
    for (const [size, quality] of [[760, .86], [620, .78], [480, .68], [360, .6]]) {
      const ratio = Math.min(1, size / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      context.fillStyle = "#09080d";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL("image/jpeg", quality);
      if (result.length <= 180000 && result.startsWith("data:image/jpeg;base64,")) return result;
    }
    throw new Error("This image could not be reduced to card size.");
  } finally {
    URL.revokeObjectURL(source);
  }
}
