const { supabase, supabaseService } = require('../config/supabase');

const BUCKET = 'property-images';
const SIGNED_URL_EXPIRES_IN = 3600; // 1 hour

/**
 * Resolves temporary signed URLs for private storage_path images on formatted properties.
 * Uses the caller's authenticated Supabase client when available, or the server-side
 * service-role client (for public approved listings) without ever exposing credentials.
 */
async function attachSignedUrlsToProperties(propertiesList, authClient = null) {
  if (!Array.isArray(propertiesList) || propertiesList.length === 0) {
    return propertiesList;
  }

  const paths = [];
  for (const prop of propertiesList) {
    for (const img of prop.images || []) {
      if (img.storage_path) {
        paths.push(img.storage_path);
      }
    }
  }

  if (paths.length === 0) {
    return propertiesList;
  }

  const client = authClient || supabaseService || null;
  const signedMap = new Map();

  if (client) {
    const uniquePaths = [...new Set(paths)];
    try {
      const { data, error } = await client.storage
        .from(BUCKET)
        .createSignedUrls(uniquePaths, SIGNED_URL_EXPIRES_IN);

      if (!error && Array.isArray(data)) {
        for (const item of data) {
          if (item.path && item.signedUrl) {
            signedMap.set(item.path, item.signedUrl);
          }
        }
      }
    } catch {
      // Graceful fallback: public responses use backend media proxy URLs
    }
  }

  return propertiesList.map((prop) => {
    const updatedImages = (prop.images || []).map((img) => {
      const signedUrl = img.storage_path ? signedMap.get(img.storage_path) || null : null;
      const proxyUrl =
        !authClient && img.storage_path && img.id
          ? `/api/properties/${prop.id}/images/${img.id}/file`
          : null;
      return {
        ...img,
        signed_url: signedUrl,
        url: img.image_url || signedUrl || proxyUrl || null,
      };
    });

    const primary = updatedImages.find((i) => i.is_primary) || updatedImages[0] || null;
    return {
      ...prop,
      primary_image: primary ? primary.url : null,
      images: updatedImages,
    };
  });
}

module.exports = {
  BUCKET,
  SIGNED_URL_EXPIRES_IN,
  attachSignedUrlsToProperties,
};
