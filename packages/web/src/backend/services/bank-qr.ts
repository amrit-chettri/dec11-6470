import { ORPCError } from "@orpc/server";
import sharp from "sharp";

export const MAX_QR_BYTES = 512 * 1024;
export const MAX_QR_BASE64 = 4 * Math.ceil(MAX_QR_BYTES / 3);

/** Decode only known raster input, strip metadata and save a newly encoded PNG. */
export async function normalizeBankQr(value: string) {
  try {
    if (value.length > MAX_QR_BASE64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error();
    const buffer = Buffer.from(value, "base64");
    const png = buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
    const jpeg = buffer.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
    if ((!png && !jpeg) || buffer.length > MAX_QR_BYTES) throw new Error();
    const image = sharp(buffer, { failOn: "warning", limitInputPixels: 4_000_000 });
    const meta = await image.metadata();
    if ((meta.pages ?? 1) !== 1 || meta.width < 128 || meta.height < 128 || !["jpeg", "png"].includes(meta.format)) throw new Error();
    const encoded = await image.autoOrient().resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).png().toBuffer();
    if (encoded.length > MAX_QR_BYTES) throw new Error();
    return encoded.toString("base64");
  } catch {
    throw new ORPCError("BAD_REQUEST", { message: "Upload a single PNG or JPEG, at least 128 × 128 and no more than 512 KB. Use a clear, cropped bank QR." });
  }
}
