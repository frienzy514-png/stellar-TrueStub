// Shared client-side validation for event/listing photos (#759).
// Applied before any upload or preview is attempted so unsupported or
// oversized files never reach the preview pipeline.

export const MAX_IMAGE_FILE_SIZE_MB = 5;
export const MAX_IMAGE_FILE_SIZE_BYTES = MAX_IMAGE_FILE_SIZE_MB * 1024 * 1024;

export const ACCEPTED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

/** Value for <input type="file" accept="..."> */
export const ACCEPTED_IMAGE_ACCEPT = ACCEPTED_IMAGE_TYPES.join(",");

/** Human-readable list used to document the limit in the UI. */
export const IMAGE_REQUIREMENTS_LABEL = `PNG, JPG or WebP images up to ${MAX_IMAGE_FILE_SIZE_MB} MB`;

/**
 * Returns an error message when the file must be rejected, or null when the
 * file is safe to preview/upload.
 */
export function validateImageFile(file: File | null | undefined): string | null {
  if (!file) return null;

  if (!ACCEPTED_IMAGE_TYPES.includes(file.type as (typeof ACCEPTED_IMAGE_TYPES)[number])) {
    return `"${file.name}" is not a supported image type. Please use ${IMAGE_REQUIREMENTS_LABEL}.`;
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return `"${file.name}" is ${sizeMb} MB. Images must be ${MAX_IMAGE_FILE_SIZE_MB} MB or smaller.`;
  }

  if (file.size === 0) {
    return `"${file.name}" is empty. Please choose a valid image file.`;
  }

  return null;
}
